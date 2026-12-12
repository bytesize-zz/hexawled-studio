'use strict';
const $=id=>document.getElementById(id), H=Hex;
const fresh=()=>({version:2,model:'H6061',ip:'',input:4,links:[],zoneOffset:3,direction:1,verified:false,aspect:false,flat:false});
let s=fresh(), migrationNotice='';
function validate(v){if(v.version!==2||v.model!=='H6061'||(v.ip!==''&&!validIP(v.ip))||typeof v.verified!=='boolean')throw Error('Invalid project');H.profile(v);H.map(v);}
function upgrade(old){const v=H.migrate(old);validate(v);if(old.version===1&&JSON.stringify(old.links)!==JSON.stringify(v.links)){if(!confirm('Old layout uses different port directions. Rebuild from the saved physical output sequence? Exported map must be regenerated.'))throw Error('Migration cancelled; original saved layout retained.');migrationNotice='Legacy layout rebuilt from physical port sequence. Verify placement and zones before exporting.';}return v;}
try{const old=JSON.parse(localStorage.getItem('hexa-v3')||localStorage.getItem('hexa-v1'));if(old)s=upgrade(old);}catch(e){migrationNotice='Could not restore old layout: '+e.message+' Original v0.2 storage remains untouched.';}
function validIP(ip){return typeof ip==='string'&&/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)&&ip.split('.').every(x=>+x<=255);}
const zoneConnector=(panel,zone)=>H.zonePort(s,panel.input,zone);
function opt(el,items){el.replaceChildren(...items.map(([v,t])=>new Option(t,v)));}
opt($('inputEdge'),H.names.map((n,i)=>[i,n]));opt($('zoneOffset'),H.names.map((_,i)=>[i,`${i} edge step${i===1?'':'s'} clockwise`]));opt($('port'),[1,2,3,4,5].map(x=>[x,`Output ${x}`]));
function saveLocal(){try{localStorage.setItem('hexa-v3',JSON.stringify(s));}catch(e){}}
function download(name,obj){const u=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)+'\n'],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
const ns='http://www.w3.org/2000/svg';function svg(tag,attrs={},text){const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;return e;}
const back=()=>$('viewMode').value==='back';
const center=p=>H.viewCenter(p,s.flat,back());
const edgePoint=(x,y,e,r)=>H.viewEdge(x,y,e,r,s.flat,back());
const poly=(x,y,r=96)=>Array.from({length:6},(_,i)=>`${x+r*Math.cos((i*60-90+(s.flat?30:0))*Math.PI/180)},${y+r*Math.sin((i*60-90+(s.flat?30:0))*Math.PI/180)}`).join(' ');
function add(edge,port=+$('port').value){if(deploying||activeHold)return;try{const candidate={...s,links:[...s.links,{port,edge}]};H.profile(candidate);s=candidate;updateLayout();}catch(e){$('instruction').textContent=e.message;}}
const session = HexaNavigation.create();
let view = HexaNavigation.route(location.hash, false);
let activeHold = false;
let deploying = false;
let projectKey = null;
let drawTools = () => {};
let refreshHold = () => {};
let renderViews = () => {};

function wallAction(node,action){
 node.onclick=action;
 node.onkeydown=event=>{
   if(event.key==='Enter'||event.key===' '){event.preventDefault();action();}
 };
}

