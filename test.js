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

const crypto = require('node:crypto');
const installation = require('./fixtures/installation-18.json');
const fixtureMatrix = H.map(installation);
const fixtureLinks = H.edgeAdjacencies(installation);
assert.equal(fixtureMatrix.width,24);
assert.equal(fixtureMatrix.height,41);
assert.equal(fixtureMatrix.map.filter(id=>id===-1).length,876);
assert.equal(fixtureLinks.length,21);
assert.equal(fixtureLinks.filter(link=>link.electrical).length,17);
const expectedShared = [
  [{panel:5,edge:1,connector:3,zone:0,address:24,x:8,y:19},
   {panel:7,edge:4,connector:1,zone:2,address:38,x:9,y:18}],
  [{panel:7,edge:2,connector:3,zone:0,address:36,x:11,y:18},
   {panel:9,edge:5,connector:1,zone:2,address:50,x:12,y:19}],
];
for(const [first,second] of expectedShared){
  assert.deepEqual(fixtureLinks.find(e=>e.first.panel===first.panel&&e.second.panel===second.panel),
    {first,second,electrical:false});
}
assert.equal(H.migrate(installation),installation);
const legacyCalibration = {...installation,direction:-1,verified:true};
assert.equal(H.migrate(legacyCalibration),legacyCalibration);
assert.equal(H.zonePort(legacyCalibration,legacyCalibration.input,1),4);

for(let input=0;input<6;input++)for(let zoneOffset=0;zoneOffset<6;zoneOffset++){
  for(const direction of [1,-1])for(let zone=0;zone<6;zone++){
    const calibration={zoneOffset,direction};
    const port=H.zonePort(calibration,input,zone);
    assert.equal(port,H.mod(-zoneOffset-direction*zone));
    assert.equal(H.portZone(calibration,port),zone);
  }
}

function assertGeometry(s){
  const panels=H.layout(s), matrix=H.map(s), edges=H.edgeAdjacencies(s);
  assert.equal(new Set(edges.map(({first,second})=>[first.panel,second.panel].join(','))).size,edges.length);
  assert.equal(edges.filter(e=>e.electrical).length,panels.length-1);
  assert.deepEqual(matrix.map.filter(i=>i>=0).sort((a,b)=>a-b),panels.flatMap((_,i)=>[0,1,2,3,4,5].map(z=>i*6+z)));
  assert.ok(matrix.map.includes(-1));
  for(const [index,panel] of panels.entries()){
    for(let zone=0;zone<6;zone++){
      const port=H.zonePort(s,panel.input,zone);
      assert.equal(H.portZone(s,port),zone);
      assert.equal(H.edgePort(panel.input,H.zoneEdge(s,panel.input,zone)),port);
      assert.equal(H.portEdge(panel.input,port),H.zoneEdge(s,panel.input,zone));
    }
    for(let port=0;port<6;port++)assert.equal(H.zonePort(s,panel.input,H.portZone(s,port)),port);
    if(index)assert.ok(edges.find(e=>e.electrical&&e.first.panel===index&&e.second.panel===index+1
      &&e.first.connector===s.links[index-1].port&&e.second.connector===0));
  }
  for(const {first,second} of edges){
    assert.equal(first.edge,H.mod(second.edge+3));
    let [dx,dy]=H.D[first.edge];
    if(s.flat)[dx,dy]=[(dx-dy)/2,(dx+3*dy)/2];
    if(s.aspect){dx*=s.flat?3:2;dy*=s.flat?2:3;}
    assert.equal(second.x-first.x,dx || 0);
    assert.equal(second.y-first.y,dy || 0);
    for(const end of [first,second]){
      assert.equal(matrix.map[end.y*matrix.width+end.x],end.address);
      assert.equal(end.address,6*(end.panel-1)+end.zone);
    }
    for(const rear of [false,true]){
      const [x,y]=H.viewCenter(panels[first.panel-1],s.flat,rear);
      const [u,v]=H.viewCenter(panels[second.panel-1],s.flat,rear);
      const radius=Math.sqrt(3)*50;
      const a=H.viewEdge(x,y,first.edge,radius,s.flat,rear);
      const b=H.viewEdge(u,v,second.edge,radius,s.flat,rear);
      assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])<1e-8);
      const front=H.viewEdge(...H.viewCenter(panels[first.panel-1],s.flat,false),first.edge,radius,s.flat,false);
      assert.ok(Math.hypot((rear?-a[0]:a[0])-front[0],a[1]-front[1])<1e-8);
    }
  }
}

