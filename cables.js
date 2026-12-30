import {devices,frameSpec} from './catalog.js';
import {centreY,mountZ,facing} from './mounting.js';

export const fibre=frameSpec.fibre;

// A port stays attached to a physical device when the rack is resized or relabelled.
export const portKey=end=>JSON.stringify([end.rack,end.device,end.port]);

// Rack links use local device IDs. Room links also carry a project reference at each end.
export function readCables(input,resolve) {
  if (!Array.isArray(input)) throw Error('Invalid cable list.');
  const occupied=new Set();
  return input.map(c=>{
    if (c?.type!==fibre.id || !Number.isInteger(c.length) || c.length<=0 ||
        !Array.isArray(c.ends) || c.ends.length!==2) throw Error('Invalid duplex fibre.');
    const ends=c.ends.map(e=>{
      if (typeof e?.device!=='string' || !/^[\w-]{1,100}$/.test(e.device) ||
          !Number.isSafeInteger(e.port) || e.port<1 || (resolve?typeof e.rack!=='string':e.rack!==undefined))
        throw Error('Invalid fibre endpoint.');
      const end={device:e.device,port:e.port};
      if (resolve) end.rack=resolve(e.rack);
      const key=portKey(end);
      if (occupied.has(key)) throw Error('A port can only carry one cable.');
      occupied.add(key);
      return end;
    });
    if (resolve && ends[0].rack===ends[1].rack) throw Error('Connect devices in the same rack from rack view.');
    return {type:c.type,length:c.length,ends};
  });
}

// Read the same connector coordinates used to draw each faceplate.
export function fibrePorts(rack,id) {
  const ports=[];
  for (const item of rack.items) {
    const model=devices[item.type], sign=facing(item);
    for (const bank of model.geometry.ports??[]) {
      if (bank.interface!==fibre.interface) continue;
      for (const [i,x] of bank.x.entries()) {
        const port=i+1;
        const end={device:item.deviceId,port};
        if (id!==undefined) end.rack=id;
        ports.push({end,item,sign,point:[sign*x,centreY(item)+bank.y,mountZ(rack,item)],
          title:(id===undefined?'':rack.name+' · ')+(item.label||model.name)+' · U'+item.u+' · '+bank.speed+' '+port});
      }
    }
  }
  return ports;
}
