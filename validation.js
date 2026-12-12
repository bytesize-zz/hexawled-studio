'use strict';

(() => {
  const patternNames = {
    zone:'Single RGBIC zone', alternating:'Alternating red and dark zones',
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
  const examples = {
    panel:{
      file:'identify-panel.svg',
      alt:'Panel 2 lights in the expected example. Panel 1 lights in the mismatch example.',
      caption:'The selected panel can glow across its full surface. A different panel lighting up points to a mismatch.'
    },
    six:{
      file:'panel-color-blending.svg',
      alt:'Six distinct reference colors compared with a pale center and colored edges on a diffused panel.',
      caption:'Illustrated wall observation. A pale center is expected. Check which colors appear near each connector.'
    },
    diffusion:{
      file:'zone-spill.svg',
      alt:'One red zone lights much of a panel, and alternating red and dark zones look mostly red.',
      caption:'Illustrated wall observation. Look for the brightest edge when testing one zone. A different panel or a hotspot at the wrong edge is a stronger sign of an addressing problem.'
    },
    seam:{
      file:'facing-edge-seam.svg',
      alt:'Two matching turquoise edges in the geometric reference and a dark gap between matching edges on the physical wall.',
      caption:'Illustrated wall observation. A visible seam can remain with matching RGB. If a split falls between panels, whole panels can also look mostly one color.'
    }
  };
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
  $('testPattern').value='zone';
  opt($('validationPort'),ports.map(port=>[port,`Connector ${port}`]));

  function showExample(id,example){
    const section=$(id);
    section.hidden=!example;
    if(!example)return;
    const img=section.querySelector('img'), src='docs/images/'+example.file;
    if(img.getAttribute('src')!==src)img.src=src;
    img.alt=example.alt;
    section.querySelector('figcaption').textContent=example.caption;
  }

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
    const byAddress=pattern==='zone'&&$('zoneBasis').value==='address';
    $('advancedPanelControls').hidden=pattern!=='rotation'&&(pattern!=='zone'||byAddress);
    $('zoneControls').hidden=pattern!=='zone';
    $('addressControls').hidden=!byAddress;
    $('portControls').hidden=$('advancedPanelControls').hidden;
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
      zone:byAddress?`Physical LED ${$('physicalAddress').value}`:describe(zone), rotation:'Connectors '+order.join(' → '),
      edge:pair?[pair.electrical?'Electrical link':'Physical contact only',...([pair.first,pair.second].map(end=>{
        const cell=currentMap.map.indexOf(end.address);
        return `${describe(end)} · cell (${cell%currentMap.width}, ${Math.floor(cell/currentMap.width)})`;
      }))].join(' / '):'There are no shared edges in this filter.',
      alternating:'Every panel repeats red, dark, red, dark, red, dark in address order. The diffuser can make this look mostly red.'
    };
    if (pattern==='diagonal'||pattern==='radial'){
      descriptions[pattern]=pattern==='diagonal'
        ? 'The occupied diagonal should progress from red through green to blue. A gradient that stops at green is a mismatch.'
        : 'The occupied zones nearest the center should be red. The farthest should be blue.';
    }
    $('patternDescription').textContent=descriptions[pattern]||'';
    const example=['zone','alternating','rotation'].includes(pattern)?examples.diffusion
      : (spatial.includes(pattern)||pattern==='edge')?examples.seam:null;
    showExample('advancedExample',example);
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
    if((pattern==='zone'&&!byAddress)||pattern==='rotation')edgeLine(overlay,zone,82);
    if(pattern==='edge'&&pair)edgeLine(overlay,pair.first,Math.sqrt(3)*50);
    if(byAddress){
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
    if(pattern==='zone'){
      const address=$('zoneBasis').value==='address'
        ? +$('physicalAddress').value
        : selectedZone(+$('validationPort').value).address;
      return {addresses:[address]};
    }
    if(pattern==='rotation')return {rotation:rotationOrder().map(port=>selectedZone(port).address)};
    if(pattern==='edge'){
      const pair=edges[+$('validationEdge').value];
      return {addresses:[pair.first.address,pair.second.address]};
    }
    if(spatial.includes(pattern)){
      const sample=HexaGradient.sample(s,panels,matrix,pattern,model);
      return {gradient:{model,rgb:sample.map(zone=>zone.rgb)}};
    }
    return {pattern};
  }
  async function sendPattern(status,body,map,technical=false,evidence=null){
    return withControllerControls(async()=>{
      const request={transport:'json',path:'auto',...body,map,trace:technical};
      if(technical)log=null;
      status.textContent=technical?'Watch the wall while the diagnostic runs.':'Look at the wall while the test runs.';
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

  $('runPattern').onclick=()=>{
    const pattern=$('testPattern').value;
    const comparison=spatial.includes(pattern)?facingComparison(pattern,currentMap):null;
    const evidence=comparison?{pattern,pairs:comparison.pairs}:null;
    const model=$('samplingModel').value;
    const body=comparison?{gradient:{model,rgb:comparison.samples[model].map(zone=>zone.rgb)}}:patternBody(pattern);
    sendPattern($('validationStatus'),{...body,transport:$('transport').value,path:$('addressing').value},
      currentMap,true,evidence);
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
  for(const id of ['zoneBasis','validationPort','validationDirection','physicalAddress','validationEdge','transport','addressing']){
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
    {
      title:'Identify a panel', pattern:'panel',
      expected:'Only the selected panel should light green.',
      failure:'A different panel lights up.'
    },
    {
      title:'Check panel colors', pattern:'six',
      expected:'Compare each connector edge with the color reference below.',
      failure:'The whole panel shows one color. If the colors are hard to distinguish, skip this check.'
    }
  ];
  const observations=[...document.querySelectorAll('[data-observation]')];
  const observationKey=index=>`${session.panel}:${index}`;
  let currentGuidedPanel, guidedTest, guidePalette;
  fetch('validation-colors.json')
    .then(response=>response.ok?response.json():null)
    .then(colors=>{guidePalette=colors;if(view.area==='validation')renderGuided();})
    .catch(()=>{guidePalette=null;if(view.area==='validation')renderGuided();});
  function clearGuidedStatus(){
    $('guidedStatus').textContent='';
    delete $('guidedStatus').dataset.failed;
  }

  function guidedColorReference(pattern){
    const show=pattern==='six'&&guidePalette;
    $('guidedColorReference').hidden=!show;
    if(!show)return;
    const panel=panels[session.panel];
    const preview=$('guidedColorPanel');
    preview.setAttribute('aria-label',`Expected colors for panel ${session.panel+1}, ${back()?'rear':'front'} view`);
    preview.replaceChildren();
    const legend=$('guidedColorLegend');
    legend.replaceChildren();
    const vector=edge=>edgePoint(0,0,H.mod(edge),100/Math.sqrt(3));
    guidePalette.map(({name,rgb},zone)=>({name,rgb,zone,port:H.zonePort(s,panel.input,zone)}))
      .sort((a,b)=>a.port-b.port).forEach(({name,rgb,zone,port})=>{
        const edge=H.zoneEdge(s,panel.input,zone);
        const [x,y]=vector(edge), [lx,ly]=vector(edge-1), [rx,ry]=vector(edge+1);
        const color=`rgb(${rgb.map(value=>Math.round(255*value/HexaGradient.channelLimit)).join(',')})`;
        preview.append(svg('polygon',{points:`0,0 ${x+lx},${y+ly} ${x+rx},${y+ry}`,
          fill:color,stroke:'#141b28','stroke-width':3}));
        preview.append(svg('text',{x:x*.95,y:y*.95+5,fill:'#fff',stroke:'#141b28','stroke-width':4,
          'paint-order':'stroke','font-size':21,'font-weight':700,'text-anchor':'middle'},port));
        const item=document.createElement('li'), swatch=document.createElement('span');
        swatch.className='color-swatch';
        swatch.style.backgroundColor=color;
        item.append(swatch,`${port} · ${name}`);
        legend.append(item);
      });
  }

  function renderGuided(){
    if(currentGuidedPanel!==session.panel){
      currentGuidedPanel=session.panel;
      clearGuidedStatus();
    }
    const {expected,failure,pattern}=guidedTests[guidedIndex];
    const observation=session.observations.get(observationKey(guidedIndex));
    const fallback='Look for red, green, blue, amber, magenta and cyan on the selected panel.';
    $('guidedExpected').textContent='Watch for up to 15 seconds. '+(pattern==='six'&&!guidePalette?fallback:expected);
    guidedColorReference(pattern);
    showExample('guidedExample',examples[pattern]);
    $('guidedEnd').hidden=!guidedTest;
    $('guidedEnd').disabled=!!guidedTest?.stopping;
    $('guidedFailure').textContent='Example of a mismatch · '+failure;
    $('guidedProgress').replaceChildren(...guidedTests.map((test,index)=>{
      const item=document.createElement('li'),button=document.createElement('button');
      button.type='button';
      button.className='step-link';
      button.textContent=test.title;
      const result=session.observations.get(observationKey(index));
      if(result)button.setAttribute('aria-label',test.title+', '+result);
      if(index===guidedIndex)button.setAttribute('aria-current','step');
      button.disabled=deploying;
      button.onclick=()=>{
        guidedIndex=index;
        clearGuidedStatus();
        renderGuided();
      };
      item.append(button);return item;
    }));
    for(const button of observations){
      button.disabled=guidedTest?guidedTest.stopping:deploying;
      button.setAttribute('aria-pressed',button.dataset.observation===observation);
    }
    $('guidedResult').textContent=observation?`Physical observation · ${observation}`:'';
    $('guidedHelp').hidden=!!guidedTest||(observation!=='Failed'&&$('guidedStatus').dataset.failed!=='true');
  }
  $('guidedHelp').onclick=()=>{
    $('testPattern').value='zone';
    $('zoneBasis').value='connector';
  };
  async function endGuidedTest(){
    const test=guidedTest;
    if(!test||test.stopping)return;
    test.stopping=true;
    $('guidedStatus').textContent='Ending test and restoring WLED…';
    renderGuided();
    try{
      while(guidedTest===test){
        const result=await api('stop-validation',{runId:test.id});
        if(result.stopping)return;
        // A quick click can reach the server before it registers the start.
        await new Promise(resolve=>setTimeout(resolve,100));
      }
    }catch(error){
      if(guidedTest===test){
        test.stopping=false;
        $('guidedStatus').textContent='Could not end the test. '+error.message;
        renderGuided();
      }
    }
  }
  $('guidedEnd').onclick=endGuidedTest;
  for(const button of observations){
    button.onclick=()=>{
      session.observations.set(observationKey(guidedIndex),button.dataset.observation);
      if(guidedTest)endGuidedTest();
      else renderGuided();
    };
  }
  $('guidedRun').onclick=async()=>{
    if(deploying||activeHold||!privateControllerIP(s.ip))return;
    const {pattern}=guidedTests[guidedIndex];
    const test={id:crypto.randomUUID(),stopping:false};
    guidedTest=test;
    const body={pattern,panel:session.panel,runId:test.id};
    if(pattern==='panel')body.purpose='identify';
    const status=$('guidedStatus');
    const pending=sendPattern(status,body,projectMap);
    renderGuided();
    const sent=await pending;
    guidedTest=null;
    if(sent&&test.stopping)status.textContent='Test ended. WLED resumed.';
    status.dataset.failed=String(sent===false);
    renderGuided();
  };

  renderViews=()=>{
    if(view.area==='validation')renderGuided();
    if(view.area==='advanced'&&view.detail==='patterns')showPattern();
  };
  render();
  refreshHold();
})();
