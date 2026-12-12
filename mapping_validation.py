"""Temporary WLED 16.0.1 diagnostics over JSON individual pixels and whole-strip DDP."""
import json
import math
import socket
import struct
import time
from contextlib import contextmanager
from pathlib import Path
from threading import Event, Thread
from urllib.error import HTTPError

from deploy import new_cfg, validate_map

BLACK = (0, 0, 0)
RED = (25, 0, 0)
GREEN = (0, 25, 0)
with Path(__file__).with_name('validation-colors.json').open() as palette:
    SIX_COLORS = tuple(tuple(color['rgb']) for color in json.load(palette))

DDP_PORT = 4048
CHANNEL_LIMIT = 25
CHUNK_BYTES = 1440
VISUAL_SECONDS = 15
DDP_FRAME_INTERVAL = 0.15


def ddp_packets(pixels):
    rgb = bytes(channel for pixel in pixels for channel in pixel)
    for offset in range(0, len(rgb), CHUNK_BYTES):
        payload = rgb[offset:offset + CHUNK_BYTES]
        push = int(offset + len(payload) == len(rgb))
        # DDP v1, no sequence counter, RGB24, display destination, byte offset.
        yield struct.pack('!BBBBIH', 0x40 | push, 0, 0x0B, 1, offset, len(payload)) + payload


def zone_frame(n, addresses):
    if (not isinstance(addresses, list) or not 1 <= len(addresses) <= 2
            or any(type(a) is not int or not 0 <= a < n for a in addresses)
            or len(set(addresses)) != len(addresses)):
        raise ValueError('Select one zone or two distinct facing zones')
    pixels = [BLACK] * n
    for address in addresses:
        pixels[address] = GREEN
    return pixels


def validate_rgb(n, rgb):
    if (not isinstance(rgb, list) or len(rgb) != n
            or any(not isinstance(pixel, list) or len(pixel) != 3
                   or any(type(c) is not int or not 0 <= c <= CHANNEL_LIMIT for c in pixel)
                   for pixel in rgb)):
        raise ValueError('The spatial pattern must supply one bounded RGB triplet per physical address')
    return rgb