function render() {
 const a=H.layout(s), m=H.map(s), last=a.at(-1), n=a.length, port=+$('port').value;
 const key=HexaNavigation.projectKey(s);
 if (projectKey !== key) {
   projectKey=key;
   session.observations.clear();
   session.configured=null;
   session.finished=null;
   $('guidedConfig').textContent='Configuration readback pending.';
   $('configurationStatus').textContent='Apply this project before confirming the installation.';
   $('teststatus').textContent='';
   $('applyStatus').textContent='';
   $('applyHelp').hidden=true;
   $('identifyHelp').hidden=true;
 }
 $('ip').value=s.ip;
 opt($('inputEdge'),H.edgeNames(s).map((name,i)=>[i,name]));
 $('inputEdge').value=s.input;
 $('gridOrientation').value=s.flat?'flat':'point';
 $('zoneOffset').value=s.zoneOffset;
 $('direction').value=s.direction;
 $('verified').checked=s.verified;
 $('aspect').checked=s.aspect;
 session.panel=Math.min(session.panel,n-1);
 const selectedPanel=session.panel;
 for (const select of document.querySelectorAll('[data-panel]')) {
   opt(select,a.map((_,i)=>[i,`Panel ${i+1}`]));
   select.value=selectedPanel;
 }
 $('deploySummary').textContent=`Project layout has ${n} panel${n===1?'':'s'} and ${n*6} zones.`;
 $('count').textContent=n;
 $('zones').textContent=n*6;
 $('chain').textContent=s.links.length ? 'Chain outputs · '+s.links.map(l=>l.port).join(' → ') : 'First panel';
 $('profile').textContent=`Expected edges on panel ${selectedPanel+1} · zone 0 at connector ${zoneConnector(a[selectedPanel],0)}, zone 1 at connector ${zoneConnector(a[selectedPanel],1)}.`;
 $('migration').textContent=migrationNotice;
 $('migration').hidden=!migrationNotice;
 $('undo').disabled=n===1;
 $('openWled').disabled=!validIP(s.ip);
 const editing=view.area==='setup' && view.detail==='layout';
 const ghosts=H.D.map(([dx,dy],edge)=>({x:last.x+dx,y:last.y+dy,edge})).filter(g=>editing&&n<20&&g.edge===H.portEdge(last.input,port)&&!a.some(v=>v.x===g.x&&v.y===g.y));
 $('addKnown').disabled=ghosts.length!==1;
 $('instruction').textContent=n===20?'Maximum project size reached.':ghosts.length?`Connect panel ${n} output ${port} to panel ${n+1} input 0.`:'Selected output is blocked by a panel.';
 const wall=$('wall');
 wall.replaceChildren();
 const points=[...a,...ghosts].map(center), xs=points.map(point=>point[0]), ys=points.map(point=>point[1]);
 wall.setAttribute('viewBox',`${Math.min(...xs)-115} ${Math.min(...ys)-115} ${Math.max(...xs)-Math.min(...xs)+230} ${Math.max(...ys)-Math.min(...ys)+230}`);
 const addressed=$('viewMode').value==='zones';
 const calibrating=view.detail==='identify'||view.area==='advanced';
 for(const [index,panel] of a.entries()){
   const [x,y]=center(panel);
   const lastPanel=index===n-1;
   if(index){
     const [px,py]=center(a[index-1]);
     wall.append(svg('line',{x1:px,y1:py,x2:x,y2:y,stroke:'#9d8eff','stroke-width':5}));
   }
   const group=svg('g');
   group.append(svg('polygon',{points:poly(x,y),fill:lastPanel?'#514887':'#303b56',
     stroke:lastPanel?'#c5b9ff':'#70809e','stroke-width':3}));
   if(index===selectedPanel&&(calibrating||view.area==='validation')){
     group.append(svg('polygon',{points:poly(x,y,104),fill:'none',stroke:'#4ade80',
       'stroke-width':5,'stroke-dasharray':'10 8'}));
   }
   group.append(svg('text',{x,y:y+5,'text-anchor':'middle',fill:'white','font-size':26,'font-weight':700},index+1));
   for(let connector=0;connector<6;connector++){
     const edge=addressed?H.zoneEdge(s,panel.input,connector):H.portEdge(panel.input,connector);
     const [cx,cy]=edgePoint(x,y,edge,67);
     const zone=addressed?connector:H.portZone(s,connector);
     const highlight=calibrating&&index===selectedPanel&&zone<2;
     const active=editing&&!addressed&&lastPanel&&connector>0;
     const marker=svg('g',active?{class:'portMarker',role:'button',tabindex:0,'aria-label':`Select output ${connector}`}:{});
     const fill=addressed?'#435374':connector===0?'#d99a37':lastPanel&&connector===port?'#16835e':'#525d74';
     marker.append(svg('circle',{cx,cy,r:highlight?20:17,fill,stroke:highlight?'#4ade80':'#c8cfe1','stroke-width':highlight?4:1}));
     marker.append(svg('text',{x:cx,y:cy+6,'text-anchor':'middle','font-size':18,'font-weight':700,
       fill:'white','pointer-events':'none'},addressed?index*6+connector:connector));
     if(highlight){
       marker.append(svg('text',{x:cx,y:cy-22,'text-anchor':'middle','font-size':10,'font-weight':700,fill:'#8ff5b0'},'z'+zone));
     }
     if(active)wallAction(marker,()=>{
       if(!deploying&&!activeHold){$('port').value=connector;render();}
     });
     group.append(marker);
   }
   wall.append(group);
 }
 for(const ghost of ghosts){
   const [x,y]=center(ghost);
   const group=svg('g',{class:'ghost',tabindex:0,role:'button','aria-label':`Add panel at ${H.edgeNames(s)[ghost.edge]}`});
   group.append(svg('polygon',{points:poly(x,y),fill:'#252d40',stroke:'#69788e','stroke-width':2,'stroke-dasharray':'7 6'}));
   group.append(svg('text',{x,y:y+4,'text-anchor':'middle',fill:'#d2d7e5','font-size':16},'＋ '+(n+1)));
   group.append(svg('text',{x,y:y+24,'text-anchor':'middle',fill:'#a5b2c7','font-size':12},`IN 0 ← OUT ${port}`));
   wallAction(group,()=>add(ghost.edge));
   wall.append(group);
 }
 $('exportstatus').textContent=s.verified?'Zone calibration confirmed.':'Confirm the two zone positions before applying.';
 $('exportstatus').className=s.verified?'ok':'note';
 $('settings').textContent=`One forward WS281x bus, physical length ${n*6}. Preserve your verified GPIO and color order.\nSet up a top-left, horizontal, non-serpentine ${m.width} × ${m.height} matrix. Upload the matching project ledmap.json and load map 0.\nUse one full segment with grouping 1 and spacing 0. Verify at low brightness.`;
 drawTools(a,m);
 syncControls();
}

