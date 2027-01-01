import {frameSpec,cassettePitch,deviceFor} from './catalog.js';

// The adaptor type controls the sockets. The printed colour is independent.
export function adaptorName(geometry,id) {
  const {termination,offsets}=frameSpec.cassetteAdaptors[id];
  return offsets.length===1 ? termination : offsets.length+' × '+(geometry.pairs*2)+'F '+termination;
}

// Keep the slot centre and the height of each patch row identical in the
// renderer and cable planner. Extra rows occupy their own address banks,
// so changing an adjacent cassette never renumbers a connected fibre.
export function* fittedSlots(device,slots=[]) {
  const {levels,labels}=device.geometry;
  const pitch=cassettePitch(device);
  for (const [slot,id] of slots.entries()) {
    if (!id) continue;
    const y=(slot+.5-levels/2)*pitch;
    const {colour,termination,offsets,fixed}=frameSpec.cassetteAdaptors[id];
    const rows=offsets.map((dy,bank)=>({
      index:slot+levels*bank, y:y+dy,
      suffix:offsets.length===1?'':' · Tray '+String.fromCharCode(65+bank)
    }));
    yield {slot,y,rows,colour,termination,fixed:fixed?termination:undefined,insert:labels[id]};
  }
}

// Patch sockets run front to back on the edge facing the central spools.
export function cassettePair({hand,patchEdge},pair) {
  const sign=hand==='right'?-1:1;
  return {sign,x:sign*patchEdge.offset,z:patchEdge.firstZ-pair*patchEdge.pitch};
}

// The printed range starts on tray A. Each further bank is another 24
// fibres, even though its socket IDs follow every slot in the chassis.
export function trayFibreNumber(port) {
  const range=port.tag?.code?.match(/^F\s*(\d+)\s*[-–]\s*(?:F\s*)?\d+$/i);
  if (!range) return null;
  const bank=Math.floor((port.end.port-1)/(24*deviceFor(port.item).geometry.levels));
  return Number(range[1])+bank*24+port.number-1;
}

export const trayFormats=['remote','code','service','number'];

export function validTrayLabels(tag,rows) {
  return (tag.format===undefined || trayFormats.includes(tag.format)) &&
    (tag.fibres===undefined || (Array.isArray(tag.fibres) && tag.fibres.length===rows*24 &&
      tag.fibres.every(label=>typeof label==='string' && label.length<=64)));
}
