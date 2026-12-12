import copy
import json
import math
import struct
import tempfile
from pathlib import Path
from urllib.error import HTTPError
import unittest
from threading import Event
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import mapping_validation as validation
import server

MAP = {'width': 3, 'height': 3, 'map': [5, -1, 2, 1, -1, 4, 3, -1, 0]}
BLACK = (0, 0, 0)
TARGET = [[25, 0, 0], [10, 15, 0], [0, 20, 5], [0, 1, 24], [0, 0, 25], [2, 23, 0]]


def receive_frame(packets, length):
    """Reconstruct the WLED frame buffer from RGB byte offsets."""
    frame = bytearray(length * 3)
    written = set()
    for packet in packets:
        _, _, _, _, offset, size = struct.unpack('!BBBBIH', packet[:10])
        assert len(packet) == 10 + size and not offset % 3 and not size % 3
        assert offset + size <= len(frame)
        indices = set(range(offset, offset + size))
        assert not written & indices
        written.update(indices)
        frame[offset:offset + size] = packet[10:]
    assert len(written) == len(frame)
    return bytes(frame)


def apply_wled_map(frame, m, n):
    physical = bytearray(n * 3)
    for logical, address in enumerate(m['map']):
        if address != -1:
            physical[address * 3:address * 3 + 3] = frame[logical * 3:logical * 3 + 3]
    return bytes(physical)


class FakeController:
    ip = '192.0.2.1'

    def __init__(self):
        self.info = {'ver': '16.0.1', 'arch': 'esp32', 'deviceId': 'test', 'live': False,
                     'liveseg': -1, 'lm': '', 'leds': {'count': 9, 'matrix': {'w': 3, 'h': 3}}}
        self.cfg = {
            'hw': {'led': {
                'ins': [{'start': 0, 'len': 6, 'type': 22, 'pin': [16], 'rev': False, 'skip': 0}],
                'matrix': {'panels': [dict(b=False, r=False, v=False, s=False, x=0, y=0, w=3, h=3)]},
            }},
            'if': {'live': {'en': True, 'mso': False, 'maxbri': False, 'offset': 0,
                            'dmx': {'addr': 1}, 'timeout': 25, 'rlm': False, 'no-gc': True}},
            'light': {'scale-bri': 100, 'gc': {'bri': 1, 'col': 2.2, 'val': 2.2}},
        }
        self.runtime = {'on': True, 'bri': 80, 'ledmap': 0, 'lor': 2, 'ps': 5,
                        'seg': [{'id': 0, 'fx': 28, 'frz': False}], 'pl': -1}
        self.map = copy.deepcopy(MAP)
        self.compact_map = True
        self.writes = []
        self.frames = []

    def get(self, path):
        return copy.deepcopy({'/json/info': self.info, '/json/state': self.runtime,
                              '/json/cfg': self.cfg}[path])

    def req(self, path):
        assert path == '/edit?func=download&path=/ledmap.json'
        if self.map is None:
            raise HTTPError(path,404,'Not Found',{},None)
        separators = (',', ':') if self.compact_map else None
        return json.dumps(self.map, separators=separators).encode()

    def state(self, change):
        self.writes.append(change)
        if 'bri' in change:
            self.runtime['bri'] = change['bri']
            self.runtime['on'] = change['on']
        if 'seg' in change:
            seg = self.runtime['seg'][0]
            seg['frz'] = 'i' in change['seg'] or change['seg']['frz']
            if 'i' in change['seg']:
                rgb = bytearray(self.info['leds']['count']*3)
                for token in change['seg']['i']:
                    if isinstance(token,int):
                        index = token
                    else:
                        rgb[index*3:index*3+3] = bytes.fromhex(token)
                        index += 1
                self.frames.append(apply_wled_map(rgb,self.map,len(self.map['map'])-self.map['map'].count(-1))
                                   if self.map is not None else bytes(rgb))
                self.runtime['ps'] = -1
        if 'pd' in change:
            self.runtime['ps'] = change['pd']
        if 'lor' in change:
            self.runtime['lor'] = change['lor']
        if change.get('live') is False:
            self.info.update(live=False, lm='')

    def receive(self, ip, packets):
        assert ip == self.ip and self.runtime['lor'] == 0
        # Whole-strip DDP writes absolute indices without rendering segments.
        length = sum(len(p) - 10 for p in packets) // 3
        self.frames.append(receive_frame(packets, length))
        self.info.update(live=True, lm='DDP')

    def installation(self):
        self.info['leds'] = {'count': self.cfg['hw']['led']['ins'][0]['len']}
        self.cfg['hw']['led'].pop('matrix', None)
        self.cfg['if']['live']['rlm'] = False
        self.map = None

    def operation(self, m):
        self.info['leds'] = {'count': m['width'] * m['height'],
                             'matrix': {'w': m['width'], 'h': m['height']}}
        self.cfg['hw']['led']['matrix'] = {'panels': [
            dict(b=False, r=False, v=False, s=False, x=0, y=0, w=m['width'], h=m['height'])]}
        self.cfg['if']['live']['rlm'] = True
        self.map = copy.deepcopy(m)

    def run(self, **body):
        return validation.run(self, {'map': MAP, **body}, self.receive, pause=lambda _: None)


