import {deviceFor,fullChassis} from './catalog.js';
import {builder} from './render/parts.js';
import {cassette} from './render/fibre.js';
import {network} from './render/network.js';
import {panel,modular} from './render/panels.js';
import {powerUnit} from './render/power.js';
import {storage} from './render/storage.js';

export {frame,disposeFrame,cableManager} from './render/frames.js';
export {setStatusLight} from './render/network.js';
export {moduleLabels} from './render/panels.js';

const renderers=new Map(Object.entries({
  network,storage,cassette,power:powerUnit,modular,
  brush:panel,blank:panel,coupler:panel,patch:panel
}));
const models=new Map();

export function equipment(type,{modules,secondPsu,cassettes}={}) {
  const device=deviceFor({type,secondPsu});
  if (device.module) modules??=fullChassis(device);
  // User labels and LED state belong to the instance. Cache only physical variants.
  const key=JSON.stringify([type,!!secondPsu,cassettes,modules?.map(label=>label!==null)]);
  if (models.has(key)) return models.get(key);
  const draw=renderers.get(device.geometry.kind);
  if (!draw) throw Error('Unknown geometry for '+type);
  const b=builder();
  draw(b,device,modules ?? cassettes);
  const model=b.finish();
  models.set(key,model);
  return model;
}
