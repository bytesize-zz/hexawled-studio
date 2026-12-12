(function (root) {
  'use strict';
  const steps = ['connect', 'layout', 'apply', 'finish'];
  const tools = ['patterns', 'matrix', 'controller'];

  function route(hash, complete) {
    const [area, requested] = hash.replace(/^#/, '').split('/');
    const detail = area === 'setup' && ['identify', 'confirm'].includes(requested) ? 'apply' : requested;
    if (area === 'advanced') return {area, detail: tools.includes(detail) ? detail : tools[0]};
    if (area === 'validation') return {area, detail: ''};
    return {area:'setup', detail:steps.includes(detail) && (detail !== 'finish' || complete) ? detail : steps[0]};
  }

  function projectKey(project) {
    const {ip, input, links, zoneOffset, direction, flat, aspect} = project;
    return JSON.stringify([ip, input, links, zoneOffset, direction, flat, aspect]);
  }

  function create() {
    return {panel:0, finished:null, observations:new Map()};
  }

  const api = {route, projectKey, create};
  if (typeof module === 'undefined') root.HexaNavigation = api;
  else module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
