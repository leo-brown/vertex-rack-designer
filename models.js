import {deviceFor,fullChassis} from './catalog.js';
import {builder} from './render/parts.js';
import {cassette} from './render/fibre.js';
import {network} from './render/network.js';
import {panel,modular} from './render/panels.js';
import {powerUnit,batteryCable} from './render/power.js';
import {storage} from './render/storage.js';

export {frame,disposeFrame,cableManager} from './render/frames.js';
export {setStatusLight} from './render/network.js';
export {trayLabels} from './render/fibre.js';
export {moduleLabels} from './render/panels.js';

const renderers=new Map(Object.entries({
  network,storage,cassette,power:powerUnit,modular,
  brush:panel,blank:panel,coupler:panel,patch:panel
}));
const models=new Map();

// Reuse meshes for identical physical configurations across racks.
export function equipment(type,{modules,secondPsu,cassettes,batteryLead}={}) {
  const device=deviceFor({type,secondPsu});
  if (device.module) modules??=fullChassis(device);
  // User labels and LED state belong to the instance. Cache only physical variants.
  const key=JSON.stringify([type,!!secondPsu,!!batteryLead,cassettes,modules?.map(label=>label!==null)]);
  if (models.has(key)) return models.get(key);
  const draw=renderers.get(device.geometry.kind);
  if (!draw) throw Error('Unknown geometry for '+type);
  const b=builder();
  draw(b,device,modules ?? cassettes);
  if (batteryLead) batteryCable(b,device);
  const model=b.finish();
  models.set(key,model);
  return model;
}
