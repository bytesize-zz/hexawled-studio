"""Temporary WLED 16.0.1 diagnostics over the standard DDP realtime input."""
import json
import math
import socket
import struct
import time
from contextlib import contextmanager
from threading import Event, Thread
from urllib.error import HTTPError

from deploy import new_cfg, validate_map

DDP_PORT = 4048
CHANNEL_LIMIT = 25
CHUNK_BYTES = 1440


def ddp_packets(pixels):
    rgb = bytes(channel for pixel in pixels for channel in pixel)
    for offset in range(0, len(rgb), CHUNK_BYTES):
        payload = rgb[offset:offset + CHUNK_BYTES]
        push = int(offset + len(payload) == len(rgb))
        # DDP v1, no sequence counter, RGB24, display destination, byte offset.
        yield struct.pack('!BBBBIH', 0x40 | push, 0, 0x0B, 1, offset, len(payload)) + payload


def zone_frame(n, addresses, gamma):
    if (not isinstance(addresses, list) or not 1 <= len(addresses) <= 2
            or any(type(a) is not int or not 0 <= a < n for a in addresses)
            or len(set(addresses)) != len(addresses)):
        raise ValueError('Select one zone or two distinct facing zones')
    green = math.floor(255 * (CHANNEL_LIMIT / 255) ** (1 / gamma))
    pixels = [(0, 0, 0)] * n
    for address in addresses:
        pixels[address] = (0, green, 0)
    return pixels