for(const flat of [false,true])for(const aspect of [false,true])for(const direction of [1,-1]){
  for(let turn=0;turn<6;turn++){
    const rotated={...installation,flat,aspect,direction,input:H.mod(installation.input+turn),
      links:installation.links.map(l=>({...l,edge:H.mod(l.edge+turn)}))};
    assertGeometry(rotated);
    assert.equal(H.edgeAdjacencies(rotated).length,21);
  }
}

// Three mutually adjacent panels form a triangle. Current flows from 1 to 2 to 3.
const triangle={...installation,flat:false,input:3,links:[{port:3,edge:0},{port:1,edge:2}]};
const triangleEdges=H.edgeAdjacencies(triangle);
assert.equal(triangleEdges.length,3);
assert.equal(triangleEdges.filter(e=>e.electrical).length,2);
assert.ok(triangleEdges.some(e=>e.first.panel===1&&e.second.panel===3&&!e.electrical));
assertGeometry(triangle);
for(const flat of [false,true]){
  const cornerCenters=[{x:0,y:0,input:3},{x:0,y:4/3,input:0}];
  const a=H.viewCenter(cornerCenters[0],flat,false), b=H.viewCenter(cornerCenters[1],flat,false);
  // Center separation is two circumradii along the same vertex axis.
  assert.ok(Math.abs(Math.hypot(b[0]-a[0],b[1]-a[1])-200)<1e-8);
  assert.deepEqual(H.edgeAdjacencies({...triangle,flat},cornerCenters),[]);
}
const ring={...installation,flat:false,input:5,links:[{port:3,edge:2},
  ...[3,4,5,0].map(edge=>({port:2,edge}))]};
assert.ok(H.D.every(([dx,dy])=>H.layout(ring).some(p=>p.x===1+dx&&p.y===1+dy)));
assert.ok(H.layout(ring).every(p=>p.x!==1||p.y!==1));
assert.equal(H.edgeAdjacencies(ring).length,6);
assertGeometry(ring);
const full={...installation,links:[...installation.links]};
while(full.links.length<19){
  const panels=H.layout(full), last=panels.at(-1);
  const port=[1,2,3,4,5].find(p=>{
    const [dx,dy]=H.D[H.portEdge(last.input,p)];
    return !panels.some(panel=>panel.x===last.x+dx&&panel.y===last.y+dy);
  });
  assert.ok(port);
  full.links.push({port,edge:H.portEdge(last.input,port)});
}
for(const flat of [false,true])assertGeometry({...full,flat});
const savedMapHash=crypto.createHash('sha256').update(JSON.stringify(fixtureMatrix)).digest('hex');
assert.equal(savedMapHash,'c1d39dfe43dce4822187638b9503f7bc09c207552ea6744e3fab405115d1c5bb');
assert.deepEqual(H.map(H.migrate(legacyCalibration)),H.map(legacyCalibration));
console.log('Mapping Validation geometry regressions passed');

