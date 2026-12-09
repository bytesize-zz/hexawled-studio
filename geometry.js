/* Pure geometry: point-up hexagons; edge 0 upper-left, clockwise. */
(function(root){
const D=[[-1,-1],[1,-1],[2,0],[1,1],[-1,1],[-2,0]], names=['upper-left','upper-right','right','lower-right','lower-left','left'];
const edgeNames=s=>s.flat?["top","upper-right","lower-right","bottom","lower-left","upper-left"]:names;
const mod=n=>((n%6)+6)%6;
const portEdge=(input,port)=>mod(input-port);
function layout(s){
 if(!Number.isInteger(s.input)||s.input<0||s.input>5||!Array.isArray(s.links)||s.links.length>19)throw Error('Invalid layout');
 const a=[{x:0,y:0,input:s.input,port:null}];
 for(const l of s.links){const p=a.at(-1); if(!Number.isInteger(l.port)||l.port<1||l.port>5||!Number.isInteger(l.edge)||l.edge<0||l.edge>5||l.edge!==portEdge(p.input,l.port))throw Error('Output edge does not match front-view counterclockwise numbering'); const d=D[l.edge], n={x:p.x+d[0],y:p.y+d[1],input:mod(l.edge+3),port:l.port}; if(a.some(v=>v.x===n.x&&v.y===n.y))throw Error('Panels overlap'); a.push(n);}
 return a;
}
function map(s){const a=layout(s), pts=[]; if(![1,-1].includes(s.direction)||!Number.isInteger(s.zoneOffset)||s.zoneOffset<0||s.zoneOffset>5)throw Error('Invalid zone calibration');
 // Each center is 3 lattice units apart, each edge zone 1 unit from center.
 // This separates facing zones rather than merging their physical addresses.
 a.forEach((p,i)=>{for(let z=0;z<6;z++){const d=D[mod(p.input+s.zoneOffset+s.direction*z)]; pts.push({x:3*p.x+d[0],y:3*p.y+d[1],id:i*6+z});}});
 if(s.flat)for(const p of pts){const {x,y}=p;p.x=(x-y)/2;p.y=(x+3*y)/2;}
 const minX=Math.min(...pts.map(p=>p.x)),minY=Math.min(...pts.map(p=>p.y));
 // y pitch approximates sqrt(3) times x pitch. Scale using a 2:3 ratio
 // only when requested; compact mode minimizes sparse matrix overhead.
 const sx=s.aspect?(s.flat?3:2):1,sy=s.aspect?(s.flat?2:3):1;
 const width=(Math.max(...pts.map(p=>p.x))-minX)*sx+1,height=(Math.max(...pts.map(p=>p.y))-minY)*sy+1;
 const m=Array(width*height).fill(-1);for(const p of pts){const j=(p.y-minY)*sy*width+(p.x-minX)*sx;if(m[j]!==-1)throw Error('Map collision');m[j]=p.id;}
 return {width,height,map:m};
}
function profile(s){layout(s);return Object.fromEntries([1,2,3,4,5].map(p=>[p,mod(-p)]));}
function migrate(s){
 if(s.version===2){layout(s);return s;}
 if(s.version!==1)throw Error('Unsupported project version');
 const v={...s,version:2,links:[]};let changed=false;
 for(const l of s.links){const p=layout(v).at(-1),edge=portEdge(p.input,l.port);changed ||= edge!==l.edge;v.links.push({port:l.port,edge});layout(v);}
 if(changed)v.verified=false;return v;
}
const api={D,names,edgeNames,mod,portEdge,layout,map,profile,migrate};if(typeof module!=='undefined')module.exports=api;else root.Hex=api;
})(typeof window!=='undefined'?window:globalThis);
