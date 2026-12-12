/* Generate one physical-space gradient for both controller addressing paths. */
(function(root){
  'use strict';
  const H = typeof module === 'undefined' ? root.Hex : require('./geometry.js');
  const channelLimit = 25;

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

  function sample(s, panels, matrix, pattern) {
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
    };
    if (!Object.hasOwn(positions,pattern)) throw Error('Unknown spatial gradient');
    const position=positions[pattern];
    let start=0, span=1;
    if (pattern==='diagonal'||pattern==='radial') {
      // Fit the color ramp to the occupied zones when the layout leaves corners empty.
      const occupied=points.map(point=>position(point.physicalX-left,point.physicalY-top));
      start=Math.min(...occupied);
      span=Math.max(...occupied)-start;
    }
    const cells=[];
    matrix.map.forEach((address,cell)=>{
      if(address>=0)cells[address]={column:cell%matrix.width,row:Math.floor(cell/matrix.width)};
    });
    return points.map((point)=>{
      const x=point.physicalX-left, y=point.physicalY-top;
      const t=span>1e-9 ? Math.max(0,Math.min(1,(position(x,y)-start)/span)) : 0;
      const rgb=[Math.max(0,1-2*t),1-Math.abs(2*t-1),Math.max(0,2*t-1)]
        .map(level=>Math.round(channelLimit*level));
      return {...point,physicalX:x,physicalY:y,...cells[point.address],rgb};
    });
  }

  const api={sample,physicalPoints,channelLimit};
  if(typeof module==='undefined')root.HexaGradient=api;
  else module.exports=api;
})(typeof window==='undefined'?globalThis:window);