const Gradient = require('./gradient.js');
for(const flat of [false,true]){
  const project={...installation,flat,aspect:false};
  const panels=H.layout(project);
  const compact=H.map(project), corrected=H.map({...project,aspect:true});
  for(const pattern of ['horizontal','vertical','diagonal','radial']){
    const rows=Gradient.sample(project,panels,compact,pattern);
    const aspectRows=Gradient.sample({...project,aspect:true},panels,corrected,pattern);
    assert.equal(rows.length,108);
    assert.deepEqual(rows.map(z=>z.rgb),aspectRows.map(z=>z.rgb));
    assert.deepEqual(rows.map(z=>[z.physicalX,z.physicalY]),aspectRows.map(z=>[z.physicalX,z.physicalY]));
    assert.ok(rows.some(({column,row},i)=>column!==aspectRows[i].column||row!==aspectRows[i].row));
    for(const z of rows){
      assert.equal(compact.map[z.row*compact.width+z.column],z.address);
      assert.ok(z.rgb.every(c=>Number.isInteger(c)&&c>=0&&c<=25));
    }
  }
  for(const [pattern,coordinate] of [['horizontal','physicalX'],['vertical','physicalY']]){
    const rows=Gradient.sample(project,panels,compact,pattern);
    const sorted=rows.slice().sort((a,b)=>a[coordinate]-b[coordinate]);
    assert.deepEqual(sorted.at(0).rgb,[25,0,0]);
    assert.deepEqual(sorted.at(-1).rgb,[0,0,25]);
  }
  const diagonalRows=Gradient.sample(project,panels,compact,'diagonal')
    .sort((a,b)=>(a.physicalX+a.physicalY)-(b.physicalX+b.physicalY));
  assert.deepEqual(diagonalRows[0].rgb,[25,0,0]);
  assert.deepEqual(diagonalRows.at(-1).rgb,[0,0,25]);
  const radialRows=Gradient.sample(project,panels,compact,'radial');
  assert.ok(radialRows.some(zone=>zone.rgb.join(',')==='25,0,0'));
  assert.ok(radialRows.some(zone=>zone.rgb.join(',')==='0,0,25'));
  const swapped={...compact,map:compact.map.slice().reverse()};
  assert.deepEqual(Gradient.sample(project,panels,compact,'diagonal').map(z=>z.rgb),
    Gradient.sample(project,panels,swapped,'diagonal').map(z=>z.rgb));
}
const diagonal=Gradient.sample(installation,H.layout(installation),fixtureMatrix,'diagonal');
const oldDiagonal=diagonal.map(({column,row})=>{
  const t=(column+row)/(fixtureMatrix.width+fixtureMatrix.height-2);
  return [Math.max(0,1-2*t),1-Math.abs(2*t-1),Math.max(0,2*t-1)].map(c=>Math.round(25*c));
});
assert.ok(diagonal.filter((z,i)=>z.rgb.some((c,j)=>c!==oldDiagonal[i][j])).length>80);
console.log('Physical gradient sampling and aspect invariance passed');

const MatrixAnalysis = require('./matrix_analysis.js');
const alternatives = MatrixAnalysis.compare(installation);
const compact = alternatives.get('compact'), candidate = alternatives.get('pitch-50');
assert.deepEqual(compact.map, fixtureMatrix);
assert.equal(compact.occupied, 108);
assert.equal(compact.empty, 876);
assert.equal(compact.occupancy, 108 / 984 * 100);
assert.deepEqual([candidate.width, candidate.height, candidate.occupied, candidate.empty], [24,24,108,468]);
assert.equal(candidate.occupancy, 18.75);
assert.equal(candidate.distances.length, 129);
assert.ok(candidate.distortion < compact.distortion);
assert.ok(candidate.distances.every(pair=>pair.physical>0 && pair.cells>=1));
assert.equal(alternatives.get('pitch-60').map, null);
assert.equal(alternatives.get('pitch-60').missing.length, alternatives.get('pitch-60').collisions);
for(const flat of [false,true]){
  const twenty={...base,flat,input:3,links:Array.from({length:19},()=>({port:3,edge:0}))};
  for(const project of [twenty,{...installation,flat}]){
    const panels=H.layout(project);
    for(const result of MatrixAnalysis.compare(project).values()){
      assert.equal(result.occupied + result.empty, result.virtual);
      if(result.map){
        const ids=result.map.map.filter(x=>x>=0);
        assert.equal(new Set(ids).size, panels.length*6);
        assert.equal(result.collisions,0);
        assert.equal(result.missing.length,0);
        assert.equal(result.duplicates,0);
      }
    }
    const facing=MatrixAnalysis.compare(project,panels).get('facing-neighbors');
    assert.equal(facing.facingNeighbors,facing.sharedCount);
    assert.equal(facing.unique,panels.length*6);
    const selectedMap=H.map(project);
    const split=Gradient.sample(project,panels,selectedMap,'vertical-split');
    assert.ok(split.some(zone=>zone.rgb[0]===25) && split.some(zone=>zone.rgb[2]===25));
    assert.ok(split.every(zone=>zone.rgb[1]===0 && zone.rgb[0]+zone.rgb[2]===25));
  }
}
const neighborCandidate=alternatives.get('facing-neighbors');
assert.deepEqual([neighborCandidate.width,neighborCandidate.height,neighborCandidate.unique],
  [fixtureMatrix.width,fixtureMatrix.height,108]);
