import copy, tempfile, unittest
from pathlib import Path
import deploy

MAP={'width':9,'height':29,'map':list(range(54))+[-1]*207}
class Fake:
    ip='192.0.2.1'
    def __init__(self):
        self.cfg={'hw':{'led':{'total':261,'maxpwr':6000,'matrix':{'mpc':1,'panels':[{'w':9,'h':29}]},'ins':[{'start':0,'len':36,'type':22,'pin':[16],'order':0,'rev':False,'skip':0}]}},'nw':{'ins':[{'ssid':'test'}]},'def':{'on':True,'ps':1,'bri':128}}
        self.files={'cfg.json':copy.deepcopy(self.cfg),'ledmap.json':{'width':9,'height':29,'map':list(range(36))+[-1]*225},'presets.json':{'1':{'bri':10}}}
        self.live=False
        self.st={'on':True,'bri':10,'ledmap':0,'seg':[{'id':0,'start':0,'stop':9,'startY':0,'stopY':29}]};self.writes=[]
    def get(self,path):
        if path=='/json/cfg':return copy.deepcopy(self.cfg)
        if path=='/json/state':return copy.deepcopy(self.st)
        led=self.cfg['hw']['led']; obj={'ver':'16.0.1','arch':'esp32','deviceId':'test','live':self.live,'leds':{'count':led['total']}}
        if 'matrix' in led:obj['leds']['matrix']={k:led['matrix']['panels'][0][k] for k in ('w','h')}
        return obj
    def file(self,name,optional=False):return copy.deepcopy(self.files.get(name))
    def upload(self,name,obj):
        self.writes.append(name);self.files[name]=copy.deepcopy(obj)
        if name=='cfg.json':self.cfg=copy.deepcopy(obj)
    def state(self,obj):
        self.writes.append('state');self.st.update(copy.deepcopy(obj));return {'success':True}
    def ready(self,identity,check):
        if not check(self.get('/json/info'),self.cfg):raise RuntimeError('readback mismatch')
class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.old=deploy.BACKUPS;deploy.BACKUPS=Path(self.tmp.name)
        self.c=Fake();self.logs=[]
    def tearDown(self):deploy.BACKUPS=self.old;self.tmp.cleanup()
    def test_expand_restore(self):
        old=copy.deepcopy(self.c.cfg);name=deploy.deploy(self.c,MAP,'operation',self.logs.append)
        self.assertEqual(self.c.cfg['hw']['led']['ins'][0]['len'],54);self.assertEqual(self.c.cfg['nw'],old['nw']);self.assertEqual(self.c.files['ledmap.json'],MAP)
        deploy.restore(self.c,name,self.logs.append);self.assertEqual(self.c.cfg['hw']['led']['ins'][0]['len'],36);self.assertFalse(self.c.st['on']);self.assertEqual(self.c.files['presets.json'],{'1':{'bri':10}})
    def test_raw(self):
        deploy.deploy(self.c,MAP,'installation',self.logs.append);self.assertNotIn('matrix',self.c.cfg['hw']['led']);self.assertEqual(self.c.files['ledmap.json'],{'map':list(range(54))})
    def test_bad_map(self):
        m=copy.deepcopy(MAP);m['map'][0]=1
        with self.assertRaises(ValueError):deploy.deploy(self.c,m,'operation',self.logs.append)
        self.assertEqual(self.c.writes,[])
    def test_bad_bus(self):
        self.c.files['cfg.json']['hw']['led']['ins'][0]['type']=0
        with self.assertRaises(ValueError):deploy.deploy(self.c,MAP,'operation',self.logs.append)
        self.assertEqual(self.c.writes,[])
    def test_live_stream_prevents_deployment_writes(self):
        self.c.live=True
        with self.assertRaisesRegex(ValueError,'Stop active realtime'):
            deploy.deploy(self.c,MAP,'operation',self.logs.append)
        self.assertEqual(self.c.writes,[])
    def test_bad_readback(self):
        self.c.upload=lambda name,obj:None
        with self.assertRaises(RuntimeError):deploy.deploy(self.c,MAP,'operation',self.logs.append)
        self.assertTrue(list(deploy.BACKUPS.glob('*.json')))
if __name__=='__main__':unittest.main()
