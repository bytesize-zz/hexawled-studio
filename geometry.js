/* Pure geometry: point-up hexagons; edge 0 upper-left, clockwise. */
(function(root){
const D=[[-1,-1],[1,-1],[2,0],[1,1],[-1,1],[-2,0]], names=['upper-left','upper-right','right','lower-right','lower-left','left'];
const edgeNames=s=>s.flat?["top","upper-right","lower-right","bottom","lower-left","upper-left"]:names;
const mod=n=>((n%6)+6)%6;
const portEdge=(input,port)=>mod(input-port);
const edgePort=portEdge; // The front-view connector conversion is its own inverse.
const zoneEdge=(s,input,zone)=>mod(input+s.zoneOffset+s.direction*zone);
const zonePort=(s,input,zone)=>edgePort(input,zoneEdge(s,input,zone));
const portZone=(s,port)=>mod((-port-s.zoneOffset)*s.direction);

// Project the same front-view lattice used by layout() onto the wall preview.
function viewCenter(panel,flat,rear){
 const x=panel.x*Math.sqrt(3)*50,y=panel.y*150;
 const [cx,cy]=flat?[x*Math.sqrt(3)/2-y/2,x/2+y*Math.sqrt(3)/2]:[x,y];
 return [rear?-cx:cx,cy];
}
function viewEdge(x,y,edge,r,flat,rear){
 const angle=(-120+edge*60+(flat?30:0))*Math.PI/180;
 return [x+(rear?-1:1)*r*Math.cos(angle),y+r*Math.sin(angle)];
}
function layout(s){
 if(!Number.isInteger(s.input)||s.input<0||s.input>5||!Array.isArray(s.links)||s.links.length>19)throw Error('Invalid layout');
 const a=[{x:0,y:0,input:s.input,port:null}];
 for(const l of s.links){const p=a.at(-1); if(!Number.isInteger(l.port)||l.port<1||l.port>5||!Number.isInteger(l.edge)||l.edge<0||l.edge>5||l.edge!==portEdge(p.input,l.port))throw Error('Output edge does not match front-view counterclockwise numbering'); const d=D[l.edge], n={x:p.x+d[0],y:p.y+d[1],input:mod(l.edge+3),port:l.port}; if(a.some(v=>v.x===n.x&&v.y===n.y))throw Error('Panels overlap'); a.push(n);}
 return a;
}
function map(s){const a=layout(s), pts=[]; if(![1,-1].includes(s.direction)||!Number.isInteger(s.zoneOffset)||s.zoneOffset<0||s.zoneOffset>5)throw Error('Invalid zone calibration');
 // Each center is 3 lattice units apart, each edge zone 1 unit from center.
 // This separates facing zones rather than merging their physical addresses.
 a.forEach((p,i)=>{for(let z=0;z<6;z++){const d=D[zoneEdge(s,p.input,z)]; pts.push({x:3*p.x+d[0],y:3*p.y+d[1],id:i*6+z});}});
 if(s.flat)for(const p of pts){const {x,y}=p;p.x=(x-y)/2;p.y=(x+3*y)/2;}
 const minX=Math.min(...pts.map(p=>p.x)),minY=Math.min(...pts.map(p=>p.y));
 // y pitch approximates sqrt(3) times x pitch. Scale using a 2:3 ratio
 // only when requested; compact mode minimizes sparse matrix overhead.
 const sx=s.aspect?(s.flat?3:2):1,sy=s.aspect?(s.flat?2:3):1;
 const width=(Math.max(...pts.map(p=>p.x))-minX)*sx+1,height=(Math.max(...pts.map(p=>p.y))-minY)*sy+1;
 const m=Array(width*height).fill(-1);for(const p of pts){const j=(p.y-minY)*sy*width+(p.x-minX)*sx;if(m[j]!==-1)throw Error('Map collision');m[j]=p.id;}
 return {width,height,map:m};
}
function edgeAdjacencies(s,panels=layout(s),matrix=map(s)){
 const panelAt=new Map(panels.map((p,i)=>[[p.x,p.y].join(','),i]));
 const coords=[];
 matrix.map.forEach((id,index)=>{
  if(id>=0)coords[id]={x:index%matrix.width,y:Math.floor(index/matrix.width)};
 });
 function endpoint(index,edge){
  const connector=edgePort(panels[index].input,edge);
  const zone=portZone(s,connector), address=index*6+zone;
  return {panel:index+1,edge,connector,zone,address,...coords[address]};
 }
 const edges=[];
 panels.forEach((p,i)=>{
  D.forEach(([dx,dy],edge)=>{
   const j=panelAt.get([p.x+dx,p.y+dy].join(','));
   if(j===undefined||j<=i)return;
   const first=endpoint(i,edge),second=endpoint(j,mod(edge+3));
   const electrical=j===i+1&&first.connector===s.links[i].port&&second.connector===0;
   edges.push({first,second,electrical});
  });
 });
 return edges;
}
function profile(s){layout(s);return Object.fromEntries([1,2,3,4,5].map(p=>[p,mod(-p)]));}
function migrate(s){
 if(s.version===2){layout(s);return s;}
 if(s.version!==1)throw Error('Unsupported project version');
 const v={...s,version:2,links:[]};let changed=false;
 for(const l of s.links){const p=layout(v).at(-1),edge=portEdge(p.input,l.port);changed ||= edge!==l.edge;v.links.push({port:l.port,edge});layout(v);}
 if(changed)v.verified=false;return v;
}
const api={D,names,edgeNames,mod,portEdge,edgePort,zoneEdge,zonePort,portZone,viewCenter,viewEdge,layout,map,edgeAdjacencies,profile,migrate};if(typeof module!=='undefined')module.exports=api;else root.Hex=api;
})(typeof window!=='undefined'?window:globalThis);
