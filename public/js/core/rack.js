import {checkClips,shiftClips} from './rail-clips.js';
import {networkLayout,opticalBanks} from './ports.js';
import {validTrayLabels} from './cassettes.js';
import {readCables} from './cables.js';
import {devices,frameSpec,fullChassis,bayModel} from './catalog.js';
import {isBay,isComms,postDepth,span,pitch,clearance,mount,itemAt,sameMount,sideOf,batteryPair,validateMounts} from './mounting.js';
export {isBay,isComms,span,pitch,position,centreY,clearance,mountingPlane,footMargin,freeUnit,commsWidth,postDepth} from './mounting.js';
export const {limits}=frameSpec;
export const fibreNoteLimit=2000;

// Evidence belongs to the physical input socket, even when the patch changes.
export function setFibreNote(rack,item,ports,text) {
  return updateFibreField(rack,item,ports,'fibreNotes',text.trim());
}

const serviceNumber=/^[0-9]{1,16}$/;
export function setFibreService(rack,item,ports,text) {
  const id=text.trim().replace(/^#(?=\d)/,'');
  if (id && !serviceNumber.test(id)) throw Error('Enter a numeric service ID, with or without #.');
  return updateFibreField(rack,item,ports,'fibreServices',id);
}

function updateFibreField(rack,item,ports,field,value) {
  if (!rack.items.includes(item)) throw Error('This panel has changed. Reopen the fibre.');
  const updated={...item},entries={...item[field]};
  for (const port of ports) {
    if (value) entries[port]=value;
    else delete entries[port];
  }
  if (Object.keys(entries).length) updated[field]=entries;
  else delete updated[field];
  return validate({...rack,items:rack.items.map(part=>part===item?updated:part)});
}

// Apply a supply change to one mount or all matching devices.
export function setSecondPsu(rack,location,fitted,type) {
  const items = rack.items.map(item=>{
    if (devices[item.type].optionalSocket===undefined || (type && item.type!==type) || (location!==null && !sameMount(item,location))) return item;
    const next = {...item};
    if (fitted) next.secondPsu = true;
    else delete next.secondPsu;
    return next;
  });
  return validate({...rack,items});
}

// Start an empty rack with the dimensions from the frame catalogue.
export function newRack(name = 'Rack 1') {
  return {name,...frameSpec.defaults,items:[]};
}

// A site's physical ID is independent of the workspace key used by links.
export const rackDetails=rack=>[rack.assetId,rack.location].filter(Boolean).join(' · ');
const rackFields={assetId:80,location:160};

// Keep older layout names intact for portable room references.
export const displayName=rack=>isBay(rack)?rack.name.replace(/ left$/i,' Incoming').replace(/ right$/i,' Outgoing'):rack.name;

// Create a separately editable rack for one fixed distribution bay.
export const newBay = (name,model) => ({name,style:'odf',frameId:model.id,...model.bay,items:[]});
// The mounting origin is the lower edge of usable U1.
export const fixedPlates = r => isComms(r) || !!r.endPlates;
// Measure from the floor to the start of usable mounting space.
export const baseHeight = rack => isBay(rack) ? bayModel(rack).baseHeight : fixedPlates(rack) ? 2*pitch : 36;
// Include fixed hardware above and below the usable units.
export const frameHeight = rack => isBay(rack) ? bayModel(rack).height : baseHeight(rack)+rack.units*pitch+(fixedPlates(rack) ? pitch : 24);

// Store the connection on the battery regardless of which end was selected.
export function setBatteryLead(rack,location,connected) {
  const pair=batteryPair(rack,itemAt(rack,location));
  if (!pair) throw Error('Place the matching UPS directly above or below the battery on the same rails facing the same way.');
  const battery={...pair.battery};
  if (connected) battery.batteryLead=true;
  else delete battery.batteryLead;
  return validate({...rack,items:rack.items.map(item=>item===pair.battery?battery:item)});
}

// A move, removal or inserted gap disconnects the short lead in the same
// undo step. A pair shifted together stays connected.
function disconnectSeparated(rack) {
  const items=rack.items.map(item=>{
    if (!item.batteryLead || batteryPair(rack,item)) return item;
    const copy={...item};
    delete copy.batteryLead;
    return copy;
  });
  return {...rack,items};
}

// Remove one mount and disconnect any lead that has lost its partner.
export function removeDevice(rack,location) {
  return disconnectSeparated({...rack,items:rack.items.filter(item=>!sameMount(item,location))});
}

// Insert units at a boundary while preserving the spacing above it.
export function growRack(rack,units,at,fill) {
  if (!Number.isInteger(at) || at<1 || at>rack.units+1 || !Number.isInteger(units) || units<=rack.units || units>limits.units[1])
    throw Error('Choose a valid insertion point and height.');
  const extra=units-rack.units;
  const items=rack.items.map(item=>{
    if (item.u<at && item.u+span(item.type)>at) throw Error('Cannot split a device across the new units.');
    return item.u<at ? item : {...item,u:item.u+extra};
  });
  if (fill) for (let i=0;i<extra;i++) items.push({type:frameSpec.filler,u:at+i});
  const next={...rack,units,items};
  if (rack.rearClips) next.rearClips=shiftClips(rack.rearClips,at,extra);
  return disconnectSeparated(next);
}

// Sum occupied units across all mounts or one chosen rail pair.
export const usedUnits = (rack,side) => rack.items.reduce((total,item)=>
  total+(!side || sideOf(item)===side ? span(item.type) : 0),0);
// Display a device span with its highest unit first.
export const unitRange = item => span(item.type)===1 ? 'U'+item.u : 'U'+(item.u+span(item.type)-1)+'–'+item.u;

// Row-major from the front. null is vacant, an empty string is a fitted unlabelled module.
export function setModule(rack,location,index,label) {
  const item = itemAt(rack,location);
  const device=devices[item?.type];
  if (!device?.module || !Number.isInteger(index) || index<0 || index>=device.module.bays.length)
    throw Error('Invalid module position.');
  const modules = [...(item.modules ?? fullChassis(device))];
  modules[index] = label;
  return validate({...rack,items:rack.items.map(other=>other===item ? {...item,modules} : other)});
}

// Check frame constraints before validating devices and their interactions.
export function validate(rack) {
  if (!rack || typeof rack.name !== 'string' || !rack.name.trim() || rack.name.length > 80 ||
      !Array.isArray(rack.items)) throw Error('Invalid rack layout.');
  for (const [key,limit] of Object.entries(rackFields)) {
    if (rack[key]!==undefined && (typeof rack[key]!=='string' || rack[key].length>limit))
      throw Error('Invalid rack ID or location.');
  }
  if (rack.endPlates!==undefined && typeof rack.endPlates!=='boolean') throw Error('Invalid frame plates.');
  if (rack.openRear!==undefined && typeof rack.openRear!=='boolean') throw Error('Invalid rear opening.');
  const model=isBay(rack) && bayModel(rack);
  if (isBay(rack) && (!model || rack.endPlates || rack.openRear || Object.entries(model.bay).some(([k,v])=>rack[k]!==v)))
    throw Error('The distribution frame has fixed bay dimensions.');
  if (rack.style !== 'four-post' && !isComms(rack) && !isBay(rack)) throw Error('Unknown rack style.');
  for (const [key,[min,max]] of Object.entries(limits)) {
    if (!Number.isInteger(rack[key]) || rack[key] < min || rack[key] > max)
      throw Error(`${key} must be between ${min} and ${max}.`);
  }
  if (!isComms(rack) && clearance(rack) < 100) throw Error('Leave at least 100 mm between the mounting rails.');
  if (rack.rearFoot!==undefined && (!isComms(rack) || !Number.isInteger(rack.rearFoot) ||
      Math.min(rack.rearFoot,rack.depth-rack.rearFoot)<postDepth/2))
    throw Error('Each two-post foot must extend at least to the edge of the upright.');
  const ids=new Set();
  for (const item of rack.items) {
    validateItem(item,rack.units);
    if (item.deviceId===undefined) continue;
    if (typeof item.deviceId!=='string' || !/^[\w-]{1,100}$/.test(item.deviceId) || ids.has(item.deviceId))
      throw Error('Invalid or duplicate device ID.');
    ids.add(item.deviceId);
  }
  if (rack.cables!==undefined) readCables(rack.cables);
  checkClips(rack);
  validateMounts(rack);
  return rack;
}

// A documented handoff can predate the patch survey. Use bank-qualified
// addresses on switches and leave the port unassigned when only the peer is known.
function fibreAddress(item,g,key) {
  if (item.cassettes || g.cablelink) return (g.cablelink && key==='panel') || /^[1-9]\d{0,3}$/.test(key);
  if (!g.ports) return false;
  return networkLayout(g).some(({name,sockets})=>opticalBanks.includes(name) &&
    (key==='uplink' || sockets.some(({n})=>key===name+' '+n)));
}

// Check model-specific options and ensure the entire device fits vertically.
function validateItem(item,units) {
  if (typeof item?.type!=='string' || !Object.hasOwn(devices,item.type)) throw Error('Unknown device.');
  const device = devices[item.type];
  if (item.railExtension!==undefined && (!Number.isInteger(item.railExtension) ||
      item.railExtension<0 || item.railExtension>300 || device.geometry.kind!=='server'))
    throw Error('Choose a server rail extension between 0 and 300 mm.');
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
  if (item.managementCard!==undefined && (!device.geometry.management || typeof item.managementCard!=='boolean'))
    throw Error('Invalid management card.');
  // A coupler may serve an external device with no rack position in this room.
  const peers=item.externalPeers;
  if (peers!==undefined && (device.geometry.kind!=='coupler' || !peers || typeof peers!=='object' ||
      Array.isArray(peers) || Object.entries(peers).some(([port,name])=>!/^[1-9]\d*$/.test(port) ||
        Number(port)>device.geometry.count || typeof name!=='string' || !name.trim() || name.length>80)))
    throw Error('Invalid external coupler destination.');
  if (item.breakoutEntry!==undefined && (device.geometry.kind!=='breakout' || typeof item.breakoutEntry!=='boolean'))
    throw Error('Invalid breakout entry.');
  const jackets=item.breakoutLabels;
  if (jackets!==undefined && (!item.breakoutEntry || !jackets || typeof jackets!=='object' ||
      Array.isArray(jackets) || Object.entries(jackets).some(([service,mark])=>!service.trim() ||
        service.length>32 || typeof mark!=='string' || !mark.trim() || mark.length>32)))
    throw Error('Invalid breakout jacket markings.');
  if (item.ponStreets!==undefined) {
    const streets=item.ponStreets;
    const pon=device.geometry.ports?.find(bank=>bank.interface==='PON');
    if (!pon || !streets || typeof streets!=='object' || Array.isArray(streets) ||
        Object.entries(streets).some(([port,list])=>!/^[1-9]\d*$/.test(port) || Number(port)>pon.x.length*2 ||
          !Array.isArray(list) || !list.length || list.length>128 ||
          list.some(name=>typeof name!=='string' || !name.trim() || name.length>80)))
      throw Error('Invalid PON street list.');
  }
  if (item.fibreServices!==undefined) {
    const ids=item.fibreServices;
    if (!(item.cassettes || device.geometry.cablelink) || !ids || typeof ids!=='object' || Array.isArray(ids) ||
        Object.entries(ids).some(([key,id])=>key==='panel' || !fibreAddress(item,device.geometry,key) ||
          typeof id!=='string' || !serviceNumber.test(id)))
      throw Error('Invalid fibre service IDs.');
  }
  if (item.fibreNotes!==undefined) {
    const notes=item.fibreNotes;
    if (!notes || typeof notes!=='object' || Array.isArray(notes) ||
        Object.entries(notes).some(([key,value])=>!fibreAddress(item,device.geometry,key) ||
          typeof value!=='string' || value.length>fibreNoteLimit))
      throw Error('Invalid fibre notes.');
  }
  // Tray legends are independent of the fitted fibre adaptors and their polish.
  if (item.trayLabels!==undefined && (!item.cassettes || !Array.isArray(item.trayLabels) ||
      item.trayLabels.length!==item.cassettes.length || item.trayLabels.some((tag,i)=>tag!==null &&
      (!item.cassettes[i] || typeof tag?.code!=='string' || tag.code.length>16 ||
       !validTrayLabels(tag,frameSpec.cassetteAdaptors[item.cassettes[i]].offsets.length) ||
       typeof tag.service!=='string' || tag.service.length>32 ||
       typeof tag.colour!=='string' || !/^#[a-f0-9]{6}$/i.test(tag.colour)))))
    throw Error('Invalid tray labels.');
  if (item.label !== undefined && (typeof item.label !== 'string' || item.label.length > 40))
    throw Error('Device labels can contain up to 40 characters.');
  const size = span(item.type);
  const highest = units-size+1;
  if (highest<1) throw Error(`This device requires ${size}U.`);
  if (!Number.isInteger(item.u) || item.u < 1 || item.u > highest)
    throw Error(`Choose a position between U1 and U${highest}.`);
}

// Initialise the model-specific bay contents before checking the new layout.
export function insert(rack,type,u,side='front',orientation) {
  const item={type,...mount(u,side,orientation)};
  const device=devices[type];
  if (device?.module) item.modules=fullChassis(device);
  if (device?.geometry.kind==='cassette') item.cassettes=Array(device.geometry.levels).fill(null);
  return validate({...rack,items:[...rack.items,item]});
}

// Keep device settings while changing the mounting address.
export function move(rack,from,to,side=sideOf(from),orientation) {
  const target=itemAt(rack,from);
  if (!target) throw Error('Select a mounted device.');
  const {side:previous,orientation:original,...device}=target;
  // A U-only move preserves the fixing face. A different rail defaults
  // to its outside face unless the caller supplied a direction.
  if (orientation===undefined && side===sideOf(target)) orientation=original;
  const moved={...device,...mount(to,side,orientation)};
  return validate(disconnectSeparated({...rack,items:rack.items.map(item=>item===target ? moved : item)}));
}

// Apply legacy defaults and rebuild a rack from a versioned export.
export function readLayout(data) {
  if (data?.version !== 1) throw Error('Choose a Vertex Rack Designer layout file.');
  // Layouts saved before the style selector always used four posts.
  const rack = validate({style:'four-post', ...data.rack});
  const {name, style, units, width, depth, inset, items} = rack;
  const layout={name,style,units,width,depth,inset,items:items.map(copyItem)};
  for (const key of Object.keys(rackFields)) if (rack[key]) layout[key]=rack[key];
  if (isBay(rack) && rack.frameId!==undefined) layout.frameId=rack.frameId;
  if (rack.cables!==undefined) layout.cables=readCables(rack.cables);
  if (rack.endPlates) layout.endPlates=true;
  if (rack.openRear) layout.openRear=true;
  if (rack.rearClips) layout.rearClips=structuredClone(rack.rearClips);
  if (rack.rearFoot!==undefined) layout.rearFoot=rack.rearFoot;
  if (rack.innerOffset!==undefined) layout.innerOffset=rack.innerOffset;
  return layout;
}

// Copy only recognised layout fields. Catalogue dimensions and meshes stay
// in the model files and are never taken from imported projects.
function copyItem({type,u,side,orientation,railExtension,deviceId,label,modules,secondPsu,statusLed,cassettes,trayLabels,fibreNotes,fibreServices,batteryLead,managementCard,externalPeers,ponStreets,breakoutEntry,breakoutLabels}) {
  const item={type,...mount(u,side,orientation)};
  if (railExtension) item.railExtension=railExtension;
  if (deviceId) item.deviceId=deviceId;
  if (label) item.label=label;
  if (cassettes) item.cassettes=[...cassettes];
  if (fibreNotes) item.fibreNotes={...fibreNotes};
  if (fibreServices) item.fibreServices={...fibreServices};
  if (trayLabels) item.trayLabels=trayLabels.map(tag=>tag && ({
    code:tag.code,service:tag.service,colour:tag.colour,
    ...(tag.format && {format:tag.format}),...(tag.fibres && {fibres:[...tag.fibres]})
  }));
  if (secondPsu) item.secondPsu=true;
  if (batteryLead) item.batteryLead=true;
  if (managementCard) item.managementCard=true;
  if (externalPeers) item.externalPeers={...externalPeers};
  if (breakoutEntry) item.breakoutEntry=true;
  if (breakoutLabels) item.breakoutLabels={...breakoutLabels};
  if (ponStreets) item.ponStreets=structuredClone(ponStreets);
  if (statusLed) item.statusLed=statusLed;
  if (devices[type].module) item.modules=modules ? [...modules] : fullChassis(devices[type]);
  return item;
}
