const H=require('./geometry.js'), assert=require('node:assert/strict');let total=0;
function check(s){for(const flat of [false,true]){s={...s,flat};const a=H.layout(s),m=H.map(s);assert.equal(m.map.length,m.width*m.height);assert.deepEqual(m.map.filter(i=>i>=0).sort((a,b)=>a-b),Array.from({length:a.length*6},(_,i)=>i));H.profile(s);total++;}}
for(let input=0;input<6;input++)for(let zoneOffset=0;zoneOffset<6;zoneOffset++)for(const direction of [1,-1])for(const aspect of [false,true]){let s={input,zoneOffset,direction,aspect,links:[]};check(s);for(let i=1;i<20;i++){const a=H.layout(s),p=a.at(-1),edge=H.mod(p.input+3);s.links.push({port:3,edge});check(s);}}
let s={input:4,zoneOffset:2,direction:1,links:[]};for(let k=0;k<2000;k++){let a=H.layout(s),p=a.at(-1),opts=[];for(let port=1;port<=5;port++){let edge=H.portEdge(p.input,port);if(!a.some(v=>v.x===p.x+H.D[edge][0]&&v.y===p.y+H.D[edge][1]))opts.push({port,edge});}if(!opts.length||a.length===20)s.links=[];else s.links.push(opts[k%opts.length]);check(s);}
// All ports and all starting rotations, in both grid orientations.
for(let input=0;input<6;input++)for(let port=1;port<=5;port++){const edge=H.portEdge(input,port),v={input,zoneOffset:0,direction:1,links:[{port,edge}]};const a=H.layout(v);assert.equal(edge,H.mod(input-port));assert.equal(a[1].input,H.mod(edge+3));assert.deepEqual([a[1].x,a[1].y],H.D[edge]);check(v);}
assert.deepEqual([0,1,2,3,4,5].map(p=>H.portEdge(5,p)),[5,4,3,2,1,0]);
const old={version:1,input:5,zoneOffset:0,direction:1,verified:true,links:[{port:1,edge:0}]};const migrated=H.migrate(old);assert.equal(migrated.links[0].edge,4);assert.equal(migrated.verified,false);assert.equal(old.links[0].edge,0);assert.throws(()=>H.layout(old));
assert.throws(()=>H.layout({input:4,links:[{port:1,edge:4}]}));const base={input:0,zoneOffset:0,direction:1,links:[]};assert.equal(H.edgeNames({...base,flat:true})[0],'top');assert.equal(H.edgeNames({...base,flat:true})[3],'bottom');let m=H.map({...base,flat:true});assert.equal(m.map.indexOf(0)%m.width,m.map.indexOf(3)%m.width);assert.ok(m.map.indexOf(0)<m.map.indexOf(3));console.log(`${total} layout/map invariant checks passed`);

// Hardware observation: front-view ports 3, 2, 1, 0, 5, 4.
for(let input=0;input<6;input++){assert.deepEqual(Array.from({length:6},(_,z)=>H.mod(input-H.mod(input+3+z))),[3,2,1,0,5,4]);}
