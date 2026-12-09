"""WLED 16.0.1 deployment, using its version-specific file restore interface."""
import copy, json, os, time, uuid, urllib.request, urllib.error
from pathlib import Path
from datetime import datetime

BACKUPS = Path.home()/'.local/state/hexawled-studio/backups'
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
class Client:
    def __init__(self,ip):
        self.ip=ip
        self.opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    def req(self,path,body=None,content='application/json'):
        req=urllib.request.Request('http://'+self.ip+path,data=body,headers={'Content-Type':content,'Cache-Control':'no-cache'})
        with self.opener.open(req,timeout=6) as r:
            data=r.read(1048577)
            if len(data)>1048576: raise ValueError('Response too large')
            return data
    def get(self,path): return json.loads(self.req(path))
    def state(self,obj):
        result=json.loads(self.req('/json/state',json.dumps(obj).encode()))
        if result.get('success') is False or result.get('error'): raise ValueError('WLED rejected state')
        return result
    def file(self,name,optional=False):
        try: return self.get('/edit?func=download&path=/'+name)
        except urllib.error.HTTPError as e:
            if optional and e.code==404:return None
            raise
    def upload(self,name,obj):
        boundary='Hexa'+uuid.uuid4().hex
        body=(f'--{boundary}\r\nContent-Disposition: form-data; name="data"; filename="{name}"\r\nContent-Type: application/json\r\n\r\n'.encode()+json.dumps(obj,separators=(',',':')).encode()+f'\r\n--{boundary}--\r\n'.encode())
        self.req('/upload',body,'multipart/form-data; boundary='+boundary)
    def ready(self,identity,check):
        time.sleep(3)
        deadline=time.monotonic()+35
        while time.monotonic()<deadline:
            try:
                info=self.get('/json/info')
                if info.get('deviceId')!=identity: raise RuntimeError('Controller identity changed')
                cfg=self.get('/json/cfg')
                if check(info,cfg):return info,cfg
            except (OSError,ValueError):pass
            time.sleep(1)
        raise RuntimeError('Controller did not return with expected settings; check WLED and restore backup if necessary')

def validate_map(m):
    w,h=m['width'],m['height']; a=m['map']
    if type(w)!=int or type(h)!=int or not(1<=w<=255 and 1<=h<=255 and w*h<=8192) or not isinstance(a,list) or len(a)!=w*h:raise ValueError('Invalid or oversized matrix (prototype limit 8192 cells, 255 per axis)')
    if any(type(x)!=int or x< -1 for x in a):raise ValueError('Invalid map entries')
    ids=sorted(x for x in a if x>=0); n=len(ids)
    if not 6<=n<=120 or n%6 or ids!=list(range(n)):raise ValueError('Map must contain 6–120 unique sequential zones')
    return n

def new_cfg(cfg,m,mode):
    n=validate_map(m); c=copy.deepcopy(cfg); led=c['hw']['led']; buses=led['ins']
    if len(buses)!=1 or buses[0]['start']!=0 or buses[0]['type']!=22 or len(buses[0]['pin'])!=1 or buses[0].get('rev') or buses[0].get('skip',0):raise ValueError('Expected one forward WS281x bus starting at 0, without skipped LEDs')
    buses[0]['len']=n; led['total']=m['width']*m['height'] if mode=='operation' else n
    if mode=='operation':led['matrix']={'mpc':1,'panels':[dict(b=False,r=False,v=False,s=False,x=0,y=0,w=m['width'],h=m['height'])]}
    else:led.pop('matrix',None)
    # Deliberately disable automatic boot lighting during commissioning.
    c.setdefault('def',{}).update(on=False,ps=0,bri=25)
    return c

def snapshot(client):
    info=client.get('/json/info')
    if info.get('ver')!='16.0.1' or info.get('arch')!='esp32' or not info.get('deviceId'):raise ValueError('This prototype targets WLED 16.0.1 on ESP32 only')
    cfg=client.file('cfg.json'); state=client.get('/json/state'); m=client.file('ledmap.json',True); presets=client.file('presets.json',True)
    return dict(identity=info['deviceId'],ip=client.ip,cfg=cfg,state=state,ledmap=m,presets=presets)