const deployControls=['setupInstallMode','installMode','applyMode','listBackups','restoreBackup','recoverDiagnostic',
 'connect','identify','zone0','zone1','reset','load','file','undo','rotate','addKnown','port','inputEdge',
 'gridOrientation','zoneOffset','direction','aspect','verified','ip','testPanel','guidedPanel','viewMode',
 'guidedRun','checkConfiguration','inspectController','mapChoice','applyCandidate'];
const busyOnly=['connect','listBackups','inspectController'];
function syncControls(){
 const locked=deploying||activeHold;
 for(const id of deployControls) $(id).disabled=deploying || (locked&&!busyOnly.includes(id));
 $('undo').disabled ||= s.links.length===0;
 $('addKnown').disabled ||= !$('wall').querySelector('.ghost');
 $('applyCandidate').disabled ||= $('mapChoice').value==='project';
 $('wall').style.pointerEvents=locked?'none':'';
 $('validationControls').disabled=deploying;
 $('confirmInstallation').disabled=session.configured!==projectKey;
}
async function withControllerControls(task){
 if(deploying)return;
 deploying=true;
 syncControls();
 try{return await task();}
 finally{deploying=false;syncControls();renderViews();}
}
function setHold(value){
 activeHold=value;
 $('heldNotice').hidden=!value;
 $('heldNotice').replaceChildren();
 if(value){
   const link=document.createElement('a');
   link.href='#advanced/patterns';
   link.textContent='Return to the running DDP pattern to stop it.';
   $('heldNotice').append(link);
 }
 syncControls();renderViews();
}