class MappingValidationTests(unittest.TestCase):
    def setUp(self):
        self.controller = FakeController()

    def test_ddp_header_offsets_and_last_push(self):
        pixels = [(0, 25, 0)] * 984
        packets = list(validation.ddp_packets(pixels))
        self.assertEqual(len(packets), 3)
        for i, packet in enumerate(packets):
            flags, seq, kind, destination, offset, length = struct.unpack('!BBBBIH', packet[:10])
            self.assertEqual(flags, 0x41 if i == 2 else 0x40)
            self.assertEqual((seq, kind, destination, offset, length),
                             (0, 0x0B, 1, i * 1440, len(packet) - 10))
        self.assertEqual(b''.join(p[10:] for p in packets), bytes((0, 25, 0)) * 984)

    def test_raw_pair_and_restore(self):
        c = self.controller
        c.runtime['bri']=255
        before = copy.deepcopy(c.runtime)
        self.assertEqual(c.run(addresses=[2, 4]), 'Raw physical addresses')
        self.assertEqual(c.frames[0], bytes((0, 0, 0) * 2 + (0, 25, 0)
                                           + (0, 0, 0) + (0, 25, 0) + (0, 0, 0)))
        self.assertEqual(c.runtime, before)
        self.assertEqual(c.writes, [{'lor': 0, 'udpn': {'nn': True}},
                                    {'live': False, 'udpn': {'nn': True}},
                                    {'lor': 2, 'udpn': {'nn': True}}])

    def test_sequence_uses_one_realtime_window(self):
        c = self.controller
        c.runtime['bri']=255
        order = [4, 3, 2, 1, 0, 5]
        delays = []
        validation.run(c, {'map': MAP, 'rotation': order}, c.receive, pause=delays.append)
        repeats = math.ceil(2.5 / validation.DDP_FRAME_INTERVAL)
        self.assertAlmostEqual(sum(delays), 15)
        self.assertEqual(len(c.frames), repeats * 6)
        for frame, address in zip(c.frames[::repeats], order):
            self.assertEqual(frame.index(25), address * 3 + 1)
            self.assertEqual(frame.count(25), 1)
        self.assertEqual(len(c.writes), 3)

    def test_raw_and_matrix_paths_match_across_packet_boundaries(self):
        c = self.controller
        # Occupied cells span all three DDP packets, with holes between cells.
        n = 108
        cells = [-1] * 984
        for address in range(n):
            cells[(address * 7) % n * 9 + 12] = address
        m = {'width': 24, 'height': 41, 'map': cells}
        rgb = [[i % 26, (i * 3) % 26, (i * 7) % 26] for i in range(n)]
        c.cfg['hw']['led']['ins'][0]['len'] = n
        c.runtime['bri'] = 255
        c.installation()
        self.assertEqual(c.run(map=m, gradient={'path': 'raw', 'rgb': rgb}), '1D physical addresses')
        raw = c.frames[0]
        self.assertEqual(raw, bytes(channel for pixel in rgb for channel in pixel))
        c.frames.clear()

        c.operation(m)
        c.runtime['seg'] = [{'id': 0, 'start': 4, 'startY': 2, 'm12': 7, 'grp': 3, 'spc': 2,
                             'of': 4, 'mi': True, 'mY': True, 'rev': True, 'rY': True, 'tp': True}]
        before = copy.deepcopy(c.runtime)
        self.assertEqual(c.run(map=m, gradient={'path': 'matrix', 'rgb': rgb}), '2D virtual matrix coordinates')
        self.assertEqual(c.runtime, before)
        frame = c.frames[0]
        self.assertTrue(all(f == frame for f in c.frames))
        self.assertEqual(len(frame), 984 * 3)
        self.assertEqual(apply_wled_map(frame, m, n), raw)
        for cell, address in enumerate(cells):
            if address == -1:
                self.assertEqual(frame[cell * 3:cell * 3 + 3], bytes(BLACK))

    def test_raw_gradient_is_independent_of_map_cell_order(self):
        reordered = dict(MAP, map=list(reversed(MAP['map'])))
        self.assertEqual(validation.address_frame(MAP, TARGET, 'raw'),
                         validation.address_frame(reordered, TARGET, 'raw'))

    def test_gradient_corrects_double_dimming_and_caps_steady_bus_output(self):
        for brightness in (3, 24, 25, 50, 128, 254, 255):
            for gamma in (1, 2.2, 2.8):
                with self.subTest(brightness=brightness, gamma=gamma):
                    frame = validation.encode_rgb(TARGET, gamma, brightness)
                    channel = math.floor(255 * (frame[0][0] / 255) ** gamma + 0.5)
                    bus_peak = channel if brightness == 255 else ((channel * brightness + 127) >> 8) | 1
                    self.assertLessEqual(bus_peak, validation.CHANNEL_LIMIT)
                    if brightness == 24:
                        self.assertEqual(bus_peak, 25)
        c = self.controller
        c.installation()
        c.runtime['bri'] = 25
        c.cfg['light']['scale-bri'] = 99
        c.run(gradient={'path': 'raw', 'rgb': TARGET})
        self.assertEqual(c.frames[0][0], 255)

    def test_gamma_corrected_level_stays_bounded(self):
        for gamma in (0.1, 1, 2.2, 2.8, 3):
            frame = validation.encode_rgb(validation.zone_frame(6, [3]), gamma, 255)
            predicted = int((frame[3][1] / 255) ** gamma * 255 + 0.5)
            self.assertLessEqual(predicted, validation.CHANNEL_LIMIT)

    def test_validation_errors_leave_controller_untouched(self):
        c = self.controller
        for body in ({'addresses': [6]}, {'addresses': [2, 2]}, {'rotation': [0, 0, 1, 2, 3, 4]},
                     {'addresses': [0], 'pattern': 'vertical'}, {'pattern': 'unknown'}):
            with self.subTest(body=body), self.assertRaises(ValueError):
                c.run(**body)
        with self.assertRaisesRegex(ValueError, '1D installation'):
            c.run(transport='json',path='raw',gradient={'rgb': TARGET})
        with self.assertRaisesRegex(ValueError, 'turn on Respect'):
            c.run(gradient={'path': 'matrix', 'rgb': TARGET})
        c.operation(MAP)
        c.map['map'].reverse()
        with self.assertRaisesRegex(ValueError, 'must match'):
            c.run(gradient={'path': 'matrix', 'rgb': TARGET})
        c.operation(MAP)
        c.compact_map = False
        with self.assertRaisesRegex(ValueError, 'compact'):
            c.run(gradient={'path': 'matrix', 'rgb': TARGET})
        c.compact_map = True
        c.cfg['hw']['led']['matrix']['panels'][0]['r'] = True
        with self.assertRaisesRegex(ValueError, 'row-major'):
            c.run(gradient={'path': 'matrix', 'rgb': TARGET})
        c.installation()
        with self.assertRaisesRegex(ValueError, '2D gradient requires'):
            c.run(gradient={'path': 'matrix', 'rgb': TARGET})
        for invalid in (TARGET[:-1], [[26, 0, 0]] * 6, [[True, 1, 1]] * 6):
            with self.assertRaisesRegex(ValueError, 'bounded RGB'):
                c.run(gradient={'path': 'raw', 'rgb': invalid})
        c.cfg['if']['live']['rlm'] = True
        with self.assertRaisesRegex(ValueError, 'raw addressing'):
            c.run(addresses=[1])
        c.cfg['if']['live']['rlm'] = False
        c.cfg['if']['live']['timeout'] = 650
        with self.assertRaisesRegex(ValueError, 'timeout'):
            c.run(addresses=[1])
        self.assertFalse(c.writes)
        self.assertFalse(c.frames)

    def json_ready(self, mapped):
        c = self.controller
        if mapped:
            c.operation(MAP)
        else:
            c.installation()
        c.runtime['seg'] = [dict(id=0, start=0, stop=3 if mapped else 6,
                                 startY=0, stopY=3 if mapped else 1, grp=1, spc=0, of=0,
                                 rev=False, mi=False, rY=False, mY=False, tp=False, bm=0,
                                 fx=28, m12=4, on=True, bri=255, frz=False)]
        c.cfg['if']['live']['en'] = False  # JSON does not require the realtime receiver.
        c.cfg['if']['live']['mso'] = True
        c.cfg['light']['gc']['col'] = 1
        return c

    def test_json_holds_static_patterns_and_each_edge_pair(self):
        c = self.json_ready(False)
        for body, expected in [
            ({'pattern':'alternating'}, [15]),
            ({'rotation':[0,1,2,3,4,5]}, [2.5]*6),
            ({'pattern':'edge-sequence','pairs':[[0,1],[4,5]]}, [10,10]),
            ({'pattern':'column'}, [5]*3),
        ]:
            with self.subTest(body=body):
                delays = []
                validation.run(c, {'map':MAP,'transport':'json',**body}, pause=delays.append)
                self.assertEqual(delays, expected)

    def test_stop_guided_test_restores_state_and_checks_identity(self):
        c = self.json_ready(False)
        before = copy.deepcopy(c.runtime)
        started = Event()
        write = c.state

        def observe(change):
            write(change)
            if 'i' in change['seg']:
                started.set()

        with tempfile.TemporaryDirectory() as directory:
            with patch.object(server.deploy, 'BACKUPS', Path(directory)/'backups'), patch.object(c, 'state', side_effect=observe):
                body = {'map':MAP,'transport':'json','pattern':'panel','panel':0,'runId':'test-run'}
                with ThreadPoolExecutor(max_workers=1) as pool:
                    pending = pool.submit(server.run_validation,c,body,{})
                    try:
                        self.assertTrue(started.wait(2))
                        self.assertFalse(server.stop_guided_test('192.0.2.2','test-run'))
                        self.assertFalse(server.stop_guided_test(c.ip,'wrong-run'))
                    finally:
                        stopped = server.stop_guided_test(c.ip,'test-run')
                    self.assertTrue(stopped)
                    self.assertEqual(pending.result(timeout=2),'Raw physical addresses')
                self.assertFalse(server.recovery_path(c.ip).exists())
        self.assertEqual(c.runtime,before)
        self.assertFalse(server.stop_guided_test(c.ip,'test-run'))

    def test_json_alternating_canonical_and_raw_vs_mapped(self):
        c = self.json_ready(False)
        c.runtime['on'] = False
        state = copy.deepcopy(c.runtime)
        trace = {}
        snapshots = []
        body = {'map':MAP,'transport':'json','pattern':'alternating','path':'auto'}
        self.assertEqual(validation.run(c,body,pause=lambda _:None,recovery=snapshots.append,trace=trace),
                         'Raw physical addresses')
        self.assertEqual(c.runtime,state)
        self.assertEqual(trace['physicalRGB'],[(25,0,0),BLACK]*3)
        self.assertEqual(snapshots[0]['state']['bri'],state['bri'])
        self.assertIsNone(snapshots[1])
        self.assertEqual(c.writes[0]['seg']['i'],[0,'f50000',2,'f50000',4,'f50000'])
        self.assertNotIn('transition',c.writes[0])
        self.assertNotIn('lor',c.writes[0])
        raw = c.frames[-1]
        c = self.json_ready(True)
        c.cfg['if']['live']['rlm'] = False
        self.assertEqual(c.run(transport='json',pattern='alternating',path='auto'),'Mapped virtual coordinates')
        self.assertEqual(c.frames[-1],raw)

    def test_json_vs_ddp_has_same_physical_frame_with_matching_encoding(self):
        c = self.json_ready(True)
        c.runtime['bri']=25
        c.run(transport='json',path='matrix',pattern='six',panel=0)
        expected = c.frames[-1]
        c.cfg['if']['live'].update(en=True,mso=False,rlm=True)
        c.run(transport='ddp',path='matrix',pattern='six',panel=0)
        self.assertEqual(apply_wled_map(c.frames[-1], MAP, 6),expected)
        self.assertEqual(len(set(expected[i:i+3] for i in range(0,len(expected),3))),6)

    def test_full_twenty_panel_pattern_and_sparse_json_frames(self):
        frame = validation.physical_frames(120,{'pattern':'alternating'},MAP)[0]
        self.assertEqual(frame,[(25,0,0),BLACK]*60)
        for width,height in [(24,41),(80,80)]:
            cells = [-1] * (width*height)
            for address in range(120):
                cells[address*(len(cells)//120)]=address
            matrix = {'width':width,'height':height,'map':cells}
            logical=validation.address_frame(matrix,frame,'matrix')
            self.assertEqual(len(validation.json_pixels(0,logical)['i']),120)
        self.assertEqual(validation.json_pixels(0,[BLACK]),{'id':0,'frz':False,'i':[0,'000000']})
        self.assertEqual(len(validation.physical_frames(6,{'pattern':'row'},MAP)),MAP['height'])

    def test_json_compensates_for_master_brightness_gamma(self):
        c = self.json_ready(False)
        c.cfg['light']['gc'].update(bri=2.8,val=2.8)
        c.cfg['light']['scale-bri'] = 99
        before=copy.deepcopy(c.runtime)
        c.run(transport='json',pattern='alternating')
        master = c.writes[0]['bri']
        self.assertGreater(master,25)
        self.assertEqual(validation.brightness_at_bus(c.cfg,master),24)
        self.assertEqual(c.runtime,before)

    def test_setup_identification_accepts_existing_longer_raw_bus(self):
        c = self.json_ready(False)
        c.cfg['hw']['led']['ins'][0]['len'] = 12
        c.runtime['seg'][0]['stop'] = 12
        c.installation()
        with self.assertRaisesRegex(ValueError,'exactly 6 physical'):
            c.run(transport='json',pattern='alternating')
        c.run(transport='json',pattern='panel',panel=0,purpose='identify')
        self.assertEqual(len(c.frames[-1]),36)
        self.assertEqual(c.frames[-1][18:],bytes(18))

    def test_json_prerequisites_prevent_writes(self):
        c=self.json_ready(False)
        c.map={'map':[5,4,3,2,1,0]}
        with self.assertRaisesRegex(ValueError,'identity map'):
            c.run(transport='json',pattern='panel',panel=0)
        c.map={'map':list(range(6))}
        for key,value in [('grp',2),('spc',1),('of',1),('rev',True),('mi',True),('tp',True),
                          ('on',False),('frz',True)]:
            segment = c.runtime['seg'][0]
            original=segment[key]
            segment[key]=value
            with self.assertRaises(ValueError):
                c.run(transport='json',pattern='panel',panel=0)
            segment[key]=original
        c.info['live']=True
        with self.assertRaisesRegex(ValueError,'active realtime'):
            c.run(transport='json',pattern='panel',panel=0)
        self.assertFalse(c.writes)

    def test_json_restoration_runs_after_send_failure(self):
        c=self.json_ready(False)
        before=copy.deepcopy(c.runtime)
        write=c.state

        def unreliable(change):
            write(change)
            if 'i' in change['seg']:
                raise OSError('request interrupted after delivery')

        with patch.object(c,'state',side_effect=unreliable), self.assertRaisesRegex(OSError,'interrupted'):
            c.run(transport='json',pattern='panel',panel=0)
        self.assertEqual(c.runtime,before)

    def test_failed_restoration_preserves_recovery_record(self):
        c=self.json_ready(False)
        body={'transport':'json','map':MAP,'addresses':[2]}
        write=c.state
        before=copy.deepcopy(c.runtime)

        def unreliable(change):
            if 'i' not in change['seg']:
                raise OSError('disconnected')
            write(change)

        with tempfile.TemporaryDirectory() as directory:
            with patch.object(server.deploy,'BACKUPS',Path(directory)/'backups'):
                with patch.object(c,'state',side_effect=unreliable), self.assertRaisesRegex(RuntimeError,'restoration failed'):
                    validation.run(c,body,pause=lambda _:None,recovery=lambda value:server.save_recovery(c.ip,value))
                with self.assertRaisesRegex(ValueError,'Restore the interrupted'):
                    server.require_restored(c.ip)
                recovery=server.recovery_path(c.ip)
                self.assertEqual(recovery.stat().st_mode & 0o777,0o600)
                validation.restore_json(c,json.loads(recovery.read_text()))
                server.save_recovery(c.ip,None)
                server.require_restored(c.ip)
        self.assertEqual(c.runtime,before)

    def test_error_after_transmission_still_restores_override_and_exits_live(self):
        c = self.controller
        c.runtime['lor'] = 1

        def failed_send(ip, packets):
            c.receive(ip, packets)
            raise OSError('simulated socket failure')

        with self.assertRaisesRegex(OSError, 'simulated'):
            validation.run(c, {'map': MAP, 'addresses': [1]}, failed_send, pause=lambda _: None)
        self.assertEqual(c.runtime['lor'], 1)
        self.assertFalse(c.info['live'])

    def test_missing_ddp_readback_reports_failure_and_releases_override(self):
        c = self.controller
        with self.assertRaisesRegex(RuntimeError, 'did not report this DDP'):
            validation.run(c, {'map': MAP, 'addresses': [1]}, lambda *_: None, pause=lambda _: None)
        self.assertEqual(c.runtime['lor'], 2)
        self.assertFalse(c.info['live'])


    def test_held_gradient_switches_in_place_and_stop_restores(self):
        c = self.controller
        c.installation()
        c.runtime['bri'] = 255
        first = {'map': MAP, 'name': 'horizontal', 'gradient': {'path': 'raw', 'rgb': TARGET}}
        replacement = {'map': MAP, 'name': 'vertical',
                       'gradient': {'path': 'raw', 'rgb': list(reversed(TARGET))}}
        expected = bytes(channel for pixel in reversed(TARGET) for channel in pixel)
        replacement_seen = Event()

        def receive(ip, packets):
            c.receive(ip, packets)
            if c.frames[-1] == expected:
                replacement_seen.set()

        with patch.object(server.deploy, 'Client', return_value=c), patch.object(validation, 'send_ddp', receive):
            try:
                self.assertTrue(server.manage_gradient(c.ip, first)['active'])
                self.assertTrue(server.operation_lock.locked())
                self.assertEqual(server.manage_gradient(c.ip, None)['name'], 'horizontal')
                self.assertEqual(server.manage_gradient(c.ip, replacement)['name'], 'vertical')
                self.assertTrue(replacement_seen.wait(2))
                self.assertTrue(c.info['live'])
                self.assertEqual(len(c.writes), 1)
                self.assertFalse(server.manage_gradient(c.ip, {'stop': True})['active'])
                self.assertFalse(server.manage_gradient(c.ip, None)['active'])
            finally:
                server.manage_gradient(c.ip, {'stop': True})
        self.assertFalse(c.info['live'])
        self.assertEqual(c.runtime['lor'], 2)
        self.assertFalse(server.operation_lock.locked())

    def test_held_gradient_failure_releases_realtime_and_lock(self):
        c = self.controller
        c.installation()
        body = {'map': MAP, 'name': 'horizontal', 'gradient': {'path': 'raw', 'rgb': TARGET}}
        released = Event()

        def failed_send(ip, packets):
            c.receive(ip, packets)
            raise OSError('simulated stream failure')

        held = validation.HeldGradient(c, body, released.set, failed_send)
        with self.assertRaisesRegex(RuntimeError, 'simulated stream failure'):
            held.start()
        self.assertTrue(released.is_set())
        self.assertFalse(c.info['live'])
        self.assertEqual(c.runtime['lor'], 2)


if __name__ == '__main__':
    unittest.main()