def backup(snap):
    BACKUPS.mkdir(parents=True,exist_ok=True,mode=0o700)
    name=datetime.now().strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex[:8]+'.json'
    p=BACKUPS/name
    with os.fdopen(os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as f:json.dump(snap,f,indent=2);f.flush();os.fsync(f.fileno())
    return name

def segment(n,m,mode):
    return dict(id=0,start=0,stop=m['width'] if mode=='operation' else n,startY=0,stopY=m['height'] if mode=='operation' else 1,grp=1,spc=0,of=0,rev=False,mi=False,rY=False,mY=False,tp=False,frz=False,on=True,bri=255,m12=0,fx=0,col=[[255,0,0],[0,0,0],[0,0,0]])

def deploy(client,m,mode,log):
    if mode not in ('installation','operation'):raise ValueError('Unknown mode')
    n=validate_map(m); snap=snapshot(client); log('Controller and original files read')
    cfg=new_cfg(snap['cfg'],m,mode); name=backup(snap);log('Backup saved: '+name)
    wanted=m if mode=='operation' else {'map':list(range(n))}
    client.state({'on':False,'udpn':{'send':False,'recv':False,'rgrp':0}});log('Output switched off')
    client.upload('ledmap.json',wanted)
    if client.file('ledmap.json')!=wanted:raise RuntimeError('Uploaded map does not match readback')
    log('Map uploaded and verified')
    client.upload('cfg.json',cfg);log('Configuration uploaded; WLED reboots automatically')
    def check(info,actual):
        led=actual['hw']['led']; mat=info['leds'].get('matrix'); expected={'w':m['width'],'h':m['height']} if mode=='operation' else None
        return led['ins']==cfg['hw']['led']['ins'] and mat==expected and info['leds']['count']==(m['width']*m['height'] if expected else n)
    client.ready(snap['identity'],check);log('Reconnected; physical bus and matrix verified')
    state=client.get('/json/state'); segs=[segment(n,m,mode)]+[{'id':v['id'],'stop':0} for v in state['seg'] if v['id']!=0]
    client.state({'on':True,'bri':25,'transition':0,'ledmap':0,'udpn':{'send':False,'recv':False,'rgrp':0},'mainseg':0,'lor':2,'seg':segs});
    actual=client.get('/json/state'); sg=next(v for v in actual['seg'] if v['id']==0)
    fields=['start','stop','grp','spc','of','rev','mi']+(['startY','stopY','rY','mY','tp'] if mode=='operation' else [])
    if actual.get('ledmap')!=0 or any(sg.get(k)!=segs[0][k] for k in fields) or len(actual['seg'])!=1:raise RuntimeError('Segment/map readback mismatch')
    log('Map active; full segment verified; red test at brightness 25/255')
    return name

def restore(client,name,log):
    if not name or Path(name).name!=name or not name.endswith('.json'):raise ValueError('Invalid backup name')
    snap=json.loads((BACKUPS/name).read_text()); info=client.get('/json/info')
    if info.get('deviceId')!=snap['identity']:raise ValueError('Backup belongs to another device')
    old=snapshot(client);log('Pre-restore backup: '+backup(old))
    client.state({'on':False,'udpn':{'send':False,'recv':False,'rgrp':0}})
    if snap['ledmap'] is None:
        try:client.req('/edit?func=delete&path=/ledmap.json')
        except urllib.error.HTTPError as e:
            if e.code!=404:raise
    else:client.upload('ledmap.json',snap['ledmap'])
    if client.file('ledmap.json',True)!=snap['ledmap']:raise RuntimeError('Map restore readback mismatch')
    cfg=copy.deepcopy(snap['cfg']);cfg.setdefault('def',{}).update(on=False,ps=0,bri=25)
    client.upload('cfg.json',cfg)
    client.ready(snap['identity'],lambda i,c:c['hw']['led']['ins']==cfg['hw']['led']['ins'] and c['hw']['led'].get('matrix')==cfg['hw']['led'].get('matrix'))
    st=snap['state'];client.state({'on':False,'bri':min(st.get('bri',25),25),'ledmap':st.get('ledmap',0),'udpn':{'send':False,'recv':False,'rgrp':0},'seg':st['seg']})
    log('Original map and hardware restored; output remains off for safety. Presets were not modified.')

def diagnostic(client,m,pattern):
    n=validate_map(m);info=client.get('/json/info'); state=client.get('/json/state');w,h=m['width'],m['height']
    if info['leds'].get('matrix')!={'w':w,'h':h} or client.file('ledmap.json')!=m or state.get('ledmap')!=0:raise ValueError('Apply current layout before diagnostics')
    sg=state['seg'][0]
    if len(state['seg'])!=1 or any(sg.get(k)!=v for k,v in dict(start=0,stop=w,startY=0,stopY=h,grp=1,spc=0,of=0,rev=False,mi=False,rY=False,mY=False,tp=False).items()):raise ValueError('Reapply layout: segment changed')
    if pattern not in ('horizontal','vertical','diagonal','blackout'):raise ValueError('Unknown pattern')
    # Individual-pixel indices address virtual segment cells in 2D (row-major).
    pixels=[]
    for j in range(w*h):
        x,y=j%w,j//w
        t=x/max(1,w-1) if pattern=='horizontal' else y/max(1,h-1) if pattern=='vertical' else (x+y)/max(1,w+h-2)
        r,g,b=(max(0,1-2*t),1-abs(2*t-1),max(0,2*t-1))
        pixels.append('000000' if pattern=='blackout' or m['map'][j]<0 else '%02X%02X%02X'%tuple(round(255*c) for c in (r,g,b)))
    client.state({'on':True,'bri':25,'transition':0,'udpn':{'send':False,'recv':False,'rgrp':0},'seg':{'id':0,'frz':False,'fx':0,'col':[[0,0,0]]}})
    # Send bounded batches of explicit virtual indices (avoid oversized WLED JSON buffer).
    active=[j for j,v in enumerate(m['map']) if v>=0]
    for i in range(0,len(active),24):
        vals=[]
        for j in active[i:i+24]:vals.extend([j,pixels[j]])
        client.state({'seg':{'id':0,'i':vals}})
