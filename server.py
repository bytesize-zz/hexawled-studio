#!/usr/bin/env python3
"""Local-only static server and restricted WLED API relay; standard library only."""
import ipaddress, json, os, urllib.request, urllib.parse, urllib.error, threading
import deploy
operation_lock=threading.Lock()
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
class Handler(SimpleHTTPRequestHandler):
    def relay(self):
        u=urllib.parse.urlsplit(self.path)
        try:
            ip=ipaddress.IPv4Address(urllib.parse.parse_qs(u.query)['ip'][0]); assert any(ip in ipaddress.ip_network(n) for n in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')),'Private LAN address required'
            if u.path in ('/api/deploy','/api/restore','/api/diagnostic','/api/backups'):
                self.manage(u.path,str(ip));return
            route={'/api/info':'/json/info','/api/state':'/json/state'}[u.path]
            body=None
            if self.command=='POST':
                assert route=='/json/state','Unsupported route'; size=int(self.headers.get('Content-Length','0')); assert 0<size<=32768,'Invalid payload size'; body=self.rfile.read(size); json.loads(body)
            req=urllib.request.Request('http://'+str(ip)+route,data=body,headers={'Content-Type':'application/json'},method=self.command)
            with opener.open(req,timeout=5) as r: payload=r.read(262144);json.loads(payload)
            self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(payload)
        except Exception as e:
            self.send_response(502);self.send_header('Content-Type','text/plain; charset=utf-8');self.end_headers();self.wfile.write(str(e).encode())
    def manage(self,path,ip):
        log=[]
        try:
            if path=='/api/backups':
                if self.command!='GET':raise ValueError('GET required')
                client=deploy.Client(ip); identity=client.get('/json/info').get('deviceId')
                names=[]
                for f in sorted(deploy.BACKUPS.glob('*.json'),reverse=True):
                    try:
                        if json.loads(f.read_text()).get('identity')==identity:names.append(f.name)
                    except (OSError,ValueError):pass
                result={'success':True,'backups':names}
            else:
                if self.command!='POST':raise ValueError('POST required')
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=131072:raise ValueError('Invalid payload size')
                body=json.loads(self.rfile.read(size))
                if not operation_lock.acquire(blocking=False):raise ValueError('Another deployment is running')
                try:
                    client=deploy.Client(ip)
                    if path=='/api/deploy':deploy.deploy(client,body['map'],body['mode'],log.append)
                    elif path=='/api/restore':deploy.restore(client,body['name'],log.append)
                    else:deploy.diagnostic(client,body['map'],body['pattern']);log.append('Diagnostic sent; verify visually on wall')
                finally:operation_lock.release()
                result={'success':True,'log':log}
        except Exception as e:result={'success':False,'log':log,'message':str(e)}
        payload=json.dumps(result).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(payload)
    def do_GET(self):
        if self.path.startswith('/api/'): self.relay()
        else: super().do_GET()
    def do_POST(self):
        if self.headers.get('Origin') not in ('http://127.0.0.1:8765','http://localhost:8765'): self.send_error(403);return
        self.relay()
if __name__=='__main__':
    os.chdir(Path(__file__).resolve().parent)
    print('HexaWLED Studio: http://127.0.0.1:8765',flush=True)
    ThreadingHTTPServer(('127.0.0.1',8765),Handler).serve_forever()
