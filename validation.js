'use strict';

(() => {
  const patternNames = {
    address:'Single physical address', panel:'Identify panel', zone:'Single connector edge',
    alternating:'Alternating red and dark zones', six:'Six colors on one panel',
    rotation:'Clockwise / counterclockwise sequence', edge:'Shared edge',
    'vertical-split':'Vertical red / blue split', 'horizontal-split':'Horizontal red / blue split',
    'diagonal-split':'Diagonal red / blue split',
    column:'Moving matrix column', row:'Moving matrix row', horizontal:'Horizontal gradient',
    vertical:'Vertical gradient', diagonal:'Diagonal gradient', radial:'Radial gradient',
    blackout:'Temporary blackout'
  };
  const gradients = ['horizontal','vertical','diagonal','radial'];
  const spatial = [...gradients, 'vertical-split', 'horizontal-split', 'diagonal-split'];
  const modelNames = {center:'Panel centers',zone:'Independent RGBIC zones','shared-edge':'Shared-edge midpoints'};
  const ports = [0,1,2,3,4,5];
  const mapNames = {
    project:'Saved project mapping', compact:'Compact lattice', corrected:'2:3 aspect correction',
    'facing-neighbors':'Orthogonally adjacent facing zones',
    'pitch-60':'Isotropic · pitch 60', 'pitch-55':'Isotropic · pitch 55', 'pitch-50':'Isotropic · pitch 50',
    'pitch-45':'Isotropic · pitch 45', 'pitch-40':'Isotropic · pitch 40'
  };
  const sharedOutcomes = new Map();
  const outcomeButtons = [['validationPass','Passed'],['validationFail','Failed'],['validationSkip','Skipped']];
  let panels, projectMap, analyses, edges, currentMap, lastProject, log, reference;
  let guidedIndex = 0, heldPoll = 0;

  opt($('testPattern'),Object.entries(patternNames));
  $('testPattern').value='alternating';
  opt($('validationPort'),ports.map(port=>[port,`Connector ${port}`]));

  function filterEdges(){
    const filter=$('edgeFilter').value;
    const visible=edges.flatMap((pair,index)=>{
      if(filter!=='all' && pair.electrical!==(filter==='electrical'))return [];
      return [[index,`${pair.first.panel} · ${pair.first.connector} ↔ ${pair.second.panel} · ${pair.second.connector} · ${pair.electrical?'electrical':'physical only'}`]];
    });
    const old=$('validationEdge').value;
    opt($('validationEdge'),visible);
    if(visible.some(([index])=>String(index)===old))$('validationEdge').value=old;
  }

  function selectedZone(connector){
    return {panel:session.panel+1, connector, zone:H.portZone(s,connector),
      address:session.panel*6+H.portZone(s,connector), edge:H.portEdge(panels[session.panel].input,connector)};
  }
  function rotationOrder(){
    const start=+$('validationPort').value;
    const increment=+$('validationDirection').value*(back()?1:-1);
    return ports.map(i=>H.mod(start+i*increment));
  }
  function describe(zone){
    return `Panel ${zone.panel}, connector ${zone.connector} · zone ${zone.zone} · LED ${zone.address}`;
  }
  function edgeLine(overlay,endpoint,radius){
    const [x,y]=center(panels[endpoint.panel-1]);
    const [cx,cy]=edgePoint(x,y,endpoint.edge,radius);
    const [a,b]=edgePoint(0,0,H.mod(endpoint.edge+1),44);
    const [c,d]=edgePoint(0,0,H.mod(endpoint.edge-1),44);
    const dx=(a-c)/Math.sqrt(3),dy=(b-d)/Math.sqrt(3);
    overlay.append(svg('line',{x1:cx-dx,y1:cy-dy,x2:cx+dx,y2:cy+dy,
      stroke:'#ffdc95','stroke-width':8,'stroke-linecap':'round'}));
  }
  function facingComparison(pattern,matrix){
    const samples=Object.fromEntries(HexaGradient.models.map(model=>[model,
      HexaGradient.sample(s,panels,matrix,pattern,model)]));
    return {samples,pairs:HexaGradient.facingColors(edges,samples)};
  }

  function spatialPreview(pattern){
    const preview=$('gradientPreview');
    const model=$('samplingModel').value;
    const {samples,pairs}=facingComparison(pattern,currentMap);
    const framePreview=samples[model];
    preview.setAttribute('viewBox',$('wall').getAttribute('viewBox'));
    preview.setAttribute('aria-label',`Expected ${patternNames[pattern]} · ${modelNames[model]} · ${back()?'rear':'front'} view`);
    preview.replaceChildren(...panels.map(panel=>{
      const [x,y]=center(panel);
      return svg('polygon',{points:poly(x,y),fill:'#303b56',stroke:'#70809e','stroke-width':3});
    }));
    const rows=framePreview.map(({address,edge,physicalX,physicalY,column,row,rgb})=>{
      const [x,y]=edgePoint(...center(panels[Math.floor(address/6)]),edge,Math.sqrt(3)*100/3);
      const screen=rgb.map(value=>Math.round(255*value/HexaGradient.channelLimit));
      const marker=svg('circle',{cx:x,cy:y,r:19,fill:`rgb(${screen.join(',')})`});
      marker.append(svg('title',{},`LED ${address} · cell (${column}, ${row}) · RGB ${rgb.join(', ')}`));
      preview.append(marker);
      const tr=document.createElement('tr');
      for(const value of [address,`${physicalX.toFixed(1)}, ${physicalY.toFixed(1)}`,
        `${column}, ${row}`,rgb.join(', ')])tr.insertCell().textContent=value;
      return tr;
    });
    $('gradientZoneTable').replaceChildren(...rows);
    const table=$('facingColorTable');
    table.replaceChildren();
    const lastWire=log?.response?.success&&log.spatial?.pattern===pattern&&log.request.gradient.model===model
      &&JSON.stringify(log.request.map)===JSON.stringify(currentMap)?log.spatial.pairs:[];
    for(const [index,{first,second,electrical,byModel}] of pairs.entries()){
      const tr=table.insertRow();
      const face=tr.insertCell();
      face.textContent=`${first.panel} · ${first.connector} ↔ ${second.panel} · ${second.connector}`;
      face.title=`Physical addresses ${first.address} and ${second.address}`;
      tr.insertCell().textContent=electrical?'Electrical':'Physical only';
      for(const key of HexaGradient.models){
        const {first:a,second:b,delta}=byModel[key];
        const cell=tr.insertCell();
        cell.textContent=delta.join(', ');
        cell.title=`RGB ${a.join(', ')} ↔ ${b.join(', ')}`;
      }
      const wire=lastWire[index]?.wire;
      tr.insertCell().textContent=wire?wire.delta.join(', '):'—';
    }
    $('facingSummary').textContent=pairs.length?`Facing-zone RGB differences for ${pairs.length} contacts`:'No facing zones in this layout';
  }

  function showPattern(){
    const pattern=$('testPattern').value;
    const zone=selectedZone(+$('validationPort').value);
    const pair=$('validationEdge').value===''?null:edges[+$('validationEdge').value];
    const edgeIndex=$('validationEdge').selectedIndex;
    const order=rotationOrder();
    $('advancedPanelControls').hidden=!['panel','zone','six','rotation'].includes(pattern);
    $('addressControls').hidden=pattern!=='address';
    $('portControls').hidden=pattern!=='zone'&&pattern!=='rotation';
    $('rotationControls').hidden=pattern!=='rotation';
    $('edgeControls').hidden=pattern!=='edge';
    $('validationPrev').disabled=edgeIndex<=0;
    $('validationNext').disabled=edgeIndex<0||edgeIndex===$('validationEdge').length-1;
    $('runPattern').disabled=activeHold||(pattern==='edge'&&!pair);
    $('validationTotals').textContent=edges.length
      ? `${sharedOutcomes.size} of ${edges.length} shared edges reviewed` : '';
    for(const [id,result] of outcomeButtons){
      $(id).disabled=!pair;
      $(id).setAttribute('aria-pressed',!!pair&&sharedOutcomes.get(pair)===result);
    }

    const descriptions={
      zone:describe(zone), rotation:'Connectors '+order.join(' → '),
      edge:pair?[pair.electrical?'Electrical link':'Physical contact only',...([pair.first,pair.second].map(end=>{
        const cell=currentMap.map.indexOf(end.address);
        return `${describe(end)} · cell (${cell%currentMap.width}, ${Math.floor(cell/currentMap.width)})`;
      }))].join(' / '):'There are no shared edges in this filter.',
      alternating:'Every panel repeats red, dark, red, dark, red, dark in address order.',
      six:'Red → green → blue → amber → magenta → cyan in address order.'
    };
    if (pattern==='diagonal'||pattern==='radial'){
      descriptions[pattern]=pattern==='diagonal'
        ? 'The occupied diagonal should progress from red through green to blue. A gradient that stops at green is a mismatch.'
        : 'The occupied zones nearest the center should be red. The farthest should be blue.';
    }
    $('patternDescription').textContent=descriptions[pattern]||'';
    $('spatialPreview').hidden=!spatial.includes(pattern);
    if(spatial.includes(pattern))spatialPreview(pattern);

    const isDDP=$('transport').value==='ddp';
    const path=$('addressing').value;
    $('pathHelp').textContent=isDDP
      ? 'DDP uses the realtime settings. Raw requires Respect LED Maps off. Mapped requires it on.'
      : 'JSON uses the current segment. Raw requires a 1D identity map. Mapped requires the matching 2D map.';
    if(path==='auto')$('pathHelp').textContent+=isDDP
      ? ' Auto follows Respect LED Maps.' : ' Auto follows the controller layout mode.';
    $('diagnosticMap').textContent=`Map · ${mapNames[$('mapChoice').value]} · ${currentMap.width} × ${currentMap.height}`;
    $('holdPattern').hidden=!isDDP||!gradients.includes(pattern);
    $('stopPattern').hidden=!activeHold;
    for(const id of ['transport','addressing'])$(id).disabled=activeHold;
    for(const option of $('testPattern').options)option.disabled=activeHold&&!gradients.includes(option.value);

    $('validationOverlay')?.remove();
    if(view.area!=='advanced'||view.detail!=='patterns')return;
    const overlay=svg('g',{id:'validationOverlay','pointer-events':'none','aria-hidden':'true'});
    if(pattern==='zone'||pattern==='rotation')edgeLine(overlay,zone,82);
    if(pattern==='edge'&&pair)edgeLine(overlay,pair.first,Math.sqrt(3)*50);
    if(pattern==='address'){
      const address=+$('physicalAddress').value,panel=Math.floor(address/6);
      edgeLine(overlay,{panel:panel+1,edge:H.zoneEdge(s,panels[panel].input,address%6)},82);
    }
    $('wall').append(overlay);
  }

  function matrixView(){
    const table=$('matrixMetrics');
    table.replaceChildren();
    for(const [name,x] of analyses){
      const tr=table.insertRow();
      const distances=x.distances.map(pair=>pair.cells);
      for(const value of [mapNames[name],`${x.width} × ${x.height}`,x.virtual,x.occupied,x.empty,
        `${x.occupancy.toFixed(1)}%`,`${x.unique} / ${x.missing.length} / ${x.duplicates}`,x.collisions,
        `${x.distortion.toFixed(2)}%`,`${Math.min(...distances).toFixed(2)}–${Math.max(...distances).toFixed(2)}`,
        `${x.facingNeighbors} / ${x.sharedCount}`]){
        tr.insertCell().textContent=value;
      }
    }
    const cv=$('mapCanvas'), scale=Math.max(2,Math.min(15,Math.floor(700/currentMap.width)));
    cv.width=currentMap.width*scale;cv.height=currentMap.height*scale;
    const ctx=cv.getContext('2d');
    currentMap.map.forEach((id,j)=>{
      ctx.fillStyle=id<0?'#111722':`hsl(${Math.floor(id/6)*137.5%360} 70% ${45+(id%6)*5}%)`;
      ctx.fillRect(j%currentMap.width*scale,Math.floor(j/currentMap.width)*scale,scale,scale);
    });
    $('json').textContent=JSON.stringify(currentMap);
    $('mapstatus').textContent=`${mapNames[$('mapChoice').value]} · ${currentMap.width} × ${currentMap.height}`;
  }

  drawTools=(layout,map)=>{
    panels=layout;
    projectMap=map;
    if(lastProject!==projectKey){
      lastProject=projectKey;
      const previousChoice=$('mapChoice').value;
      analyses=HexaMatrix.compare(s,panels);
      opt($('mapChoice'),[['project',mapNames.project],...[...analyses].flatMap(([name,value])=>
        value.map&&JSON.stringify(value.map)!==JSON.stringify(projectMap)?[[name,mapNames[name]]]:[])]);
      if([...$('mapChoice').options].some(o=>o.value===previousChoice))$('mapChoice').value=previousChoice;
      edges=H.edgeAdjacencies(s,panels,map);
      sharedOutcomes.clear();
      filterEdges();
      opt($('physicalAddress'),Array.from({length:panels.length*6},(_,address)=>[address,`${address} · panel ${Math.floor(address/6)+1}, zone ${address%6}`]));
      $('validationStatus').textContent='';
      $('guidedStatus').textContent='';
      delete $('guidedStatus').dataset.failed;
      $('diagnosticLog').textContent='No test run yet.';
      $('exportDiagnostic').disabled=true;
      $('referenceDiagnostic').disabled=true;
      $('comparisonStatus').textContent='';
      reference=log=null;
      guidedIndex=0;
    }
    currentMap=analyses.get($('mapChoice').value)?.map||projectMap;
    if(view.area==='advanced'&&view.detail==='matrix')matrixView();
    if(view.area==='advanced'&&view.detail==='patterns')showPattern();
    if(view.area==='validation')renderGuided();
  };

  function patternBody(pattern,matrix=currentMap,model='zone'){
    const panel=session.panel;
    if(pattern==='address')return {addresses:[+$('physicalAddress').value]};
    if(pattern==='zone')return {addresses:[selectedZone(+$('validationPort').value).address]};
    if(pattern==='rotation')return {rotation:rotationOrder().map(port=>selectedZone(port).address)};
    if(pattern==='edge'){
      const pair=edges[+$('validationEdge').value];
      return {addresses:[pair.first.address,pair.second.address]};
    }
    if(spatial.includes(pattern)){
      const sample=HexaGradient.sample(s,panels,matrix,pattern,model);
      return {gradient:{model,rgb:sample.map(zone=>zone.rgb)}};
    }
    return {pattern,panel};
  }

  async function sendPattern(status,body,map,technical=false,lookFor='Look at the wall while the test runs.', evidence=null){
    return withControllerControls(async()=>{
      const request={transport:'json',path:'auto',...body,map,trace:technical};
      if(technical)log=null;
      status.textContent=technical?'Watch the wall while the diagnostic runs.':lookFor;
      try{
        const response=await api('mapping-validation',request,true);
        if(technical){
          log={request,response};
          if(evidence){
            const trace=response.trace;
            const addresses=trace?.path==='matrix'?new Map(map.map.map((address,cell)=>[address,cell])):null;
            log.spatial={pattern:evidence.pattern, pairs:evidence.pairs.map(pair=>{
              const wireAt=end=>trace?.wireRGB?.[addresses?addresses.get(end.address):end.address];
              const first=wireAt(pair.first), second=wireAt(pair.second);
              return first&&second?{...pair,wire:{first,second,delta:first.map((value,i)=>Math.abs(value-second[i]))}}:pair;
            })};
          }
          showComparison();
          $('diagnosticLog').textContent=JSON.stringify(log,null,2);
          $('exportDiagnostic').disabled=false;
        }
        if(!response.success)throw Error(response.message);
        status.textContent=technical?response.log[0]+' Confirm the light output on the wall.':'Test ended. Record what you saw.';
        return true;
      }catch(error){
        if(technical&&!log){
          log={request,error:error.message};
          showComparison();
          $('diagnosticLog').textContent=JSON.stringify(log,null,2);
          $('exportDiagnostic').disabled=false;
        }
        status.textContent=error.message;
        return false;
      }
    });
  }

  for(const [id,zone] of [['identify',null],['zone0',0],['zone1',1]]){
    $(id).onclick=async()=>{
      const body=zone===null?{pattern:'panel',panel:session.panel}:{addresses:[session.panel*6+zone]};
      const expected=zone===null
        ? 'Only panel '+(session.panel+1)+' should light green. A different panel lighting up indicates a mismatch.'
        : 'Only the edge at connector '+H.zonePort(s,panels[session.panel].input,zone)
          +' should light green. A different edge lighting up indicates a mismatch.';
      const sent=await sendPattern($('teststatus'),{...body,purpose:'identify'},projectMap,false,
        'Watch for about 15 seconds. '+expected);
      $('identifyHelp').hidden=sent!==false;
      $('setupInstallMode').hidden=!/map|matrix|segment|physical addresses/i.test($('teststatus').textContent);
    };
  }
  $('runPattern').onclick=()=>{
    const pattern=$('testPattern').value;
    const comparison=spatial.includes(pattern)?facingComparison(pattern,currentMap):null;
    const evidence=comparison?{pattern,pairs:comparison.pairs}:null;
    const model=$('samplingModel').value;
    const body=comparison?{gradient:{model,rgb:comparison.samples[model].map(zone=>zone.rgb)}}:patternBody(pattern);
    sendPattern($('validationStatus'),{...body,transport:$('transport').value,path:$('addressing').value},
      currentMap,true,undefined,evidence);
  };
  function traceLabel(run) {
    const trace=run.response.trace, model=modelNames[run.request.gradient?.model];
    return [trace.transport,trace.path,model].filter(Boolean).join(' / ');
  }
  function showComparison(){
    const latest=log?.response?.success?log.response.trace:null;
    $('referenceDiagnostic').disabled=!latest;
    const status=$('comparisonStatus');
    if(!reference){status.textContent='';return;}
    const baseline=reference.response.trace;
    if(log===reference||!latest){
      status.textContent=`Reference pinned · ${traceLabel(reference)}.`;
      return;
    }
    const differences=latest.physicalRGB.filter((rgb,index)=>rgb.some((value,channel)=>value!==baseline.physicalRGB[index][channel])).length;
    status.textContent=`${traceLabel(reference)} → ${traceLabel(log)}. `
      + `${differences} physical target addresses differ in the first frame. Compare the observed light on the wall.`;
  }
  $('referenceDiagnostic').onclick=()=>{reference=log;showComparison();};
  $('exportDiagnostic').onclick=()=>download('hexawled-diagnostic.json',{reference,lastRun:log});
  for(const id of ['validationPort','validationDirection','physicalAddress','validationEdge','transport','addressing']){
    $(id).onchange=showPattern;
  }
  $('samplingModel').onchange=()=>{
    showPattern();
    if(activeHold)startHold();
  };
  $('testPattern').onchange=()=>{
    showPattern();
    if(activeHold&&gradients.includes($('testPattern').value))startHold();
  };
  $('edgeFilter').onchange=()=>{filterEdges();showPattern();};
  for(const [id,delta] of [['validationPrev',-1],['validationNext',1]]){
    $(id).onclick=()=>{$('validationEdge').selectedIndex+=delta;showPattern();};
  }
  for(const [id,result] of outcomeButtons){
    $(id).onclick=()=>{sharedOutcomes.set(edges[+$('validationEdge').value],result);showPattern();};
  }

  function holdState(result,follow){
    const wasHolding=activeHold;
    setHold(result.active);
    if(result.active&&follow){
      $('transport').value='ddp';
      $('testPattern').value=result.name;
      $('addressing').value=result.path;
      $('samplingModel').value=Object.hasOwn(modelNames,result.model)?result.model:'zone';
    }
    if(!result.active&&wasHolding)$('validationStatus').textContent='DDP stopped. WLED resumed.';
    if(result.active)$('validationStatus').textContent=`DDP · ${result.addressing||result.path}. Pattern running, up to five minutes.`;
    else if(result.problem)$('validationStatus').textContent=result.problem;
    showPattern();
  }
  refreshHold=async()=>{
    if(deploying||!validIP(s.ip))return;
    const version=++heldPoll, ip=s.ip;
    try{
      const result=await api('gradient');
      if(version===heldPoll && ip===s.ip && (result.active||activeHold||result.problem))holdState(result,true);
    }catch(error){
      if(activeHold)$('validationStatus').textContent=error.message;
    }
  };
  async function controlHold(body){
    ++heldPoll;
    try{
      const result=await withControllerControls(()=>api('gradient',body));
      if(!result)return;
      holdState(result,false);
      if(body.stop)$('validationStatus').textContent='DDP stopped. WLED resumed.';
    }catch(error){$('validationStatus').textContent=error.message;}
  }
  function startHold(){
    const name=$('testPattern').value;
    const {gradient}=patternBody(name,currentMap,$('samplingModel').value);
    controlHold({name,map:currentMap,gradient:{...gradient,path:$('addressing').value}});
  }
  $('holdPattern').onclick=startHold;
  $('stopPattern').onclick=()=>controlHold({stop:true});
  window.addEventListener('focus',refreshHold);
  setInterval(()=>{if(activeHold)refreshHold();},3000);

  $('mapChoice').onchange=render;
  $('downloadMap').onclick=()=>{
    const blob=new Blob([JSON.stringify(currentMap)],{type:'application/json'});
    const url=URL.createObjectURL(blob), anchor=document.createElement('a');
    anchor.download='ledmap.json';anchor.href=url;anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  $('copyMap').onclick=async()=>{
    try{await navigator.clipboard.writeText(JSON.stringify(currentMap));$('mapstatus').textContent='Map copied.';}
    catch(error){$('mapstatus').textContent='Clipboard unavailable. Download the map instead.';}
  };
  $('exportMatrix').onclick=()=>download('hexawled-matrix-comparison.json',Object.fromEntries(analyses));
  $('applyCandidate').onclick=()=>deployMode('operation',currentMap);
  $('inspectController').onclick=()=>withControllerControls(async()=>{
    try{
      const result=await api('inspect');
      $('controllerDetails').textContent=JSON.stringify(result,null,2);
    }catch(error){$('controllerDetails').textContent=error.message;}
  });

  const guidedTests=[
    ['Identify a panel','Only the selected panel should light green.','A different panel lights up.','panel'],
    ['Verify individual RGBIC zones','Look for alternating red and dark zones on each panel.','An entire panel lights solid red.','alternating'],
    ['Verify panel rotation','Follow the six edges clockwise from connector 0 on the illuminated front.','The light skips an edge or moves counterclockwise.','rotation'],
    ['Verify representative shared edges','Look for two lit, facing edges. Studio tests an electrical pair and a physical-only pair when the layout has both.','One edge stays dark or the two lit edges do not face each other.','edge'],
    ['Verify spatial color distribution','Viewed from the front, the red and blue halves should meet along a vertical boundary across the wall.','The colors swap sides or meet along a horizontal boundary.','vertical-split']
  ];
  const observations=[...document.querySelectorAll('[data-observation]')];

  function guidedEdges(){
    return [edges.find(pair=>pair.electrical),edges.find(pair=>!pair.electrical)].filter(Boolean);
  }
  function renderGuided(){
    const [title,expected,failure,pattern]=guidedTests[guidedIndex];
    const observation=session.observations.get(guidedIndex);
    $('guidedTitle').textContent=title;
    const edgeCount=guidedEdges().length;
    $('guidedExpected').textContent=pattern==='edge'&&!edgeCount
      ? 'This layout has no shared edges. Mark this step skipped.'
      : (pattern==='edge'?'Watch each pair for 10 seconds. ':'Watch for about 15 seconds. ')+expected;
    $('guidedFailure').textContent=pattern==='edge'&&!edgeCount?'':'Example of a mismatch · '+failure;
    $('guidedPanel').disabled=deploying||activeHold;
    $('guidedPanel').hidden=pattern!=='panel'&&pattern!=='rotation';
    $('guidedPanel').labels[0].hidden=$('guidedPanel').hidden;
    $('guidedRun').disabled=deploying||activeHold||(pattern==='edge'&&!guidedEdges().length);
    $('guidedProgress').replaceChildren(...guidedTests.map((test,index)=>{
      const item=document.createElement('li'),button=document.createElement('button');
      button.type='button';
      button.className='step-link';
      button.textContent=String(index+1);
      const result=session.observations.get(index);
      button.setAttribute('aria-label',test[0]+(result?', '+result:''));
      if(index===guidedIndex)button.setAttribute('aria-current','step');
      button.onclick=()=>guidedStep(index);
      item.append(button);return item;
    }));
    for(const button of observations)button.setAttribute('aria-pressed',button.dataset.observation===observation);
    const guidance={panel:'Check chain order and bus length.',alternating:'Compare one address and six colors on a panel.',
      rotation:'Check connector order and calibration.',edge:'Check the two connectors and their chain relationship.',
      'vertical-split':'Compare the split in raw and mapped modes.'};
    $('guidedResult').textContent=observation
      ? `Physical observation · ${observation}.`+(observation==='Failed'?' '+guidance[pattern]:'')
      : 'Physical observation pending.';
    $('guidedHelp').hidden=observation!=='Failed'&&$('guidedStatus').dataset.failed!=='true';
    $('guidedNext').disabled=guidedIndex===guidedTests.length-1;
    $('guidedPrev').disabled=guidedIndex===0;
  }
  function guidedStep(index){
    guidedIndex=index;
    $('guidedStatus').textContent='';
    delete $('guidedStatus').dataset.failed;
    renderGuided();
  }
  $('guidedPrev').onclick=()=>guidedStep(guidedIndex-1);
  $('guidedNext').onclick=()=>guidedStep(guidedIndex+1);
  $('guidedHelp').onclick=()=>{
    const pattern=guidedTests[guidedIndex][3];
    $('testPattern').value=pattern;
    if(pattern==='edge'){
      $('edgeFilter').value='all';
      filterEdges();
    }
  };
  for(const button of observations){
    button.onclick=()=>{session.observations.set(guidedIndex,button.dataset.observation);renderGuided();};
  }
  $('guidedRun').onclick=async()=>{
    const index=guidedIndex;
    const pattern=guidedTests[index][3];
    let body;
    if(pattern==='edge')body={pattern:'edge-sequence',pairs:guidedEdges().map(pair=>[pair.first.address,pair.second.address])};
    else if(pattern==='rotation')body={rotation:ports.map(port=>selectedZone(H.mod(-port)).address)};
    else body=patternBody(pattern,projectMap);
    const status=$('guidedStatus');
    const sent=await sendPattern(status,body,projectMap);
    if(guidedIndex===index){
      status.dataset.failed=String(sent===false);
      renderGuided();
    }
  };
  $('checkConfiguration').onclick=()=>withControllerControls(async()=>{
    const status=$('guidedConfig');
    try{
      const result=await api('check-project',{map:projectMap});
      status.textContent='Automatic check passed. '+result.log[0]+'.';
    }catch(error){status.textContent='Automatic check needs attention. '+error.message;}
  });

  renderViews=()=>{
    if(view.area==='validation')renderGuided();
    if(view.area==='advanced'&&view.detail==='patterns')showPattern();
  };
  render();
  refreshHold();
})();
