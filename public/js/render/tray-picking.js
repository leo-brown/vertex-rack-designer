import * as T from '../../vendor/three.module.js';
import {deviceFor,cassettePitch} from '../core/catalog.js';
import {centreY,mountZ} from '../core/mounting.js';

// A room batches the visible chassis into shared meshes. Intersect the ray
// with the cassette face in bay coordinates to retain the real slot address.
export function trayAt(ray,frame,rack,id) {
  const local=ray.clone().applyMatrix4(frame.matrixWorld.clone().invert());
  if (local.direction.z>=0) return;
  for (const item of rack.items) {
    if (!item.cassettes?.some(Boolean)) continue;
    const device=deviceFor(item);
    const distance=(mountZ(rack,item)-13-local.origin.z)/local.direction.z;
    if (distance<0) continue;
    const point=local.at(distance,new T.Vector3());
    if (Math.abs(point.x)>device.width/2) continue;
    const slot=Math.floor((point.y-centreY(item)+device.height/2-5)/cassettePitch(device));
    if (item.cassettes[slot]) return {id,item,slot};
  }
}
