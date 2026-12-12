"""Headless browser regression with a simulated WLED API. Requires Chromium and ChromeDriver."""
import json
import shutil
import subprocess
import time
import unittest
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread


class QuietStatic(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


@unittest.skipUnless(shutil.which('chromium') and shutil.which('chromedriver'), 'Chromium and ChromeDriver required')
class StudioBrowserTests(unittest.TestCase):
    @classmethod
    def webdriver(cls, path, body=None, method=None):
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(cls.driver + path, data=data, method=method,
                                         headers={'Content-Type': 'application/json'})
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)['value']

    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parent
        static = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietStatic, directory=root))
        worker = Thread(target=static.serve_forever, daemon=True)
        worker.start()
        cls.addClassCleanup(static.server_close)
        cls.addClassCleanup(static.shutdown)
        cls.site = 'http://127.0.0.1:' + str(static.server_port)
        driver = subprocess.Popen(['chromedriver', '--port=0'], stdout=subprocess.PIPE,
                                  stderr=subprocess.STDOUT, text=True)
        cls.addClassCleanup(driver.stdout.close)
        cls.addClassCleanup(driver.wait, 10)
        cls.addClassCleanup(driver.terminate)
        for line in driver.stdout:
            if 'started successfully' in line:
                cls.driver = 'http://127.0.0.1:' + line.rsplit(' ', 1)[-1].strip().rstrip('.')
                break
        else:
            raise RuntimeError('ChromeDriver failed to start')
        result = cls.webdriver('/session', {'capabilities': {'alwaysMatch': {
            'browserName': 'chrome', 'goog:chromeOptions': {'binary': shutil.which('chromium'),
            'args': ['--headless', '--window-size=1280,950']}
        }}})
        cls.session = '/session/' + result['sessionId']
        cls.addClassCleanup(cls.webdriver, cls.session, None, 'DELETE')

    def js(self, script, *args):
        return self.webdriver(self.session + '/execute/sync', {'script': script, 'args': args})

    def wait(self, script):
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            value = self.js(script)
            if value:
                return value
            time.sleep(0.05)
        self.fail('Browser did not reach expected state: ' + script)

    def test_setup_validation_and_advanced_share_saved_state(self):
        self.webdriver(self.session + '/url', {'url': self.site})
        self.assertEqual(self.js("return document.querySelector('[data-area]:not([hidden])').dataset.area"), 'setup')
        self.assertTrue(self.js("return document.querySelector('[data-area=advanced]').hidden && document.querySelector('[data-area=validation]').hidden"))
        fixture = json.loads((Path(__file__).parent / 'fixtures/installation-18.json').read_text())
        self.assertTrue(self.js("return $('connect').disabled && $('continueLayout').disabled && $('applyMode').disabled"))
        self.js("localStorage.setItem('hexa-v3', JSON.stringify(arguments[0]))", {**fixture, 'ip':'10.77.0.2', 'verified':False})
        self.webdriver(self.session + '/refresh', {})
        self.wait("return document.getElementById('count').textContent === '18'")
        self.js("""
            window.calls = [];
            window.guidedResponses = new Map();
            window.confirm = () => true;
            window.fetch = async (url, options={}) => {
                const route=url.split('?')[0];
                const body=options.body && JSON.parse(options.body);
                window.calls.push({route,body});
                if(route==='/api/mapping-validation'&&body.runId){
                    return new Promise(resolve=>guidedResponses.set(body.runId,resolve));
                }
                if(route==='/api/stop-validation'){
                    const finish=guidedResponses.get(body.runId);
                    if(finish){
                        finish({ok:true,json:async()=>({success:true,log:['State restored']})});
                        guidedResponses.delete(body.runId);
                    }
                    return {ok:true,json:async()=>({success:true,stopping:!!finish})};
                }
                const replies={
                  '/api/info':{ver:'16.0.1',arch:'esp32',name:'Simulated WLED'},
                  '/api/gradient':{active:false},
                  '/api/deploy':{log:['Map and segment readback passed']},
                  '/api/mapping-validation':{log:['JSON · mapped; state restored']}
                };
                if(!Object.hasOwn(replies,route))throw Error('Unexpected mocked route '+route);
                if(route==='/api/mapping-validation'&&body.trace&&body.gradient){
                    const physicalRGB=body.gradient.rgb;
                    const wireRGB=body.map.map.map(address=>address<0?[0,0,0]:physicalRGB[address]);
                    replies[route].trace={transport:'JSON',path:'matrix',physicalRGB,wireRGB};
                }
                return {ok:true,json:async()=>({success:true,...replies[route]})};
            };
            $('connect').click();
        """)
        self.wait("return !document.querySelector('[data-step=layout]').hidden")
        self.assertTrue(self.js("""
            return !Array.from(document.querySelectorAll('[data-step]')).some(el=>el.dataset.step==='identify')
                && !document.querySelector('[data-area=setup] [id=guidedRun]');
        """))
        self.assertTrue(self.js("""
            return !$('continueLayout').disabled
                && getComputedStyle($('continueLayout')).backgroundColor==='rgb(140, 221, 176)';
        """))
        self.js("$('continueLayout').click();")
        self.wait("return !document.querySelector('[data-step=apply]').hidden")
        self.js("$('applyMode').click();")
        self.wait("return !document.querySelector('[data-step=finish]').hidden")
        self.assertEqual(self.js("return calls.map(call=>call.route).filter(route=>route!=='/api/gradient')"),
                         ['/api/info', '/api/deploy'])
        self.js("location.hash='#validation';")
        self.wait("return !document.querySelector('[data-area=validation]').hidden")
        self.js("$('guidedExample').open=true;")
        self.wait("return $('guidedExample').querySelector('img').naturalWidth===640")
        self.assertTrue(self.js("return $('guidedExample').querySelector('figcaption').textContent.includes('different panel')"))
        self.assertEqual(self.js("return [...$('guidedProgress').querySelectorAll('button')].map(button=>button.textContent)"),
                         ['Identify a panel', 'Check panel colors'])
        self.js("const select=$('guidedPanel');select.value=6;select.dispatchEvent(new Event('change'));$('guidedRun').click();")
        self.wait("return !$('guidedEnd').hidden && !$('guidedEnd').disabled")
        self.js("document.querySelector('[data-observation=Passed]').click();")
        self.wait("return $('guidedEnd').hidden && $('guidedStatus').textContent.includes('WLED resumed')")
        self.assertTrue(self.js("""
            const start=calls.find(call=>call.body?.pattern==='panel');
            return start.body.panel===6
              && calls.some(call=>call.route==='/api/stop-validation'&&call.body.runId===start.body.runId);
        """))
        self.js("$('guidedProgress').querySelectorAll('button')[1].click();$('guidedRun').click();")
        self.wait("return !$('guidedColorReference').hidden && $('guidedColorPanel').querySelectorAll('polygon').length===6")
        self.assertTrue(self.js("return $('guidedExample').querySelector('img').getAttribute('src').endsWith('panel-color-blending.svg')"))
        self.assertTrue(self.js("return $('guidedColorLegend').textContent.includes('0 · Amber')"))
        self.js("$('guidedEnd').click();")
        self.wait("return $('guidedEnd').hidden && $('guidedStatus').textContent.includes('WLED resumed')")
        self.assertEqual(self.js("return $('guidedResult').textContent"),'')
        self.js("$('guidedRun').click();document.querySelector('[data-observation=Failed]').click();")
        self.wait("return $('guidedEnd').hidden && !$('guidedHelp').hidden")
        self.assertTrue(self.js("return !document.getElementById('guidedHelp').hidden"))
        self.js("const select=$('guidedPanel');select.value=3;select.dispatchEvent(new Event('change'));")
        self.assertTrue(self.js("return $('guidedHelp').hidden && !$('guidedResult').textContent"))
        self.js("const select=$('guidedPanel');select.value=6;select.dispatchEvent(new Event('change'));")
        self.assertTrue(self.js("return !$('guidedHelp').hidden && $('guidedResult').textContent.includes('Failed')"))

        self.js("document.getElementById('guidedHelp').click();")
        self.wait("return !document.querySelector('[data-area=advanced]').hidden")
        self.assertEqual(self.js("return [$('testPattern').value,$('validationPanel').value]"), ['zone', '6'])
        self.js("$('advancedExample').open=true;")
        self.wait("return $('advancedExample').querySelector('img').naturalWidth===640")
        self.assertTrue(self.js("return $('advancedExample').querySelector('img').getAttribute('src').endsWith('zone-spill.svg')"))
        self.assertTrue(self.js("""
            return ![...$('testPattern').options].some(o=>['panel','six','address'].includes(o.value))
                && !$('zoneControls').hidden;
        """))
        self.js("$('zoneBasis').value='address';$('zoneBasis').dispatchEvent(new Event('change'));$('physicalAddress').value=41;$('runPattern').click();")
        self.wait("return calls.some(call=>call.body?.addresses?.[0]===41) && !$('runPattern').disabled")
        self.js("""
            $('testPattern').value='diagonal-split';
            $('testPattern').dispatchEvent(new Event('change'));
            $('samplingModel').value='shared-edge';
            $('samplingModel').dispatchEvent(new Event('change'));
        """)
        self.assertEqual(self.js("return $('facingColorTable').rows.length"), 21)
        self.assertTrue(self.js("return $('advancedExample').querySelector('img').getAttribute('src').endsWith('facing-edge-seam.svg')"))
        self.assertTrue(self.js("""
            return [...$('facingColorTable').rows].every(row=>row.cells[4].textContent==='0, 0, 0')
                && [...$('facingColorTable').rows].filter(row=>row.cells[1].textContent==='Physical only').length===4;
        """))
        self.js("$('runPattern').click();")
        self.wait("return !$('exportDiagnostic').disabled")
        self.assertTrue(self.js("""
            const log=JSON.parse($('diagnosticLog').textContent);
            return log.request.gradient.model==='shared-edge'
                && log.request.gradient.rgb.length===108
                && log.spatial.pairs.every(pair=>pair.wire.delta.join(',')==='0,0,0')
                && [...$('facingColorTable').rows].every(row=>row.cells[5].textContent==='0, 0, 0');
        """))
        self.js("location.hash='#advanced/matrix';")
        self.wait("return !document.querySelector('[data-tool=matrix]').hidden")
        self.assertTrue(self.js("return Array.from($('mapChoice').options).some(x=>x.value==='pitch-50')"))
        self.assertTrue(self.js("return $('matrixMetrics').textContent.includes('21 / 21')"))
        self.js("$('mapChoice').value='pitch-50';$('mapChoice').dispatchEvent(new Event('change'));location.hash='#advanced/patterns';")
        self.wait("return $('diagnosticMap').textContent.includes('24 × 24')")
        self.js("location.hash='#setup/apply';")
        self.wait("return !document.querySelector('[data-step=apply]').hidden")
        self.js("$('applyMode').click();")
        self.wait("return !document.querySelector('[data-step=finish]').hidden")
        self.assertEqual(self.js("return JSON.parse(localStorage.getItem('hexa-v3')).links.length"),17)
        deploy = self.js("return calls.filter(call=>call.route==='/api/deploy').at(-1)")
        self.assertEqual([deploy['body']['map']['width'],deploy['body']['map']['height']],[24,41])


    def test_spatial_wave_example_runs_locally(self):
        self.webdriver(self.session + '/url', {'url': self.site + '/docs/examples/hexagon-wave.html'})
        self.wait("return document.getElementById('status').textContent.includes('20 panels · 120 zones')")
        self.assertEqual(self.js("return document.querySelectorAll('#wall polygon').length"), 120)


if __name__ == '__main__':
    unittest.main()
