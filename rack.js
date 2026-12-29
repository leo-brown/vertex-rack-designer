export const pitch = 44.45;
export const devices = {
  olt: {
    brand: 'Ubiquiti', model: 'UF-OLT', name: 'UFiber OLT8', type: 'GPON terminal',
    width: 442.4, depth: 285.6, height: 43.7, sockets: [-79.5],
    source: 'https://dl.ui.com/qsg/UF-OLT/UF-OLT_EN.html'
  },
  router: {
    brand: 'MikroTik', model: 'CCR2216-1G-12XS-2XQ', name: 'CCR2216', type: 'Cloud Core Router',
    width: 443, depth: 367, height: 44, sockets: [173, 110],
    source: 'https://mikrotik.com/product/ccr2216_1g_12xs_2xq'
  },
  switch: {
    brand: 'MikroTik', model: 'CRS326-24S+2Q+RM', name: 'CRS326-24S+2Q', type: 'Cloud Router Switch',
    width: 443, depth: 200, height: 44, sockets: [190, 106],
    source: 'https://mikrotik.com/product/crs326_24s_2q_rm'
  },
  copperSwitch: {
    brand: 'MikroTik', model: 'CRS326-24G-2S+RM', name: 'CRS326-24G', type: '24 × RJ45 · 2 × SFP+',
    width: 443, depth: 144, height: 44, sockets: [-202], inlet: 'DC jack',
    source: 'https://mikrotik.com/product/CRS326-24G-2SplusRM'
  },
  coupler: {
    brand: 'Copper', model: '24-port coupling panel', name: '24-port coupler', type: 'RJ45 feed-through',
    width: 443, depth: 35, height: 44, sockets: []
  },
  fibre: {
    brand: 'Fibre', model: '144F patch panel', name: '144F panel', type: '72 × LC duplex',
    width: 443, depth: 300, height: 44, sockets: []
  },
  fibreApc: {
    brand: 'Fibre', model: '144F LC/APC patch panel', name: '144F LC/APC', type: '72 × LC/APC duplex',
    width: 443, depth: 300, height: 44, sockets: []
  },
  brush: {
    brand: 'Cable management', model: '1U cable passthrough', name: 'Passthrough', type: 'Brush strip · 1U',
    width: 443, depth: 15, height: 44, sockets: []
  },
  blank: {
    brand: 'Rack hardware', model: '1U blanking plate', name: 'Blanking plate', type: 'Solid · 1U',
    width: 443, depth: 2, height: 44, sockets: []
  }
};

export function newRack(name = 'Rack 1') {
  return {name, style: 'four-post', units: 42, width: 600, depth: 800, inset: 42, items: []};
}

export const limits = {units:[1,60], width:[500,1200], depth:[200,1500], inset:[0,200]};
export const postDepth = 76;
export const isComms = rack => rack.style === 'two-post';
export const mountingPlane = rack => isComms(rack) ? postDepth/2 : rack.depth/2 - rack.inset;
export const clearance = rack => isComms(rack) ? null : rack.depth - 2 * rack.inset;
export const footMargin = (rack, device) => rack.depth/2 + mountingPlane(rack) - device.depth;
export const position = u => (u - 0.5) * pitch;

export function validate(rack) {
  if (!rack || typeof rack.name !== 'string' || !rack.name.trim() || rack.name.length > 80 ||
      !Array.isArray(rack.items)) throw Error('Invalid rack layout.');
  if (rack.style !== 'four-post' && !isComms(rack)) throw Error('Unknown rack style.');
  for (const [key,[min,max]] of Object.entries(limits)) {
    if (!Number.isInteger(rack[key]) || rack[key] < min || rack[key] > max)
      throw Error(`${key} must be between ${min} and ${max}.`);
  }
  if (!isComms(rack) && clearance(rack) < 100) throw Error('Leave at least 100 mm between the mounting rails.');
  const used = new Set();
  for (const item of rack.items) {
    if (!item || !Object.hasOwn(devices, item.type)) throw Error('Unknown device.');
    if (item.label !== undefined && (typeof item.label !== 'string' || item.label.length > 40))
      throw Error('Device labels can contain up to 40 characters.');
    if (!Number.isInteger(item.u) || item.u < 1 || item.u > rack.units)
      throw Error(`Choose a position between U1 and U${rack.units}.`);
    if (used.has(item.u)) throw Error(`U${item.u} is occupied.`);
    used.add(item.u);
    const device = devices[item.type];
    if (!isComms(rack) && device.depth > clearance(rack))
      throw Error(`${device.name} needs ${device.depth} mm between the rails. Increase the depth or reduce the inset.`);
  }
  return rack;
}

export function freeUnit(rack) {
  for (let u = rack.units; u > 0; u--) {
    if (!rack.items.some(item => item.u === u)) return u;
  }
  return null;
}

export function insert(rack, type, u) {
  return validate({...rack, items: [...rack.items, {type, u}]});
}

export function move(rack, from, to) {
  return validate({...rack, items: rack.items.map(item => item.u === from ? {...item, u:to} : item)});
}

export function readLayout(data) {
  if (data?.version !== 1) throw Error('Choose a Vertex Rack Designer layout file.');
  // Layouts saved before the style selector always used four posts.
  const rack = validate({style:'four-post', ...data.rack});
  const {name, style, units, width, depth, inset, items} = rack;
  return {name, style, units, width, depth, inset,
    items:items.map(({type,u,label})=>label ? {type,u,label} : {type,u})};
}