assert.equal(neighborCandidate.facingNeighbors,21);
assert.equal(compact.facingNeighbors,0);
assert.equal(candidate.facingNeighbors,9);
assert.equal(neighborCandidate.collisions,0);
assert.equal(neighborCandidate.distances.filter(pair=>pair.facing&&pair.manhattan===1).length,21);
assert.deepEqual(neighborCandidate.map.map.filter(address=>address>=0).sort((a,b)=>a-b),
  Array.from({length:108},(_,address)=>address));

for(const flat of [false,true]){
  for(const direction of [1,-1]){
    for (let turn=0;turn<6;turn++){
      const project={...installation,flat,direction,input:H.mod(installation.input+turn),
        links:installation.links.map(link=>({...link,edge:H.mod(link.edge+turn)}))};
      const panels=H.layout(project), matrix=H.map(project), edges=H.edgeAdjacencies(project,panels,matrix);
      for(const pattern of ['horizontal','vertical','diagonal','radial','horizontal-split','vertical-split','diagonal-split']){
        const samples=Object.fromEntries(Gradient.models.map(model=>[model,Gradient.sample(project,panels,matrix,pattern,model)]));
        const shared=samples['shared-edge'];
        const comparisons=Gradient.facingColors(edges,samples);
        assert.equal(comparisons.length,21);
        assert.equal(comparisons.filter(pair=>!pair.electrical).length,4);
        for(const record of comparisons){
          const a=shared[record.first.address], b=shared[record.second.address];
          assert.notEqual(a.address,b.address);
          assert.notDeepEqual([a.column,a.row],[b.column,b.row]);
          assert.deepEqual([a.physicalX,a.physicalY],[b.physicalX,b.physicalY]);
          assert.deepEqual(record.byModel['shared-edge'].delta,[0,0,0]);
        }
        assert.equal(shared.length,new Set(shared.map(zone=>zone.address)).size);
        for(let i=0;i<samples.center.length;i+=6){
          const panelColors=samples.center.slice(i,i+6).map(zone=>zone.rgb.join(','));
          assert.equal(new Set(panelColors).size,1);
        }
        if(pattern.endsWith('split')){
          assert.ok(shared.some(zone=>zone.rgb[0]===25)&&shared.some(zone=>zone.rgb[2]===25));
          assert.ok(shared.every(zone=>zone.rgb[1]===0&&zone.rgb[0]+zone.rgb[2]===25));
        }
      }
      const experiment=MatrixAnalysis.compare(project,panels).get('facing-neighbors');
      assert.equal(experiment.facingNeighbors,experiment.sharedCount);
      assert.equal(experiment.unique,108);
      assert.equal(experiment.missing.length,0);
    }
  }
}
console.log('Spatial continuity across all 21 contacts, rotations and orientations passed');
console.log('Matrix comparison, full layout coverage and spatial split regressions passed');

const Navigation = require('./navigation.js');
assert.deepEqual(Navigation.route('',false),{area:'setup',detail:'connect'});
assert.deepEqual(Navigation.route('#setup/finish',false),{area:'setup',detail:'connect'});
assert.deepEqual(Navigation.route('#setup/finish',true),{area:'setup',detail:'finish'});
assert.deepEqual(Navigation.route('#setup/identify',false),{area:'setup',detail:'apply'});
assert.deepEqual(Navigation.route('#setup/confirm',false),{area:'setup',detail:'apply'});
assert.deepEqual(Navigation.route('#validation',true),{area:'validation',detail:''});
assert.deepEqual(Navigation.route('#advanced/matrix',false),{area:'advanced',detail:'matrix'});
assert.deepEqual(Navigation.route('#advanced',false),{area:'advanced',detail:'patterns'});
assert.notEqual(Navigation.projectKey(installation),Navigation.projectKey({...installation,ip:'192.0.2.1'}));
assert.notEqual(Navigation.projectKey(installation),Navigation.projectKey({...installation,aspect:true}));
assert.equal(Navigation.projectKey(installation),Navigation.projectKey({...installation,verified:false}));
console.log('Navigation routes and shared project keys passed');
