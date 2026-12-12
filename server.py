#!/usr/bin/env python3
"""Local-only static server and restricted WLED API relay; standard library only."""
import ipaddress, json, os, urllib.request, urllib.parse, urllib.error, threading
import signal
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import deploy
import mapping_validation
operation_lock=threading.Lock()
gradient_lock=threading.Lock()
held_gradient=None


def manage_gradient(ip, body):
    global held_gradient
    with gradient_lock:
        current=held_gradient
        active=current is not None and current.thread.is_alive()
        if body is None:
            if current is None or current.client.ip != ip:
                return {'active':False}
            return {'active':active,'name':current.name,'path':current.path,'problem':current.error}
        if body.get('stop') is True:
            if active and current.client.ip == ip:
                current.stop()
            if current is not None and current.client.ip == ip:
                held_gradient=None
            return {'active':False}
        if body.get('name') not in ('horizontal','vertical','diagonal','radial') or not isinstance(body.get('gradient'),dict):
            raise ValueError('Choose a spatial gradient')
        if active:
            if current.client.ip != ip:
                raise ValueError('Stop the gradient on the other controller first')
            current.update(body)
        else:
            if not operation_lock.acquire(blocking=False):
                raise ValueError('A controller operation is already running')
            current=None
            try:
                current=mapping_validation.HeldGradient(deploy.Client(ip),body,operation_lock.release)
                held_gradient=current
                current.start()
            except Exception:
                # An initialized worker owns the lock once its thread has started.
                if current is None or current.thread.ident is None:
                    operation_lock.release()
                raise
        return {'active':True,'name':current.name,'path':current.path}


def stop_held_gradient():
    with gradient_lock:
        if held_gradient is not None and held_gradient.thread.is_alive():
            held_gradient.stop()


def stop_server(*_):
    raise KeyboardInterrupt

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
class Handler(SimpleHTTPRequestHandler):
    def relay(self):
        u=urllib.parse.urlsplit(self.path)
        try:
            ip=ipaddress.IPv4Address(urllib.parse.parse_qs(u.query)['ip'][0]); assert any(ip in ipaddress.ip_network(n) for n in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')),'Private LAN address required'
            if u.path in ('/api/deploy','/api/restore','/api/diagnostic','/api/backups','/api/mapping-validation','/api/gradient'):
                self.manage(u.path,str(ip));return
            route={'/api/info':'/json/info','/api/state':'/json/state'}[u.path]
            body=None
            if self.command=='POST':
                assert route=='/json/state','Unsupported route'; size=int(self.headers.get('Content-Length','0')); assert 0<size<=32768,'Invalid payload size'; body=self.rfile.read(size); json.loads(body)
            req=urllib.request.Request('http://'+str(ip)+route,data=body,headers={'Content-Type':'application/json'},method=self.command)
            locked=self.command=='POST'
            if locked and not operation_lock.acquire(blocking=False):raise ValueError('A controller operation is running')
            try:
                with opener.open(req,timeout=5) as r: payload=r.read(262144);json.loads(payload)
            finally:
                if locked:operation_lock.release()
            self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(payload)
        except Exception as e:
            self.send_response(502);self.send_header('Content-Type','text/plain; charset=utf-8');self.end_headers();self.wfile.write(str(e).encode())
    def manage(self,path,ip):
        log=[]
        try:
            if path=='/api/gradient' and self.command=='GET':
                result={'success':True,**manage_gradient(ip,None)}
            elif path=='/api/backups':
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
                if path=='/api/gradient':
                    result={'success':True,**manage_gradient(ip,body)}
                else:
                    if not operation_lock.acquire(blocking=False):raise ValueError('Another controller operation is running. Stop any active gradient first.')
                    try:
                        client=deploy.Client(ip)
                        if path=='/api/deploy':deploy.deploy(client,body['map'],body['mode'],log.append)
                        elif path=='/api/restore':deploy.restore(client,body['name'],log.append)
                        elif path=='/api/mapping-validation':log.append(mapping_validation.run(client,body))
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
    signal.signal(signal.SIGTERM,stop_server)
    try:
        with ThreadingHTTPServer(('127.0.0.1',8765),Handler) as server:
            server.serve_forever()
    except KeyboardInterrupt:
        stop_held_gradient()