def gradient_frame(m, rgb, path, color_gamma, bus_brightness):
    n = validate_map(m)
    if (not isinstance(rgb, list) or len(rgb) != n
            or any(not isinstance(pixel, list) or len(pixel) != 3
                   or any(type(c) is not int or not 0 <= c <= CHANNEL_LIMIT for c in pixel)
                   for pixel in rgb)):
        raise ValueError('The gradient must supply one bounded RGB triplet per physical address')
    if not 1 <= bus_brightness <= 255:
        raise ValueError('Set a nonzero WLED master brightness before running gradients')

    # BusDigital applies brightness after color gamma. Leave one output count
    # of headroom for the low-bit adjustment in WLED's video scaling.
    peak = CHANNEL_LIMIT if bus_brightness == 255 else min(255, (CHANNEL_LIMIT - 1) * 256 // bus_brightness)
    encoded = [math.floor(255 * (peak * level / (CHANNEL_LIMIT * 255)) ** (1 / color_gamma))
               for level in range(CHANNEL_LIMIT + 1)]
    physical = [tuple(encoded[c] for c in pixel) for pixel in rgb]
    if path == 'raw':
        return physical
    if path == 'matrix':
        return [(0, 0, 0) if address == -1 else physical[address] for address in m['map']]
    raise ValueError('Choose an explicit 1D or 2D gradient path')


def check_gradient_mode(client, m, n, path, info, cfg, state):
    live = cfg['if']['live']
    matrix = cfg['hw']['led'].get('matrix')
    leds = info['leds']
    if path == 'raw':
        if matrix or leds.get('matrix') or leds['count'] != n:
            raise ValueError('The raw gradient requires 1D installation mode. Use the 2D gradient for the deployed matrix.')
        if live['rlm']:
            raise ValueError('In WLED Config → Sync Interfaces → Realtime, turn off Respect LED Maps for the raw gradient')
    elif path == 'matrix':
        w, h = m['width'], m['height']
        panel = dict(b=False, r=False, v=False, s=False, x=0, y=0, w=w, h=h)
        if (leds.get('matrix') != {'w': w, 'h': h} or leds['count'] != w * h
                or not matrix or matrix.get('panels') != [panel] or state.get('ledmap') != 0):
            raise ValueError('The 2D gradient requires the matching row-major operation matrix and map 0')
        try:
            stored_map = client.req('/edit?func=download&path=/ledmap.json')
        except HTTPError as error:
            if error.code == 404:
                raise ValueError('The deployed ledmap.json is missing') from error
            raise
        if json.loads(stored_map) != m:
            raise ValueError('The deployed map 0 must match the Studio layout')
        if b'"map":[' not in stored_map:
            raise ValueError('WLED 16.0.1 requires the compact "map":[ marker. Apply the 2D project to load a compatible map.')
        if not live['rlm']:
            raise ValueError('In WLED Config → Sync Interfaces → Realtime, turn on Respect LED Maps for the 2D gradient')
    else:
        raise ValueError('Choose an explicit 1D or 2D gradient path')


def prepare(client, body):
    m = body['map']
    n = validate_map(m)
    addresses, rotation, gradient = body.get('addresses'), body.get('rotation'), body.get('gradient')
    if (sum(item is not None for item in (addresses, rotation, gradient)) != 1
            or 'pattern' in body or (gradient is not None and not isinstance(gradient, dict))):
        raise ValueError('Choose one zone, rotation or explicit gradient test')
    if rotation is not None:
        if (not isinstance(rotation, list)
                or len(rotation) != 6 or any(type(a) is not int or not 0 <= a < n for a in rotation)
                or len(set(rotation)) != 6 or len({a // 6 for a in rotation}) != 1):
            raise ValueError('A rotation must list every zone on one panel')
    info = client.get('/json/info')
    if info.get('ver') != '16.0.1' or info.get('arch') != 'esp32' or not info.get('deviceId'):
        raise ValueError('Mapping Validation requires WLED 16.0.1 on ESP32')
    if info.get('live') or info.get('liveseg') != -1:
        raise ValueError('Stop other realtime input and use whole-strip realtime input in WLED')
    cfg = client.get('/json/cfg')
    state = client.get('/json/state')
    bus = cfg['hw']['led']['ins']
    new_cfg(cfg, m, 'installation')  # Validate the same bus profile as automatic deployment.
    if bus[0]['len'] != n:
        raise ValueError(f'The layout requires exactly {n} physical LEDs')
    live = cfg['if']['live']
    timeout = live['timeout']
    if (live['en'] is not True or live['mso'] or live['maxbri'] or live['offset'] != 0
            or live['dmx']['addr'] not in (1, 2) or not 10 <= timeout <= 50):
        raise ValueError('Use whole-strip realtime input, zero LED offset, DMX address 1 or 2, '
                         'a 1–5 second timeout and disable Force max brightness in WLED')
    if state.get('nl', {}).get('on') or state.get('pl', -1) >= 0:
        raise ValueError('Stop the active WLED nightlight or playlist before running diagnostics')
    if not state.get('on') and any(seg.get('frz') for seg in state['seg']):
        raise ValueError('Unfreeze the WLED segments before testing from an off state')
    lor = state['lor']
    if gradient is None and live['rlm']:
        raise ValueError('Disable Respect LED mapping in WLED realtime settings for raw addressing')
    colors = cfg['light']['gc']
    gamma = 1 if live['no-gc'] or colors['col'] == 1 else colors['val']
    if gradient is not None:
        path = gradient.get('path')
        check_gradient_mode(client, m, n, path, info, cfg, state)
        master = state['bri']
        if colors['bri'] != 1:
            master = math.floor(255 * (master / 255) ** colors['val'] + 0.5)
        bus_brightness = min(255, master * cfg['light']['scale-bri'] // 100)
        def encode(rgb):
            pixels = gradient_frame(m, rgb, path, gamma, bus_brightness)
            return list(ddp_packets(pixels))

        addressing = '2D virtual matrix coordinates' if path == 'matrix' else '1D physical addresses'
        return lor, [encode(gradient.get('rgb'))], addressing, encode

    zones = [addresses] if rotation is None else [[address] for address in rotation]
    frames = [list(ddp_packets(zone_frame(n, zone, gamma))) for zone in zones]
    return lor, frames, 'Raw physical addresses', None


@contextmanager
def realtime(client, lor):
    # WLED also times out its realtime input independently when packets stop.
    try:
        if lor:
            client.state({'lor': 0, 'udpn': {'nn': True}})
        try:
            yield
        finally:
            client.state({'live': False, 'udpn': {'nn': True}})
    finally:
        if lor:
            client.state({'lor': lor, 'udpn': {'nn': True}})


def confirm_realtime(client):
    receipt = client.get('/json/info')
    if not receipt.get('live') or receipt.get('lm') != 'DDP':
        raise RuntimeError('WLED did not report DDP input. Check realtime settings and UDP port 4048.')


def run(client, body, send_frame=None, pause=time.sleep):
    lor, frames, addressing, _ = prepare(client, body)
    sender = send_frame or send_ddp
    with realtime(client, lor):
        for packets in frames:
            for _ in range(20 if body.get('rotation') is None else 4):
                sender(client.ip, packets)
                pause(0.15)
        confirm_realtime(client)
    return addressing


class HeldGradient:
    def __init__(self, client, body, release, send_frame=None):
        self.client = client
        self.release = release
        self.send_frame = send_frame or send_ddp
        self.matrix = body['map']
        self.path = body['gradient']['path']
        self.name = body['name']
        self.lor, frames, self.addressing, self.encode = prepare(client, body)
        self.packets = frames[0]
        self.error = None
        self.ready = Event()
        self.stopping = Event()
        self.thread = Thread(target=self.stream, daemon=True)

    def start(self):
        self.thread.start()
        self.ready.wait()
        if self.error:
            raise RuntimeError(self.error)

    def update(self, body):
        if body['map'] != self.matrix or body['gradient']['path'] != self.path:
            raise ValueError('Stop the current gradient before changing the layout or addressing mode')
        self.packets = self.encode(body['gradient'].get('rgb'))
        self.name = body['name']

    def stop(self):
        self.stopping.set()
        self.thread.join()
        if self.error:
            raise RuntimeError(self.error)

    def stream(self):
        try:
            with realtime(self.client, self.lor):
                for _ in range(2):
                    self.send_frame(self.client.ip, self.packets)
                    if self.stopping.wait(0.15):
                        return
                confirm_realtime(self.client)
                self.ready.set()
                check_at = time.monotonic() + 5
                while not self.stopping.wait(0.15):
                    self.send_frame(self.client.ip, self.packets)
                    if time.monotonic() >= check_at:
                        confirm_realtime(self.client)
                        check_at = time.monotonic() + 5
        except Exception as error:
            self.error = str(error)
        finally:
            self.release()
            self.ready.set()


def send_ddp(ip, packets):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.settimeout(1)
        for i, packet in enumerate(packets):
            if i:
                time.sleep(0.003)  # Give the ESP32 time to drain its UDP receive queue.
            sock.sendto(packet, (ip, DDP_PORT))
