/* Generate one physical-space gradient for both controller addressing paths. */
(function(root){
  'use strict';
  const H = typeof module === 'undefined' ? root.Hex : require('./geometry.js');
  const channelLimit = 25;
  const models = ['center', 'zone', 'shared-edge'];

  function physicalPoints(s, panels) {
    // The existing zone lattice samples one third of the distance to the adjacent center.
    const radius = Math.sqrt(3) * 100 / 3;
    return panels.flatMap((panel, index) => {
      const [x,y] = H.viewCenter(panel,s.flat,false);
      return Array.from({length:6}, (_,zone) => {
        const edge = H.zoneEdge(s,panel.input,zone);
        const [physicalX,physicalY] = H.viewEdge(x,y,edge,radius,s.flat,false);
        return {address:index*6+zone,edge,physicalX,physicalY};
      });
    });
  }

  function samplingPoint(s, panel, point, model) {
    if (model === 'zone') return [point.physicalX, point.physicalY];
    if (model === 'center') return H.viewCenter(panel,s.flat,false);
    // Compute the midpoint in lattice coordinates before projecting. Opposite
    // faces on adjacent panels produce the exact same coordinate pair.
    const [dx,dy]=H.D[point.edge];
    return H.viewCenter({x:panel.x+dx/2,y:panel.y+dy/2},s.flat,false);
  }

  function sample(s, panels, matrix, pattern, model = 'zone') {
    if (!models.includes(model)) throw Error('Unknown sampling model');
    const points = physicalPoints(s, panels);
    const xs=points.map(point=>point.physicalX), ys=points.map(point=>point.physicalY);
    const left=Math.min(...xs), top=Math.min(...ys);
    const width=Math.max(...xs)-left, height=Math.max(...ys)-top;
    const positions = {
      horizontal: (x,y) => x/width,
      vertical: (x,y) => y/height,
      diagonal: (x,y) => x+y,
      radial: (x,y) => Math.hypot(x-width/2,y-height/2),
      'vertical-split': (x,y) => x/width < 0.5 ? 0 : 1,
      'horizontal-split': (x,y) => y/height < 0.5 ? 0 : 1,
      'diagonal-split': (x,y) => x+y,
    };
    if (!Object.hasOwn(positions,pattern)) throw Error('Unknown spatial gradient');
    const position=positions[pattern];
    let start=0, span=1;
    if (['diagonal','diagonal-split','radial'].includes(pattern)) {
      // Use the independent-zone bounds for all models to keep the direction,
      // ramp and split threshold fixed during comparisons.
      const occupied=points.map(point=>position(point.physicalX-left,point.physicalY-top));
      start=Math.min(...occupied);
      span=Math.max(...occupied)-start;
    }
    const cells=[];
    matrix.map.forEach((address,cell)=>{
      if(address>=0)cells[address]={column:cell%matrix.width,row:Math.floor(cell/matrix.width)};
    });
    return points.map((point)=>{
      const [wallX,wallY]=samplingPoint(s,panels[Math.floor(point.address/6)],point,model);
      const x=wallX-left, y=wallY-top;
      const positionInRamp=span>1e-9 ? Math.max(0,Math.min(1,(position(x,y)-start)/span)) : 0;
      const t=pattern==='diagonal-split' ? Number(positionInRamp>=0.5) : positionInRamp;
      const rgb=[Math.max(0,1-2*t),1-Math.abs(2*t-1),Math.max(0,2*t-1)]
        .map(level=>Math.round(channelLimit*level));
      return {...point,physicalX:x,physicalY:y,...cells[point.address],rgb};
    });
  }

  function facingColors(edges, samples) {
    return edges.map(({first,second,electrical})=>{
      const byModel=Object.fromEntries(models.map(model=>{
        const a=samples[model][first.address], b=samples[model][second.address];
        return [model,{first:a.rgb,second:b.rgb,delta:a.rgb.map((value,i)=>Math.abs(value-b.rgb[i]))}];
      }));
      return {first,second,electrical,byModel};
    });
  }

  const api={sample,physicalPoints,facingColors,models,channelLimit};
  if(typeof module==='undefined')root.HexaGradient=api;
  else module.exports=api;
})(typeof window==='undefined'?globalThis:window);
