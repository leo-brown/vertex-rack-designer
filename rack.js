import {devices,frameSpec,fullChassis} from './catalog.js';

export const {pitch,limits}=frameSpec;
export const {width:commsWidth,postDepth}=frameSpec.twoPost;

export function setSecondPsu(rack,u,fitted,type) {
  const items = rack.items.map(item=>{
    if (devices[item.type].optionalSocket===undefined || (type && item.type!==type) || (u!==null && item.u!==u)) return item;
    const next = {...item};
    if (fitted) next.secondPsu = true;
    else delete next.secondPsu;
    return next;
  });
  return validate({...rack,items});
}

export function newRack(name = 'Rack 1') {
  return {name,...frameSpec.defaults,items:[]};
}

export const isBay = rack => rack.style==='odf';
export const newBay = name => ({name,style:'odf',...frameSpec.odf.bay,items:[]});
export const isComms = rack => rack.style === 'two-post';
// The mounting origin is the lower edge of usable U1.
export const fixedPlates = r => isComms(r) || !!r.endPlates;
export const baseHeight = rack => isBay(rack) ? frameSpec.odf.baseHeight : fixedPlates(rack) ? 2*pitch : 36;
export const frameHeight = rack => isBay(rack) ? frameSpec.odf.height : baseHeight(rack)+rack.units*pitch+(fixedPlates(rack) ? pitch : 24);

export function growRack(rack,units,at,fill) {
  if (!Number.isInteger(at) || at<1 || at>rack.units+1 || !Number.isInteger(units) || units<=rack.units || units>limits.units[1])
    throw Error('Choose a valid insertion point and height.');
  const extra=units-rack.units;
  const items=rack.items.map(item=>{
    if (item.u<at && item.u+span(item.type)>at) throw Error('Cannot split a device across the new units.');
    return item.u<at ? item : {...item,u:item.u+extra};
  });
  if (fill) for (let i=0;i<extra;i++) items.push({type:frameSpec.filler,u:at+i});
  return {...rack,units,items};
}

export const mountingPlane = rack => isComms(rack) ? postDepth/2 : rack.depth/2 - rack.inset;
export const clearance = rack => isComms(rack) ? null : rack.depth - 2 * rack.inset;
export const footMargin = (rack, device) => rack.depth/2 + mountingPlane(rack) - device.depth;
export const span = type => devices[type].units;
export const usedUnits = rack => rack.items.reduce((total,item)=>total+span(item.type),0);
export const position = (u,units=1) => (u-1+units/2)*pitch;
export const centreY = item => position(item.u,span(item.type));
export const unitRange = item => span(item.type)===1 ? 'U'+item.u : 'U'+(item.u+span(item.type)-1)+'–'+item.u;

// Row-major from the front. null is vacant, an empty string is a fitted unlabelled module.
export function setModule(rack,u,index,label) {
  const item = rack.items.find(item=>item.u===u);
  const device=devices[item?.type];
  if (!device?.module || !Number.isInteger(index) || index<0 || index>=device.module.bays.length)
    throw Error('Invalid module position.');
  const modules = [...(item.modules ?? fullChassis(device))];
  modules[index] = label;
  return validate({...rack,items:rack.items.map(other=>other===item ? {...item,modules} : other)});
}

export function validate(rack) {
  if (!rack || typeof rack.name !== 'string' || !rack.name.trim() || rack.name.length > 80 ||
      !Array.isArray(rack.items)) throw Error('Invalid rack layout.');
  if (rack.endPlates!==undefined && typeof rack.endPlates!=='boolean') throw Error('Invalid frame plates.');
  if (rack.openRear!==undefined && typeof rack.openRear!=='boolean') throw Error('Invalid rear opening.');
  if (isBay(rack) && (rack.endPlates || rack.openRear || Object.entries(frameSpec.odf.bay).some(([k,v])=>rack[k]!==v)))
    throw Error('The distribution frame has fixed bay dimensions.');
  if (rack.style !== 'four-post' && !isComms(rack) && !isBay(rack)) throw Error('Unknown rack style.');
  for (const [key,[min,max]] of Object.entries(limits)) {
    if (!Number.isInteger(rack[key]) || rack[key] < min || rack[key] > max)
      throw Error(`${key} must be between ${min} and ${max}.`);
  }
  if (!isComms(rack) && clearance(rack) < 100) throw Error('Leave at least 100 mm between the mounting rails.');
  const used = new Set();
  for (const item of rack.items) {
    if (typeof item?.type!=='string' || !Object.hasOwn(devices,item.type)) throw Error('Unknown device.');
    const device = devices[item.type];
    if (item.statusLed !== undefined && (!device.status || typeof item.statusLed!=='string' || !Object.hasOwn(device.status.modes,item.statusLed)))
      throw Error('Invalid status LED.');
    if (item.secondPsu !== undefined && (device.optionalSocket===undefined || typeof item.secondPsu!=='boolean'))
      throw Error('Invalid second AC power supply.');
    if (item.modules !== undefined && (!device.module || !Array.isArray(item.modules) ||
        item.modules.length!==device.module.bays.length || item.modules.some(label=>label!==null &&
        (typeof label!=='string' || label.length>device.module.labelLimit))))
      throw Error('Invalid module configuration.');
    if (item.cassettes!==undefined && (device.geometry.kind!=='cassette' || !Array.isArray(item.cassettes) ||
        item.cassettes.length!==device.geometry.levels || item.cassettes.some(value=>value!==null && (typeof value!=='string' || !Object.hasOwn(device.geometry.labels,value)))))
      throw Error('Invalid cassette positions.');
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
  const item = devices[type]?.module ? {type,u,modules:fullChassis(devices[type])} : {type,u};
  if (devices[type]?.geometry.kind==='cassette') item.cassettes=Array(devices[type].geometry.levels).fill(null);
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
  return {name, style, units, width, depth, inset,...(rack.endPlates ? {endPlates:true} : {}),...(rack.openRear ? {openRear:true} : {}),items:items.map(({type,u,label,modules,secondPsu,statusLed,cassettes})=>{
    const item = {type,u};
    if (label) item.label = label;
    if (cassettes) item.cassettes=[...cassettes];
    if (secondPsu) item.secondPsu = true;
    if (statusLed) item.statusLed = statusLed;
    if (devices[type].module) item.modules = modules ? [...modules] : fullChassis(devices[type]);
    return item;
  })};
}
