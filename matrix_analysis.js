(function (root) {
  'use strict';
  const H = typeof module === 'undefined' ? root.Hex : require('./geometry.js');
  const G = typeof module === 'undefined' ? root.HexaGradient : require('./gradient.js');

  function metrics(points, cells, width, height, adjacent, sharedCount) {
    const grid = new Map(), ids = new Set(), byAddress = new Map();
    let collisions = 0, duplicates = 0;
    for (const {x, y, address} of cells) {
      const index = y * width + x;
      if (grid.has(index)) collisions++;
      if (ids.has(address)) duplicates++;
      grid.set(index, address);
      ids.add(address);
      byAddress.set(address, {x, y});
    }
    const mappedIds = new Set(grid.values());
    const missing = points.filter(({address}) => !mappedIds.has(address)).map(point => point.address);
    const virtual = width * height;
    const valid = !collisions && !duplicates && !missing.length && width <= 255 && height <= 255 && virtual <= 8192;
    const occupied = grid.size;
    const map = valid ? {width, height, map: Array.from({length: virtual}, (_, i) => grid.get(i) ?? -1)} : null;
    const deltas = [];
    for (const [i, a] of points.entries()) {
      if (!byAddress.has(a.address)) continue;
      for (const b of points.slice(i + 1)) {
        const first = byAddress.get(a.address), second = byAddress.get(b.address);
        if (!second) continue;
        deltas.push([second.x - first.x, second.y - first.y, b.physicalX - a.physicalX, b.physicalY - a.physicalY]);
      }
    }
    // Fit a single isotropic pitch without moving, reflecting or stretching an axis.
    const sum = (fn) => deltas.reduce((total, delta) => total + fn(...delta), 0);
    const pitch = sum((x,y,px,py) => x*px + y*py) / sum((x,y) => x*x + y*y);
    const distortion = 100 * Math.sqrt(sum((x,y,px,py) => (pitch*x-px)**2 + (pitch*y-py)**2) /
      sum((x,y,px,py) => px*px + py*py));
    const distances = adjacent.map(([a,b], index) => {
      const first = byAddress.get(a), second = byAddress.get(b);
      return {first:a, second:b, facing:index<sharedCount,
        manhattan:Math.abs(first.x-second.x)+Math.abs(first.y-second.y),
        physical:Math.hypot(points[a].physicalX-points[b].physicalX, points[a].physicalY-points[b].physicalY),
        cells:Math.hypot(first.x-second.x, first.y-second.y)};
    });
    const facingNeighbors=distances.filter(pair=>pair.facing&&pair.manhattan===1).length;
    return {map, width, height, virtual, occupied, empty:virtual-occupied, occupancy:100*occupied/virtual,
      facingNeighbors, sharedCount,
      unique:mappedIds.size, missing, duplicates, collisions, pitch, distortion, distances};
  }

  function compactCells(matrix) {
    return matrix.map.flatMap((address,i) => address < 0 ? [] :
      [{x:i%matrix.width,y:Math.floor(i/matrix.width),address}]);
  }

  function facingCandidate(matrix, pairs, flat) {
    const cells=compactCells(matrix);
    const byAddress=new Map(cells.map(cell=>[cell.address,cell]));
    const index=(x,y)=>y*matrix.width+x;
    const occupied=new Set(cells.map(({x,y})=>index(x,y)));
    const choices=pairs.map(([first,second])=>{
      const a=byAddress.get(first), b=byAddress.get(second);
      const dx=b.x-a.x, dy=b.y-a.y;
      if (Math.abs(dx)+Math.abs(dy)!==2) return [];
      // A compact-lattice seam is two orthogonal steps wide. Move one
      // endpoint into a vacant intermediate cell, preferring the shorter pitch.
      const steps=flat?[[0,Math.sign(dy)],[Math.sign(dx),0]]:[[Math.sign(dx),0],[0,Math.sign(dy)]];
      return steps.filter(([x,y])=>x||y).flatMap(([x,y])=>[
        {address:first,x:a.x+x,y:a.y+y}, {address:second,x:b.x-x,y:b.y-y}
      ]).filter(({x,y})=>!occupied.has(index(x,y)));
    });
    const moves=new Map();
    function reserve(pair, seen) {
      for (const move of choices[pair]) {
        const cell=index(move.x,move.y);
        if (seen.has(cell)) continue;
        seen.add(cell);
        const previous=moves.get(cell);
        if (!previous||reserve(previous.pair,seen)) {
          moves.set(cell,{pair,move});
          return true;
        }
      }
      return false;
    }
    choices.forEach((_,pair)=>reserve(pair,new Set()));
    for (const {move} of moves.values()) Object.assign(byAddress.get(move.address),move);
    return cells;
  }

  function compare(project, panels = H.layout(project)) {
    const points = G.physicalPoints(project, panels);
    const baseline = H.map({...project, aspect:false});
    const corrected = H.map({...project, aspect:true});
    const adjacent = H.edgeAdjacencies(project, panels, baseline).map(({first, second}) => [first.address, second.address]);
    const sharedCount=adjacent.length;
    for (const {address, edge} of points) {
      const panel = Math.floor(address / 6);
      const next = points.slice(panel*6, panel*6+6).find(other => other.edge === H.mod(edge+1));
      adjacent.push([address, next.address]);
    }
    const analyses = new Map();
    for (const [name, matrix] of [['compact', baseline], ['corrected', corrected]]) {
      analyses.set(name, metrics(points, compactCells(matrix), matrix.width, matrix.height, adjacent, sharedCount));
    }
    analyses.set('facing-neighbors',metrics(points,facingCandidate(baseline,adjacent.slice(0,sharedCount),project.flat),
      baseline.width,baseline.height,adjacent,sharedCount));
    const left = Math.min(...points.map(point => point.physicalX));
    const top = Math.min(...points.map(point => point.physicalY));
    for (const pitch of [60, 55, 50, 45, 40]) {
      const cells = points.map(({physicalX, physicalY, address}) => ({
        x:Math.round((physicalX-left)/pitch), y:Math.round((physicalY-top)/pitch), address
      }));
      analyses.set('pitch-' + pitch, metrics(points, cells, Math.max(...cells.map(cell => cell.x))+1,
        Math.max(...cells.map(cell => cell.y))+1, adjacent, sharedCount));
    }
    return analyses;
  }

  const api = {compare};
  if (typeof module === 'undefined') root.HexaMatrix = api;
  else module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