def encode_rgb(rgb, color_gamma, bus_brightness):
    if not 1 <= bus_brightness <= 255:
        raise ValueError('The WLED master brightness, gamma and multiplier must produce a nonzero bus brightness')

    # BusDigital applies brightness after color gamma. Leave one output count
    # of headroom for the low-bit adjustment in WLED's video scaling.
    peak = CHANNEL_LIMIT if bus_brightness == 255 else min(255, (CHANNEL_LIMIT - 1) * 256 // bus_brightness)
    encoded = [math.floor(255 * (peak * level / (CHANNEL_LIMIT * 255)) ** (1 / color_gamma))
               for level in range(CHANNEL_LIMIT + 1)]
    return [tuple(encoded[c] for c in pixel) for pixel in rgb]


def address_frame(m, physical, path):
    if path == 'raw':
        return physical
    if path == 'matrix':
        return [(0, 0, 0) if address == -1 else physical[address] for address in m['map']]
    raise ValueError('Choose physical or mapped addressing')


def stored_map(client):
    try:
        raw = client.req('/edit?func=download&path=/ledmap.json')
    except HTTPError as error:
        if error.code == 404:
            error.close()
            return None
        raise
    if b'"map":[' not in raw:
        raise ValueError('WLED 16.0.1 requires the compact "map":[ marker. Apply the project again.')
    return json.loads(raw)


def check_addressing(client, m, n, path, info, cfg, state, transport):
    live = cfg['if']['live']
    matrix = cfg['hw']['led'].get('matrix')
    leds = info['leds']
    if path == 'raw':
        if transport == 'ddp':
            if live['rlm']:
                raise ValueError('Disable Respect LED Maps in WLED realtime settings for raw addressing')
            if leds['count'] < n:
                raise ValueError('WLED logical length is smaller than the physical bus')
        else:
            if matrix or leds.get('matrix') or leds['count'] != n or state.get('ledmap') != 0:
                raise ValueError('Raw JSON requires 1D installation mode with identity mapping')
            active = stored_map(client)
            if active is not None and (active.get('map') != list(range(n))
                                       or 'width' in active or 'height' in active):
                raise ValueError('Raw JSON requires an identity map in 1D installation mode')
    elif path == 'matrix':
        w, h = m['width'], m['height']
        panel = dict(b=False, r=False, v=False, s=False, x=0, y=0, w=w, h=h)
        if (leds.get('matrix') != {'w': w, 'h': h} or leds['count'] != w * h
                or not matrix or matrix.get('panels') != [panel] or state.get('ledmap') != 0):
            raise ValueError('The 2D gradient requires the matching row-major operation matrix and map 0')
        if stored_map(client) != m:
            raise ValueError('The deployed map 0 must match the Studio layout')
        if transport == 'ddp' and not live['rlm']:
            raise ValueError('In WLED Config → Sync Interfaces → Realtime, turn on Respect LED Maps for mapped DDP')
    else:
        raise ValueError('Choose physical or mapped addressing')


def physical_frames(n, body, m):
    """Build RGB frames in physical chain order, before encoding or mapping."""
    addresses, rotation, gradient = (body.get(key) for key in ('addresses', 'rotation', 'gradient'))
    pattern = body.get('pattern')
    if sum(value is not None for value in (addresses, rotation, gradient, pattern)) != 1:
        raise ValueError('Choose one diagnostic pattern')
    if addresses is not None:
        return [zone_frame(n, addresses)]
    if rotation is not None:
        if (not isinstance(rotation, list) or len(rotation) != 6
                or any(type(a) is not int or not 0 <= a < n for a in rotation)
                or len(set(rotation)) != 6 or len({a // 6 for a in rotation}) != 1):
            raise ValueError('A rotation must list every zone on one panel')
        return [zone_frame(n, [address]) for address in rotation]
    if gradient is not None:
        if not isinstance(gradient, dict):
            raise ValueError('Choose a spatial gradient')
        return [validate_rgb(n, gradient.get('rgb'))]
    if pattern == 'edge-sequence':
        pairs = body.get('pairs')
        if not isinstance(pairs, list) or not 1 <= len(pairs) <= 2:
            raise ValueError('Select one or two representative edge pairs')
        return [zone_frame(n, pair) for pair in pairs]
    if pattern == 'alternating':
        return [[RED, BLACK] * (n // 2)]
    if pattern in ('panel', 'six', 'blackout'):
        frame = [BLACK] * n
        if pattern != 'blackout':
            panel = body.get('panel')
            if type(panel) is not int or not 0 <= panel < n // 6:
                raise ValueError('Select an installed panel')
            frame[panel * 6:panel * 6 + 6] = [GREEN] * 6 if pattern == 'panel' else SIX_COLORS
        return [frame]
    if pattern in ('column', 'row'):
        span = m['width'] if pattern == 'column' else m['height']
        offsets = []
        for cell, address in enumerate(m['map']):
            if address >= 0:
                index = cell % m['width'] if pattern == 'column' else cell // m['width']
                offsets.append((index, address))
        frames = []
        # Include gaps as dark frames, moving at constant cell speed.
        for index in range(span):
            frame = [BLACK] * n
            for coordinate, address in offsets:
                if coordinate == index:
                    frame[address] = RED
            frames.append(frame)
        return frames
    raise ValueError('Choose a supported diagnostic pattern')


def controller_context(client, m, allow_prefix=False):
    n = validate_map(m)
    info = client.get('/json/info')
    if info.get('ver') != '16.0.1' or info.get('arch') != 'esp32' or not info.get('deviceId'):
        raise ValueError('Diagnostics require WLED 16.0.1 on ESP32')
    cfg = client.get('/json/cfg')
    state = client.get('/json/state')
    new_cfg(cfg, m, 'installation')  # Validate the same bus profile as deployment.
    bus_length = cfg['hw']['led']['ins'][0]['len']
    prefix = allow_prefix and not info['leds'].get('matrix') and n <= bus_length <= 120
    if bus_length != n and not prefix:
        raise ValueError(f'The layout requires exactly {n} physical addresses. Check the planned panel count or apply the configuration.')
    if info.get('live'):
        raise ValueError('Stop the active realtime stream in WLED before testing')
    if state.get('udpn', {}).get('recv'):
        raise ValueError('Disable incoming WLED synchronization before testing')
    if state.get('nl', {}).get('on') or state.get('pl', -1) >= 0:
        raise ValueError('Stop the active WLED nightlight or playlist before running diagnostics')
    return n, info, cfg, state


def brightness_at_bus(cfg, master):
    colors = cfg['light']['gc']
    if colors['bri'] != 1:
        master = math.floor(255 * (master / 255) ** colors['val'] + 0.5)
    return min(255, master * cfg['light']['scale-bri'] // 100)


def json_master_brightness(cfg):
    # Use the same bus brightness as master 25 without brightness gamma.
    # Limit the transmitted color separately so the effective channels remain bounded.
    target = CHANNEL_LIMIT * cfg['light']['scale-bri'] // 100
    if cfg['light']['gc']['bri'] == 1 or target == 0:
        return CHANNEL_LIMIT
    return next(level for level in range(1, 256) if brightness_at_bus(cfg, level) >= target)


def prepare(client, body, trace=None):
    m = body['map']
    n, info, cfg, state = controller_context(client, m)
    canonical = physical_frames(n, body, m)
    gradient = body.get('gradient')
    path = body.get('path', (gradient or {}).get('path', 'raw'))
    if path == 'auto':
        path = 'matrix' if cfg['if']['live']['rlm'] else 'raw'
    check_addressing(client, m, n, path, info, cfg, state, 'ddp')
    live = cfg['if']['live']
    if (live['en'] is not True or live['mso'] or info.get('liveseg') != -1
            or live['maxbri'] or live['offset'] != 0
            or live['dmx']['addr'] not in (1, 2) or not 10 <= live['timeout'] <= 50):
        raise ValueError('Enable whole-strip realtime input, use zero LED offset and DMX address 1 or 2, '
                         'set a 1–5 second timeout and disable Force max brightness in WLED')
    if not state.get('on') and any(seg.get('frz') for seg in state['seg']):
        raise ValueError('Unfreeze the WLED segments before testing from an off state')
    colors = cfg['light']['gc']
    gamma = 1 if live['no-gc'] or colors['col'] == 1 else colors['val']
    brightness = brightness_at_bus(cfg, state['bri'])

    def encode(rgb):
        pixels = address_frame(m, encode_rgb(rgb, gamma, brightness), path)
        return list(ddp_packets(pixels))

    def encode_update(rgb):
        return encode(validate_rgb(n, rgb))

    addressing = '2D virtual matrix coordinates' if path == 'matrix' else (
        '1D physical addresses' if gradient is not None else 'Raw physical addresses')
    if trace is not None:
        encoded = encode_rgb(canonical[0], gamma, brightness)
        virtual = address_frame(m, encoded, path)
        trace.update(transport='DDP', path=path, frames=len(canonical), physicalRGB=canonical[0],
                     wireRGB=virtual, packetLengths=[len(packet) for packet in ddp_packets(virtual)])
    return state['lor'], [encode(rgb) for rgb in canonical], addressing, encode_update


def json_pixels(segment_id, pixels):
    # frz:false makes WLED clear the segment before applying this sparse frame.
    # An empty diagnostic frame still needs one write to trigger rendering.
    values = []
    previous = -2
    for index, rgb in enumerate(pixels):
        if not any(rgb):
            continue
        if index != previous + 1:
            values.append(index)
        values.append(bytes(rgb).hex())
        previous = index
    return {'id': segment_id, 'frz': False, 'i': values or [0, '000000']}


def json_segment(state, m, n, path):
    segments = state['seg']
    segment = segments[0] if len(segments) == 1 else {}
    width, height = (m['width'], m['height']) if path == 'matrix' else (n, 1)
    expected = dict(start=0, stop=width, startY=0, stopY=height, grp=1, spc=0,
                    of=0, rev=False, mi=False, rY=False, mY=False, tp=False, bm=0)
    if any(segment.get(key) != value for key, value in expected.items()):
        raise ValueError('JSON needs one full, untransformed segment with grouping 1 and spacing 0. '
                         'Check the controller in Advanced Troubleshooting or use whole-strip DDP.')
    if segment.get('frz'):
        raise ValueError('Resume the frozen segment in WLED before using JSON. Its pixel buffer cannot be recovered.')
    if segment.get('on') is not True or segment.get('bri') != 255:
        raise ValueError('JSON needs the full segment enabled at full segment brightness. '
                         'Studio limits the master brightness for the test.')
    return segment


def restore_json(client, snapshot):
    info = client.get('/json/info')
    if info.get('deviceId') != snapshot['identity']:
        raise RuntimeError('Controller identity changed before restoration')
    original = snapshot['state']
    segment = snapshot['segment']
    if info.get('live'):
        raise RuntimeError('Stop the competing realtime stream before restoring the test')
    current = client.get('/json/state').get('seg', [])
    if len(current) != 1 or any(current[0].get(key) != value for key, value in segment.items() if key != 'frz'):
        raise RuntimeError('The segment configuration changed during the test. Restore its previous limits and try again.')
    change = {**original, 'tt': 0, 'udpn': {'nn': True},
              'seg': {'id': segment['id'], 'frz': False}}
    # pd restores the preset association without reapplying a saved preset.
    if original['ps'] > 0:
        change['pd'] = original['ps']
    del change['ps']
    client.state(change)
    actual = client.get('/json/state')
    if (any(actual.get(key) != value for key, value in original.items())
            or actual.get('seg') != [segment]):
        raise RuntimeError('WLED state readback differs after restoration')


def visual_frame_seconds(body, frame_count):
    if body.get('pattern') == 'edge-sequence':
        return 10
    return VISUAL_SECONDS / frame_count


def run_json(client, body, pause, recovery, trace, stop):
    m = body['map']
    identify = body.get('purpose') == 'identify' and (body.get('pattern') == 'panel' or 'addresses' in body)
    n, info, cfg, state = controller_context(client, m, allow_prefix=identify)
    canonical = physical_frames(n, body, m)
    path = body.get('path', 'matrix' if info['leds'].get('matrix') else 'raw')
    if path == 'auto':
        path = 'matrix' if info['leds'].get('matrix') else 'raw'
    bus_length = cfg['hw']['led']['ins'][0]['len']
    check_addressing(client, m, bus_length, path, info, cfg, state, 'json')
    segment = json_segment(state, m, bus_length, path)
    if bus_length > n:
        canonical = [frame + [BLACK] * (bus_length - n) for frame in canonical]
    master = json_master_brightness(cfg)
    brightness = brightness_at_bus(cfg, master)
    gamma = 1 if cfg['light']['gc']['col'] == 1 else cfg['light']['gc']['val']
    payloads = [json_pixels(segment['id'], address_frame(m, encode_rgb(rgb, gamma, brightness), path))
                for rgb in canonical]
    if trace is not None:
        trace.update(transport='JSON', path=path, frames=len(canonical), physicalRGB=canonical[0],
                     wireRGB=address_frame(m, encode_rgb(canonical[0], gamma, brightness), path),
                     segmentPayload=payloads[0])
    addressing = 'Mapped virtual coordinates' if path == 'matrix' else 'Raw physical addresses'
    if stop and stop.is_set():
        return addressing
    snapshot = {'identity': info['deviceId'],
                'state': {key: state[key] for key in ('on', 'bri', 'ps')}, 'segment': segment}
    if recovery:
        recovery(snapshot)
    frame_seconds = visual_frame_seconds(body, len(payloads))
    try:
        for index, payload in enumerate(payloads):
            if index and client.get('/json/info').get('live'):
                raise RuntimeError('A competing realtime stream started during the test')
            client.state({'on': True, 'bri': master, 'tt': 0,
                          'udpn': {'nn': True}, 'seg': payload})
            if index == 0:
                receipt = client.get('/json/state')
                if (not receipt.get('on') or receipt.get('bri') != master
                        or not any(seg.get('id') == segment['id'] and seg.get('frz')
                                   for seg in receipt['seg'])):
                    raise RuntimeError('WLED did not report the expected frozen diagnostic segment and brightness')
            if stop:
                if stop.wait(frame_seconds):
                    break
            else:
                pause(frame_seconds)
    finally:
        try:
            restore_json(client, snapshot)
        except Exception as error:
            raise RuntimeError(f'JSON diagnostic restoration failed. Use Restore interrupted test in Advanced Troubleshooting. {error}') from error
        if recovery:
            recovery(None)
    return addressing


def check_project(client, m):
    n, info, cfg, state = controller_context(client, m)
    path = 'matrix' if info['leds'].get('matrix') else 'raw'
    check_addressing(client, m, n, path, info, cfg, state, 'json')
    json_segment(state, m, n, path)
    return path


def inspect(client):
    info = client.get('/json/info')
    cfg = client.get('/json/cfg')
    state = client.get('/json/state')
    live = cfg['if']['live']
    led = cfg['hw']['led']
    return {
        'firmware': info['ver'], 'architecture': info['arch'],
        'physicalBuses': [{key: bus.get(key) for key in ('start', 'len', 'pin', 'rev', 'skip', 'type', 'order')}
                          for bus in led['ins']],
        'logicalLEDs': info['leds']['count'], 'matrix': info['leds'].get('matrix'),
        'matrixPanels': led.get('matrix'), 'activeMap': state.get('ledmap'),
        'segments': [{key: seg.get(key) for key in ('id', 'start', 'stop', 'startY', 'stopY', 'grp', 'spc',
                      'of', 'rev', 'mi', 'rY', 'mY', 'tp', 'm12', 'on', 'bri', 'frz', 'bm')}
                     for seg in state['seg']],
        'realtime': {**{key: live.get(key) for key in
                        ('en', 'rlm', 'mso', 'offset', 'maxbri', 'no-gc', 'timeout')},
                     'dmxStart': live.get('dmx', {}).get('addr'), 'active': info.get('live'),
                     'mode': info.get('lm'), 'mainSegment': state.get('mainseg'),
                     'liveSegment': info.get('liveseg'), 'override': state.get('lor')},
        'brightness': {'on': state['on'], 'master': state['bri'], 'scale': cfg['light']['scale-bri'],
                       'gamma': cfg['light']['gc']},
        'sync': {'runtime': state.get('udpn'), 'interface': cfg['if'].get('sync')},
        'playlist': state.get('pl'), 'nightlight': state.get('nl', {}).get('on'),
    }


def ddp_source(ip):
    # UDP connect chooses the local interface without sending a datagram.
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.connect((ip, DDP_PORT))
        return sock.getsockname()[0]


def own_realtime(receipt, source):
    return (receipt.get('live') and receipt.get('lm') == 'DDP'
            and (not source or not receipt.get('lip') or receipt['lip'] == source))


@contextmanager
def realtime(client, lor, source=None):
    # WLED also times out its realtime input independently when packets stop.
    try:
        if lor:
            client.state({'lor': 0, 'udpn': {'nn': True}})
        yield
    finally:
        try:
            receipt = client.get('/json/info')
            if own_realtime(receipt, source):
                client.state({'live': False, 'udpn': {'nn': True}})
            if own_realtime(client.get('/json/info'), source):
                raise RuntimeError('WLED still reports the Studio DDP stream')
        except Exception as error:
            raise RuntimeError(f'DDP cleanup could not be verified. Check WLED after the realtime timeout. {error}') from error
        finally:
            if lor:
                try:
                    client.state({'lor': lor, 'udpn': {'nn': True}})
                    if client.get('/json/state').get('lor') != lor:
                        raise RuntimeError('Realtime override readback differs')
                except Exception as error:
                    raise RuntimeError(f'Could not restore WLED realtime override to {lor}. {error}') from error


def confirm_realtime(client, source=None):
    receipt = client.get('/json/info')
    if not own_realtime(receipt, source):
        raise RuntimeError('WLED did not report this DDP stream. Check for competing senders and UDP port 4048.')


def run(client, body, send_frame=None, pause=time.sleep, recovery=None, trace=None, stop=None):
    transport = body.get('transport', 'ddp')
    if transport == 'json':
        return run_json(client, body, pause, recovery, trace, stop)
    if transport != 'ddp':
        raise ValueError('Choose JSON or DDP')
    lor, frames, addressing, _ = prepare(client, body, trace)
    sender = send_frame or send_ddp
    source = ddp_source(client.ip) if send_frame is None else None
    frame_seconds = visual_frame_seconds(body, len(frames))
    repeats = math.ceil(frame_seconds / DDP_FRAME_INTERVAL)
    interval = frame_seconds / repeats
    with realtime(client, lor, source):
        for packets in frames:
            for _ in range(repeats):
                sender(client.ip, packets)
                pause(interval)
        confirm_realtime(client, source)
    return addressing


class HeldGradient:
    def __init__(self, client, body, release, send_frame=None):
        self.client = client
        self.release = release
        self.send_frame = send_frame or send_ddp
        self.source = ddp_source(client.ip) if send_frame is None else None
        self.matrix = body['map']
        self.path = body['gradient']['path']
        self.name = body['name']
        self.model = body['gradient'].get('model', 'zone')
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
        self.model = body['gradient'].get('model', 'zone')

    def stop(self):
        self.stopping.set()
        self.thread.join()
        if self.error:
            raise RuntimeError(self.error)

    def stream(self):
        try:
            with realtime(self.client, self.lor, self.source):
                for _ in range(2):
                    self.send_frame(self.client.ip, self.packets)
                    if self.stopping.wait(0.15):
                        return
                confirm_realtime(self.client, self.source)
                self.ready.set()
                deadline = time.monotonic() + 300
                check_at = time.monotonic() + 5
                while time.monotonic() < deadline and not self.stopping.wait(0.15):
                    self.send_frame(self.client.ip, self.packets)
                    if time.monotonic() >= check_at:
                        confirm_realtime(self.client, self.source)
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