function updateLayout(){
 saveLocal();
 render();
}
for (const select of document.querySelectorAll('[data-panel]')){
 select.onchange=()=>{session.panel=+select.value;render();};
}
$('port').onchange=render;
$('viewMode').onchange=render;
$('addKnown').onclick=()=>{const a=H.layout(s);add(H.portEdge(a.at(-1).input,+$('port').value));};
$('undo').onclick=()=>{s.links.pop();updateLayout();};
$('gridOrientation').onchange=()=>{s.flat=$('gridOrientation').value==='flat';updateLayout();};
$('rotate').onclick=()=>{
 if(s.flat){s.input=H.mod(s.input+1);s.links=s.links.map(l=>({...l,edge:H.mod(l.edge+1)}));}
 s.flat=!s.flat;updateLayout();
};
$('inputEdge').onchange=()=>{
 const d=+$('inputEdge').value-s.input;
 s.input=H.mod(s.input+d);s.links=s.links.map(l=>({...l,edge:H.mod(l.edge+d)}));updateLayout();
};
for(const key of ['zoneOffset','direction']) $(key).onchange=()=>{s[key]=+$(key).value;s.verified=false;updateLayout();};
$('verified').onchange=()=>{s.verified=$('verified').checked;updateLayout();};
$('aspect').onchange=()=>{s.aspect=$('aspect').checked;updateLayout();};
$('ip').onchange=()=>{
 s.ip=$('ip').value.trim();
 const invalid=s.ip&&!validIP(s.ip);
 if(invalid)s.ip='';
 $('connection').textContent=invalid?'Enter a valid IPv4 address.':'Check the selected controller.';
 updateLayout();refreshHold();
};
$('save').onclick=()=>download('hexawled-layout.json',s);
$('load').onclick=()=>$('file').click();
$('file').onchange=async()=>{
 try{
   const v=JSON.parse(await $('file').files[0].text());
   if(deploying||activeHold)return;
   migrationNotice='';
   s=upgrade(v);session.panel=0;
   $('connection').textContent='Check the project’s controller.';
   updateLayout();refreshHold();
 }catch(e){alert('Cannot open: '+e.message);}
 finally{$('file').value='';}
};
$('reset').onclick=()=>{
 if(confirm('Clear the current layout?')){
   s={...fresh(),ip:s.ip};session.panel=0;migrationNotice='';updateLayout();location.hash='#setup/layout';
 }
};
function openWled(path=''){if(validIP(s.ip))window.open('http://'+s.ip+path,'_blank','noopener');}
$('openWled').onclick=$('finishWled').onclick=()=>openWled();
$('editor').onclick=()=>openWled('/edit');
$('downloadSetup').onclick=()=>{
 const m=H.map(s);
 download('hexawled-wled-settings.json',{format:'HexaWLED setup instructions',verified:s.verified,controller:s.ip,
   ledType:'WS281x',gpio:16,physicalLength:H.layout(s).length*6,matrix:{width:m.width,height:m.height,serpentine:false},
   segment:{start:0,stop:m.width,startY:0,stopY:m.height,grp:1,spc:0},instructions:$('settings').textContent});
};

