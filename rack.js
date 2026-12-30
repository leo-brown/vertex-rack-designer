export const pitch = 44.45;
export const devices = {
  olt: {
    brand: 'Ubiquiti', model: 'UF-OLT', name: 'UFiber OLT8', type: 'GPON terminal',
    width: 442.4, depth: 285.6, height: 43.7, sockets: [-79.5], socketY: -4,
    source: 'https://dl.ui.com/qsg/UF-OLT/UF-OLT_EN.html'
  },
  router: {
    brand: 'MikroTik', model: 'CCR2216-1G-12XS-2XQ', name: 'CCR2216', type: 'Cloud Core Router',
    width: 443, depth: 367, height: 44, sockets: [173, 110],
    source: 'https://mikrotik.com/product/ccr2216_1g_12xs_2xq'
  },
  ccr2004: {
    brand: 'MikroTik', model: 'CCR2004-16G-2S+', name: 'CCR2004-16G-2S+', type: 'Cloud Core Router',
    width: 443, depth: 210, height: 44, sockets: [170,110], socketY: -2,
    source: 'https://mikrotik.com/product/ccr2004_16g_2splus'
  },
  ccr2004Fibre: {
    brand: 'MikroTik', model: 'CCR2004-1G-12S+2XS', name: 'CCR2004-1G-12S+2XS', type: '12 × SFP+ · 2 × SFP28',
    width: 443, depth: 224, height: 44, sockets: [190,110], socketY: -2,
    source: 'https://mikrotik.com/product/ccr2004_1g_12s_2xs'
  },
  switch: {
    brand: 'MikroTik', model: 'CRS326-24S+2Q+RM', name: 'CRS326-24S+2Q', type: 'Cloud Router Switch',
    width: 443, depth: 200, height: 44, sockets: [190, 106],
    source: 'https://mikrotik.com/product/crs326_24s_2q_rm'
  },
  crs518: {
    brand: 'MikroTik', model: 'CRS518-16XS-2XQ-RM', name: 'CRS518-16XS-2XQ', type: '16 × SFP28 · 2 × QSFP28',
    width: 443, depth: 268, height: 44, sockets: [172,109],
    source: 'https://mikrotik.com/product/crs518_16xs_2xq'
  },
  copperSwitch: {
    brand: 'MikroTik', model: 'CRS326-24G-2S+RM', name: 'CRS326-24G', type: '24 × RJ45 · 2 × SFP+',
    width: 443, depth: 144, height: 44, sockets: [-202], inlet: 'DC jack',
    source: 'https://mikrotik.com/product/CRS326-24G-2SplusRM'
  },
  rs822rp: {
    brand: 'Synology', model: 'RS822RP+', name: 'RS822RP+', type: 'RackStation · 4-bay NAS',
    width: 430.5, depth: 483.6, height: 44, sockets: [194,109], fourPost:true,
    source: 'https://global.download.synology.com/download/Document/Hardware/HIG/RackStation/22-year/RS822RP%2B/enu/RS822RP%2B_HIG_enu.pdf'
  },
  ups: {
    brand: 'Salicru', model: 'SLC-3000-TWIN RT3', name: 'TWIN RT3 UPS', type: '2U · 3 kVA',
    units: 2, width: 438, depth: 600, height: 86, sockets: [-190], inlet: 'IEC C20 input',
    source: 'https://www.salicru.com/catalog-en/slc-3000-twin-rt3.html'
  },
  battery: {
    brand: 'Salicru', model: 'TWIN RT3 EBM · 6B4BT000004', name: 'RT3 battery', type: '2U · Extension module',
    units: 2, width: 438, depth: 600, height: 86, sockets: [183], inlet: 'Battery link',
    source: 'https://www.salicru.com/catalog-en/slc-3000-twin-rt3.html'
  },
  coupler: {
    brand: 'Copper', model: '24-port coupling panel', name: '24-port coupler', type: 'RJ45 feed-through',
    width: 443, depth: 35, height: 44, sockets: []
  },
  ianos: {
    brand: 'HUBER+SUHNER', model: 'IANOS Standard 1U', name: 'IANOS 1U', type: '6 double bays · LC/APC',
    width: 482, depth: 328, height: 44, sockets: [],
    source: 'https://www.hubersuhner.com/en/shop/product/fiber-cable-management/chassis/85102690/ianos-standard-chassis-1u',
    moduleSource: 'https://www.hubersuhner.com/en/shop/product/fiber-cable-management/modules/85247274/ianos-double-ribbon-splice-module-12xsm-lcd-apc-g-657-a2-ns-tia-hs-inkl'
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

export const statusModes = {off:'Off', blue:'Blue · Registered', flashing:'Flashing blue', white:'White'};
export const defaultStatus = 'blue';

const dualOlt = {...devices.olt,sockets:[...devices.olt.sockets,-164]};
export const deviceFor = item => item.type==='olt' && item.secondPsu ? dualOlt : devices[item.type];

export function setOltPower(rack,u,fitted) {
  const items = rack.items.map(item=>{
    if (item.type!=='olt' || (u!==null && item.u!==u)) return item;
    const next = {...item};
    if (fitted) next.secondPsu = true;
    else delete next.secondPsu;
    return next;
  });
  return validate({...rack,items});
}

export function newRack(name = 'Rack 1') {
  return {name, style: 'four-post', units: 42, width: 600, depth: 800, inset: 42, items: []};
}

export const limits = {units:[1,60], width:[500,1200], depth:[200,1500], inset:[0,200]};
// Outside edges of the upright channels, around a 19-inch equipment face.
export const commsWidth = 500;
export const postDepth = 76;
export const isComms = rack => rack.style === 'two-post';
// The mounting origin is the lower edge of usable U1.
export const fixedPlates = r => isComms(r) || !!r.endPlates;
export const baseHeight = rack => fixedPlates(rack) ? 2*pitch : 36;
export const frameHeight = rack => baseHeight(rack)+rack.units*pitch+(fixedPlates(rack) ? pitch : 24);

export function growRack(rack,units,at,fill) {
  if (!Number.isInteger(at) || at<1 || at>rack.units+1 || !Number.isInteger(units) || units<=rack.units || units>limits.units[1])
    throw Error('Choose a valid insertion point and height.');
  const extra=units-rack.units;
  const items=rack.items.map(item=>{
    if (item.u<at && item.u+span(item.type)>at) throw Error('Cannot split a device across the new units.');
    return item.u<at ? item : {...item,u:item.u+extra};
  });
  if (fill) for (let i=0;i<extra;i++) items.push({type:'blank',u:at+i});
  return {...rack,units,items};
}

export const mountingPlane = rack => isComms(rack) ? postDepth/2 : rack.depth/2 - rack.inset;
export const clearance = rack => isComms(rack) ? null : rack.depth - 2 * rack.inset;
export const footMargin = (rack, device) => rack.depth/2 + mountingPlane(rack) - device.depth;
export const span = type => devices[type].units ?? 1;
export const usedUnits = rack => rack.items.reduce((total,item)=>total+span(item.type),0);
export const position = (u,units=1) => (u-1+units/2)*pitch;
export const centreY = item => position(item.u,span(item.type));
export const unitRange = item => span(item.type)===1 ? 'U'+item.u : 'U'+(item.u+span(item.type)-1)+'–'+item.u;

// Row-major from the front. null is vacant, an empty string is a fitted unlabelled module.
export const fullChassis = () => Array(6).fill('');
export const moduleLabelLimit = 16;

export function setModule(rack,u,index,label) {
  const item = rack.items.find(item=>item.u===u);
  if (item?.type!=='ianos' || !Number.isInteger(index) || index<0 || index>=6)
    throw Error('Invalid module position.');
  const modules = [...(item.modules ?? fullChassis())];
  modules[index] = label;
  return validate({...rack,items:rack.items.map(other=>other===item ? {...item,modules} : other)});
}

export function validate(rack) {
  if (!rack || typeof rack.name !== 'string' || !rack.name.trim() || rack.name.length > 80 ||
      !Array.isArray(rack.items)) throw Error('Invalid rack layout.');
  if (rack.endPlates!==undefined && typeof rack.endPlates!=='boolean') throw Error('Invalid frame plates.');
  if (rack.openRear!==undefined && typeof rack.openRear!=='boolean') throw Error('Invalid rear opening.');
  if (rack.style !== 'four-post' && !isComms(rack)) throw Error('Unknown rack style.');
  for (const [key,[min,max]] of Object.entries(limits)) {
    if (!Number.isInteger(rack[key]) || rack[key] < min || rack[key] > max)
      throw Error(`${key} must be between ${min} and ${max}.`);
  }
  if (!isComms(rack) && clearance(rack) < 100) throw Error('Leave at least 100 mm between the mounting rails.');
  const used = new Set();
  for (const item of rack.items) {
    if (!item || !Object.hasOwn(devices, item.type)) throw Error('Unknown device.');
    if (item.statusLed !== undefined && (item.type!=='olt' || typeof item.statusLed!=='string' || !Object.hasOwn(statusModes,item.statusLed)))
      throw Error('Invalid OLT status LED.');
    if (item.secondPsu !== undefined && (item.type!=='olt' || typeof item.secondPsu!=='boolean'))
      throw Error('Invalid second AC power supply.');
    if (item.modules !== undefined && (item.type!=='ianos' || !Array.isArray(item.modules) ||
        item.modules.length!==6 || item.modules.some(label=>label!==null &&
        (typeof label!=='string' || label.length>moduleLabelLimit))))
      throw Error('Invalid IANOS module configuration.');
    if (item.label !== undefined && (typeof item.label !== 'string' || item.label.length > 40))
      throw Error('Device labels can contain up to 40 characters.');
    const size = span(item.type);
    const highest = rack.units-size+1;
    if (highest<1) throw Error(`This device requires ${size}U.`);
    if (!Number.isInteger(item.u) || item.u < 1 || item.u > highest)
      throw Error(`Choose a position between U1 and U${highest}.`);
    for (let u=item.u;u<item.u+size;u++) {
      if (used.has(u)) throw Error(`U${u} is occupied.`);
      used.add(u);
    }
    const device = devices[item.type];
    if (!isComms(rack) && !rack.openRear && device.depth > clearance(rack))
      throw Error(`${device.name} needs ${device.depth} mm between the rails. Increase the depth or reduce the inset.`);
  }
  return rack;
}

export function freeUnit(rack,size=1) {
  for (let u = rack.units-size+1; u > 0; u--) {
    if (!rack.items.some(item => item.u < u+size && item.u+span(item.type) > u)) return u;
  }
  return null;
}

export function insert(rack, type, u) {
  const item = type==='ianos' ? {type,u,modules:fullChassis()} : {type,u};
  return validate({...rack, items: [...rack.items,item]});
}

export function move(rack, from, to) {
  return validate({...rack, items: rack.items.map(item => item.u === from ? {...item, u:to} : item)});
}

export function readLayout(data) {
  if (data?.version !== 1) throw Error('Choose a Vertex Rack Designer layout file.');
  // Layouts saved before the style selector always used four posts.
  const rack = validate({style:'four-post', ...data.rack});
  const {name, style, units, width, depth, inset, items} = rack;
  return {name, style, units, width, depth, inset,...(rack.endPlates ? {endPlates:true} : {}),...(rack.openRear ? {openRear:true} : {}),items:items.map(({type,u,label,modules,secondPsu,statusLed})=>{
    const item = {type,u};
    if (label) item.label = label;
    if (secondPsu) item.secondPsu = true;
    if (statusLed) item.statusLed = statusLed;
    if (type==='ianos') item.modules = modules ? [...modules] : fullChassis();
    return item;
  })};
}
