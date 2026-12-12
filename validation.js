'use strict';

(() => {
  let panels, matrix, edges, layoutKey, gradient;
  let mode = 'zone', holdingGradient = false, gradientRequest = 0;
  const outcomes = new Map();
  const outcomeButtons = [['validationPass', 'Passed'], ['validationFail', 'Failed'], ['validationSkip', 'Skipped']];
  const ports = Array.from({length: 6}, (_, i) => i);

  function selectedZone(connector = +$('validationPort').value) {
    const index = +$('validationPanel').value;
    const zone = H.portZone(s, connector);
    return {panel: index + 1, connector, zone, address: index * 6 + zone,
      edge: H.portEdge(panels[index].input, connector)};
  }

  function rotationOrder() {
    const start = +$('validationPort').value;
    const step = +$('validationDirection').value * (back() ? 1 : -1);
    return ports.map(i => H.mod(start + i * step));
  }

  function edgeLine(overlay, endpoint, radius, width) {
    const [x,y] = center(panels[endpoint.panel - 1]);
    const [cx,cy] = edgePoint(x,y,endpoint.edge,radius);
    const [a,b] = edgePoint(0,0,H.mod(endpoint.edge + 1),44);
    const [c,d] = edgePoint(0,0,H.mod(endpoint.edge - 1),44);
    const dx = (a - c) / Math.sqrt(3), dy = (b - d) / Math.sqrt(3);
    overlay.append(svg('line',{x1:cx-dx,y1:cy-dy,x2:cx+dx,y2:cy+dy,
      stroke:'#ffdc95','stroke-width':width,'stroke-linecap':'round'}));
  }

  function describe(zone) {
    return `Panel ${zone.panel}, connector ${zone.connector} · zone ${zone.zone} · LED ${zone.address}`;
  }

  function show() {
    const index = +$('validationEdge').value;
    const pair = edges[index];
    const zone = selectedZone();
    $('validationZone').textContent = describe(zone);
    $('validationPair').textContent = pair
      ? [pair.electrical ? 'Electrical link' : 'Physical contact only',
        ...[pair.first,pair.second].map(end=>`${describe(end)} · (x ${end.x}, y ${end.y})`)].join(' / ')
      : 'This layout has no shared edges.';
    $('validationPrev').disabled = !pair || index === 0;
    $('validationNext').disabled = !pair || index === edges.length - 1;
    $('validationLightEdge').disabled = !pair;
    for (const [id, result] of outcomeButtons) {
      $(id).disabled = !pair;
      $(id).setAttribute('aria-pressed', outcomes.get(index) === result);
    }
    $('validationTotals').textContent = edges.length
      ? outcomeButtons.map(([, result])=>`${[...outcomes.values()].filter(v=>v===result).length} ${result.toLowerCase()}`)
        .concat(`${edges.length - outcomes.size} unreviewed`).join(' · ')
      : '';
    const order = rotationOrder();
    $('validationRotation').textContent = 'Connectors ' + order.join(' → ');

    $('validationOverlay')?.remove();
    const overlay = svg('g',{id:'validationOverlay','pointer-events':'none','aria-hidden':'true'});
    if (mode === 'zone') {
      edgeLine(overlay,zone,82,8);
    } else if (mode === 'edge' && pair) {
      // The midpoint at the ideal hex apothem spans the visual gutter between panels.
      edgeLine(overlay,pair.first,Math.sqrt(3)*50,8);
    } else if (mode === 'rotation') {
      const current = selectedZone(order[0]);
      edgeLine(overlay,current,82,8);
      const [x,y] = center(panels[current.panel-1]);
      order.forEach((port,i)=>{
        const [cx,cy] = edgePoint(x,y,H.portEdge(panels[current.panel-1].input,port),108);
        overlay.append(svg('text',{x:cx,y:cy+5,'text-anchor':'middle',fill:'#ffdc95',
          'font-size':18,'font-weight':700},i+1));
      });
    }
    $('wall').append(overlay);
  }

  function showGradient() {
    gradient = HexaGradient.sample(s,panels,matrix,$('validationGradient').value);
    const preview = $('gradientPreview');
    preview.setAttribute('viewBox',$('wall').getAttribute('viewBox'));
    preview.setAttribute('aria-label',`Expected ${$('validationGradient').value} gradient · ${back() ? 'rear' : 'front'} view`);
    preview.replaceChildren(...panels.map(panel=>{
      const [x,y] = center(panel);
      return svg('polygon',{points:poly(x,y),fill:'#303b56',stroke:'#70809e','stroke-width':3});
    }));
    const radius = Math.sqrt(3) * 100 / 3;
    const rows = gradient.map(({address,edge,physicalX,physicalY,column,row,rgb})=>{
      const [x,y] = edgePoint(...center(panels[Math.floor(address/6)]),edge,radius);
      const screen = rgb.map(value=>Math.round(255*value/HexaGradient.channelLimit));
      const marker = svg('circle',{cx:x,cy:y,r:19,fill:`rgb(${screen.join(',')})`});
      marker.append(svg('title',{},`LED ${address} · matrix (${column}, ${row}) · RGB ${rgb.join(', ')}`));
      preview.append(marker);
      const tr = document.createElement('tr');
      for (const value of [address,`${physicalX.toFixed(1)}, ${physicalY.toFixed(1)}`,
        `${column}, ${row}`,rgb.join(', ')]) {
        tr.insertCell().textContent = value;
      }
      return tr;
    });
    $('gradientZoneTable').replaceChildren(...rows);
    $('gradientZoneSummary').textContent = `Expected RGB for all ${gradient.length} zones`;
  }

  function showGradientPathHelp() {
    $('gradientPathHelp').textContent = $('validationGradientPath').value === 'matrix'
      ? 'Requires the deployed 2D map and Respect LED Maps on in WLED realtime settings.'
      : 'Requires 1D installation mode and Respect LED Maps off in WLED realtime settings.';
  }

  renderValidation = (layout, map) => {
    panels = layout;
    matrix = map;
    const key = JSON.stringify([s.input,s.links,s.zoneOffset,s.direction,s.flat,s.aspect]);
    if (layoutKey !== key) {
      const panel = Math.min(+$('validationPanel').value, panels.length - 1);
      const edge = layoutKey === undefined ? 0 : +$('validationEdge').value;
      const connector = $('validationPort').value;
      layoutKey = key;
      edges = H.edgeAdjacencies(s,panels,matrix);
      outcomes.clear();
      $('validationStatus').textContent = '';
      opt($('validationPanel'), panels.map((_,i)=>[i,`Panel ${i+1}`]));
      opt($('validationPort'), ports.map(i=>[i,`Connector ${i}`]));
      opt($('validationEdge'), edges.map(({first:a,second:b,electrical},i)=>
        [i,`${a.panel} · ${a.connector} ↔ ${b.panel} · ${b.connector} · ${electrical ? 'electrical' : 'physical only'}`]));
      $('validationPanel').value = panel;
      $('validationPort').value = connector || 0;
      if (edges.length) $('validationEdge').value = Math.min(edge,edges.length-1);
      $('validationEdge').disabled = !edges.length;
    }
    show();
    showGradient();
  };

  function select(kind) {
    mode = kind;
    show();
  }
  function navigate(step) {
    $('validationEdge').value = +$('validationEdge').value + step;
    select('edge');
  }

  function run(task) {
    withControllerControls(async()=>{
      try {
        await task();
      } catch (e) {
        $('validationStatus').textContent = e.message;
      }
    });
  }
  async function send(body) {
    const result = await api('mapping-validation',{...body,map:matrix});
    return result.log[0];
  }
  function illuminate(kind,addresses) {
    select(kind);
    run(async()=>{
      $('validationStatus').textContent = `Lighting physical address${addresses.length===1 ? '' : 'es'} ${addresses.join(' and ')}…`;
      await send({addresses});
      $('validationStatus').textContent = 'Raw physical address test ended. WLED resumed.';
    });
  }

  $('validationPanel').onchange = $('validationPort').onchange = ()=>select('zone');
  $('validationEdge').onchange = ()=>select('edge');
  $('validationDirection').onchange = ()=>select('rotation');
  $('validationPrev').onclick = ()=>navigate(-1);
  $('validationNext').onclick = ()=>navigate(1);
  for (const [id, result] of outcomeButtons) {
    $(id).onclick = ()=>{
      outcomes.set(+$('validationEdge').value,result);
      select('edge');
    };
  }
  $('validationLightZone').onclick = ()=>illuminate('zone',[selectedZone().address]);
  $('validationLightEdge').onclick = ()=>{
    const {first,second} = edges[+$('validationEdge').value];
    illuminate('edge',[first.address,second.address]);
  };
  $('validationPlay').onclick = ()=>{
    select('rotation');
    run(async()=>{
      const order = rotationOrder();
      $('validationStatus').textContent = 'Lighting connectors ' + order.join(' → ') + '…';
      await send({rotation:order.map(port=>selectedZone(port).address)});
      $('validationStatus').textContent = 'Rotation test ended. WLED resumed.';
    });
  };
  function updateGradientStatus(state, followServer=false) {
    holdingGradient = state.active;
    $('validationStopGradient').disabled = !state.active;
    $('validationGradientPath').disabled = state.active;
    $('ip').disabled = state.active;
    $('load').disabled = state.active;
    if (state.active && followServer && ($('validationGradient').value !== state.name
      || $('validationGradientPath').value !== state.path)) {
      $('validationGradient').value = state.name;
      $('validationGradientPath').value = state.path;
      showGradientPathHelp();
      showGradient();
    }
    $('gradientStatus').textContent = state.active
      ? `${state.name[0].toUpperCase()+state.name.slice(1)} gradient is on. Choose another pattern or press Stop.`
      : state.problem || '';
  }

  async function checkGradientStatus() {
    if (deploying || !validIP(s.ip)) return;
    const guard = ++gradientRequest;
    try {
      const state = await api('gradient');
      if (guard === gradientRequest) updateGradientStatus(state,true);
    } catch (e) {
      if (holdingGradient && guard === gradientRequest) $('gradientStatus').textContent = e.message;
    }
  }

  async function controlGradient(body) {
    const guard = ++gradientRequest;
    try {
      const state = await withControllerControls(()=>api('gradient',body));
      if (!state || guard !== gradientRequest) return;
      updateGradientStatus(state);
      if (body.stop) $('gradientStatus').textContent = 'Gradient stopped. WLED resumed.';
    } catch (e) {
      if (guard === gradientRequest) $('gradientStatus').textContent = e.message;
    }
  }

  function sendGradient() {
    const name = $('validationGradient').value;
    const path = $('validationGradientPath').value;
    controlGradient({name,map:matrix,gradient:{path,rgb:gradient.map(zone=>zone.rgb)}});
  }

  $('validationGradient').onchange = ()=>{
    showGradient();
    if (holdingGradient) sendGradient();
  };
  $('validationGradientPath').onchange = showGradientPathHelp;
  $('validationSendGradient').onclick = sendGradient;
  $('validationStopGradient').onclick = ()=>controlGradient({stop:true});
  $('ip').addEventListener('change',checkGradientStatus);
  window.addEventListener('focus',checkGradientStatus);
  setInterval(()=>{if(holdingGradient)checkGradientStatus();},3000);
  showGradientPathHelp();
  renderValidation(H.layout(s),H.map(s));
  checkGradientStatus();
})();