async function api(path,body,allowFailure=false){
 if(!validIP(s.ip))throw Error('Enter your WLED controller IPv4 address first.');
 const url='/api/'+path+'?ip='+encodeURIComponent(s.ip);
 const r=await fetch(url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!r.ok)throw Error(await r.text());
 const data=await r.json();
 if(!allowFailure&&(data.success===false||data.error))throw Error(data.message||'WLED rejected request.');
 return data;
}
$('connect').onclick=()=>withControllerControls(async()=>{
 const status=$('connection');
 status.textContent='Checking controller…';
 try{
   const j=await api('info');
   status.textContent=`Connected · ${j.name||'WLED'} · ${j.ver}`;
   if(j.ver!=='16.0.1'||j.arch!=='esp32')status.textContent+=' · Automatic setup requires WLED 16.0.1 on ESP32.';
 }catch(e){status.textContent=e.message;}
});
async function managed(path,body){
 return withControllerControls(async()=>{
   $('deployLog').textContent='Running '+path+'…';
   try{
     const result=await api(path,body,true);
     $('deployLog').textContent=[...(result.log||[]),result.success?'Completed.':result.message].join('\n');
     if(result.backups)opt($('backupSelect'),result.backups.map(name=>[name,name]));
     return result;
   }catch(e){
     $('deployLog').textContent=e.message;
     return {success:false,message:e.message};
   }
 });
}
async function deployMode(mode, candidate){
 if(deploying||activeHold)return;
 const m=candidate||H.map(s),n=H.layout(s).length, status=$('applyStatus');
 if(!validIP(s.ip)){status.textContent='Enter your WLED controller address.';return;}
 if(mode==='operation'&&!s.verified){
   if(candidate){$('mapstatus').textContent='Confirm the zone calibration in Setup before applying a map.';return;}
   status.textContent='Confirm the zone positions in Identify first.';
   return;
 }
 const description=candidate?'experimental 2D map':mode==='operation'?'2D configuration':'raw 1D configuration';
 if(!confirm(`Apply the ${description} for ${n} panels to ${s.ip}? Studio saves a backup and WLED reboots.`))return;
 status.textContent='Applying configuration. Keep power connected while WLED reboots.';
 const result=await managed('deploy',{mode,map:m});
 if(!result)return;
 if(result.success){
   session.configured=mode==='operation'&&!candidate?projectKey:null;
   session.finished=null;
   status.textContent='Controller configuration verified by readback.';
   $('applyHelp').hidden=true;
   if(mode==='operation'&&!candidate)location.hash='#setup/confirm';
   if(mode==='installation')$('teststatus').textContent='Controller ready for identification.';
 }else{
   session.configured=null;
   status.textContent=result.message;
   $('applyHelp').hidden=false;
   $('teststatus').textContent=result.message;
 }
 if(candidate)$('mapstatus').textContent=status.textContent;
 if(view.detail==='controller')$('controllerDetails').textContent=status.textContent;
 syncControls();
}
$('installMode').onclick=$('setupInstallMode').onclick=()=>deployMode('installation');
$('applyMode').onclick=()=>deployMode('operation');
$('listBackups').onclick=()=>managed('backups');
$('restoreBackup').onclick=async()=>{
 const name=$('backupSelect').value;
 if(name&&confirm('Restore the selected backup? WLED reboots with output off.')){
   await managed('restore',{name});
   session.configured=session.finished=null;
   syncControls();
 }
};
$('recoverDiagnostic').onclick=()=>managed('diagnostic-recovery',{});
$('confirmInstallation').onclick=()=>{
 if(session.configured===projectKey){session.finished=projectKey;location.hash='#setup/finish';}
};

function navigate(){
 view=HexaNavigation.route(location.hash,session.finished!==null&&session.finished===projectKey);
 const showArea=(node)=>node.dataset.area===view.area;
 for(const node of document.querySelectorAll('[data-area]'))node.hidden=!showArea(node);
 for(const link of document.querySelectorAll('[data-area-link]')){
   if(link.dataset.areaLink===view.area)link.setAttribute('aria-current','page');
   else link.removeAttribute('aria-current');
 }
 for(const node of document.querySelectorAll('[data-step]'))node.hidden=node.dataset.step!==view.detail;
 for(const link of document.querySelectorAll('.steps a[href^="#setup"]')){
   const detail=link.hash.split('/')[1]||'connect';
   if(view.area==='setup'&&detail===view.detail)link.setAttribute('aria-current','step');
   else link.removeAttribute('aria-current');
   if(detail==='finish'){
     const finished=session.finished!==null&&session.finished===projectKey;
     link.setAttribute('aria-disabled',String(!finished));
     link.tabIndex=finished?0:-1;
   }
 }
 for(const node of document.querySelectorAll('[data-tool]'))node.hidden=node.dataset.tool!==view.detail;
 for(const link of document.querySelectorAll('[data-tool-link]')){
   if(view.area==='advanced'&&link.dataset.toolLink===view.detail)link.setAttribute('aria-current','page');
   else link.removeAttribute('aria-current');
 }
 $('studio').classList.toggle('wide',(view.area==='advanced'&&view.detail!=='patterns')||view.detail==='finish');
 const addressOption=$('viewMode').querySelector('[value="zones"]');
 addressOption.hidden=view.area!=='advanced';
 if(addressOption.hidden&&$('viewMode').value==='zones')$('viewMode').value='front';
 $('configurationStatus').textContent=session.configured===projectKey
   ?'Automatic check passed. WLED reported the expected configuration.'
   :'Apply this project before confirming the installation.';
 render();
 renderViews();
}
window.addEventListener('hashchange',navigate);
navigate();
