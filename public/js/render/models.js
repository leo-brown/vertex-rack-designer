import {deviceFor,fullChassis} from '../core/catalog.js';
import {builder} from './parts.js';
import {cassette} from './fibre.js';
import {network} from './network.js';
import {panel,modular} from './panels.js';
import {powerUnit,batteryCable} from './power.js';
import {pdu,captiveLead} from './pdu.js';
import {storage} from './storage.js';

export {frame,disposeFrame,cableManager} from './frames.js';
export {setStatusLight} from './network.js';
export {trayLabels} from './fibre.js';
export {moduleLabels} from './panels.js';

const renderers=new Map(Object.entries({
  network,storage,cassette,power:powerUnit,pdu,modular,
  brush:panel,blank:panel,coupler:panel,patch:panel
}));
const models=new Map();

// Reuse meshes for identical physical configurations across racks.
export function equipment(type,{modules,secondPsu,cassettes,batteryLead}={},connected=false) {
  const device=deviceFor({type,secondPsu});
  if (device.module) modules??=fullChassis(device);
  // User labels and LED state belong to the instance. Cache only physical variants.
  const key=JSON.stringify([type,connected,!!secondPsu,!!batteryLead,cassettes,modules?.map(label=>label!==null)]);
  if (models.has(key)) return models.get(key);
  const draw=renderers.get(device.geometry.kind);
  if (!draw) throw Error('Unknown geometry for '+type);
  const b=builder();
  draw(b,device,modules ?? cassettes);
  const model=b.finish();
  // Batch fixed power accessories separately from their chassis. Once a
  // PDU is plugged in, the routed cable supplies the lead and plug.
  if (batteryLead || (device.geometry.lead && !connected)) {
    const lead=builder();
    if (batteryLead) batteryCable(lead,device);
    else captiveLead(lead,device);
    for (const part of [...lead.finish().children]) {
      part.userData.powerLead=true;
      model.add(part);
    }
  }
  models.set(key,model);
  return model;
}
