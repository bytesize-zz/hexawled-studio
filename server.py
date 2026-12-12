#!/usr/bin/env python3
"""Local-only static server and restricted WLED API relay; standard library only."""
import ipaddress, json, os, urllib.request, urllib.parse, urllib.error, threading
import signal
import hashlib
import tempfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import deploy
import mapping_validation
operation_lock=threading.Lock()
gradient_lock=threading.Lock()
held_gradient=None
guided_lock=threading.Lock()
guided_test=None


def recovery_path(ip):
    name = hashlib.sha256(ip.encode()).hexdigest() + '.json'
    return deploy.BACKUPS.parent / 'interrupted-tests' / name


def save_recovery(ip, snapshot):
    path = recovery_path(ip)
    if snapshot is None:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, delete=False) as stream:
        pending = Path(stream.name)
        try:
            json.dump(snapshot, stream)
            stream.flush()
            os.fsync(stream.fileno())
            os.replace(pending, path)
        finally:
            pending.unlink(missing_ok=True)


def require_restored(ip):
    if recovery_path(ip).exists():
        raise ValueError('Restore the interrupted JSON test in Advanced Troubleshooting before starting another operation.')


def stop_guided_test(ip, run_id):
    with guided_lock:
        current=guided_test
        if current is None or (ip,run_id)!=current[:2]:
            return False
        current[2].set()
        return True


def run_validation(client, body, trace):
    global guided_test
    run_id=body.get('runId')
    stop=None
    if run_id is not None:
        if (not isinstance(run_id,str) or not 1<=len(run_id)<=64
                or body.get('transport')!='json' or body.get('pattern') not in ('panel','six')):
            raise ValueError('Only guided JSON panel tests can be stopped')
        stop=threading.Event()
        with guided_lock:
            guided_test=(client.ip,run_id,stop)
    try:
        require_restored(client.ip)
        return mapping_validation.run(client,body,recovery=lambda value:save_recovery(client.ip,value),
                                      trace=trace if body.get('trace') is True else None,stop=stop)
    finally:
        if stop:
            with guided_lock:
                guided_test=None


def manage_gradient(ip, body):
    global held_gradient
    with gradient_lock:
        current=held_gradient
        active=current is not None and current.thread.is_alive()
        if body is None:
            if current is None or current.client.ip != ip:
                return {'active':False}
            return {'active':active,'name':current.name,'model':current.model,'path':current.path,'addressing':current.addressing,'problem':current.error}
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
                require_restored(ip)
                current=mapping_validation.HeldGradient(deploy.Client(ip),body,operation_lock.release)
                held_gradient=current
                current.start()
            except Exception:
                # An initialized worker owns the lock once its thread has started.
                if current is None or current.thread.ident is None:
                    operation_lock.release()
                raise
        return {'active':True,'name':current.name,'model':current.model,'path':current.path,'addressing':current.addressing}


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
            if u.path in ('/api/deploy','/api/restore','/api/backups','/api/mapping-validation','/api/gradient','/api/inspect','/api/diagnostic-recovery','/api/check-project','/api/stop-validation'):
                self.manage(u.path,str(ip));return
            route={'/api/info':'/json/info','/api/state':'/json/state'}[u.path]
            body=None
            if self.command=='POST':
                assert route=='/json/state','Unsupported route'; size=int(self.headers.get('Content-Length','0')); assert 0<size<=32768,'Invalid payload size'; body=self.rfile.read(size); json.loads(body)
            req=urllib.request.Request('http://'+str(ip)+route,data=body,headers={'Content-Type':'application/json'},method=self.command)
            locked=self.command=='POST'
            if locked and not operation_lock.acquire(blocking=False):raise ValueError('A controller operation is running')
            try:
                if locked: require_restored(str(ip))
                with opener.open(req,timeout=5) as r: payload=r.read(262144);json.loads(payload)
            finally:
                if locked:operation_lock.release()
            self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(payload)
        except Exception as e:
            self.send_response(502);self.send_header('Content-Type','text/plain; charset=utf-8');self.end_headers();self.wfile.write(str(e).encode())
    def manage(self,path,ip):
        log=[]
        trace={}
        try:
            if path=='/api/gradient' and self.command=='GET':
                result={'success':True,**manage_gradient(ip,None)}
            elif path=='/api/inspect' and self.command=='GET':
                result={'success':True, 'controller':mapping_validation.inspect(deploy.Client(ip)),
                        'recoveryPending':recovery_path(ip).exists()}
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
                elif path=='/api/stop-validation':
                    result={'success':True,'stopping':stop_guided_test(ip,body.get('runId'))}
                else:
                    if not operation_lock.acquire(blocking=False):raise ValueError('Another controller operation is running. Stop any active gradient first.')
                    try:
                        client=deploy.Client(ip)
                        if path=='/api/check-project':
                            address_mode = mapping_validation.check_project(client,body['map'])
                            log.append('Physical bus, map and segment verified · ' + ('2D operation' if address_mode=='matrix' else '1D installation'))
                        elif path=='/api/diagnostic-recovery':
                            path_to_snapshot = recovery_path(ip)
                            if not path_to_snapshot.exists():
                                raise ValueError('No interrupted JSON test was found for this controller')
                            if client.get('/json/info').get('live'):
                                raise ValueError('Stop the active realtime stream before restoring the test')
                            mapping_validation.restore_json(client,json.loads(path_to_snapshot.read_text()))
                            save_recovery(ip,None)
                            log.append('Previous WLED state restored')
                        elif path=='/api/deploy':
                            deploy.deploy(client,body['map'],body['mode'],log.append)
                            save_recovery(ip,None)
                        elif path=='/api/restore':
                            deploy.restore(client,body['name'],log.append)
                            save_recovery(ip,None)
                        elif path=='/api/mapping-validation':
                            addressing=run_validation(client,body,trace)
                            log.append(f"{body.get('transport','ddp').upper()} · {addressing}. Test ended and WLED state restored.")
                    finally:operation_lock.release()
                    result={'success':True,'log':log}
        except Exception as e:result={'success':False,'log':log,'message':str(e)}
        if trace: result['trace']=trace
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
