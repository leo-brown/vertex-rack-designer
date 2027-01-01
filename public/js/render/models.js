import * as THREE from '../../vendor/three.module.js';
import {deviceFor,fullChassis} from '../core/catalog.js';
import {builder} from './parts.js';
import {cassette} from './fibre.js';
import {network} from './network.js';
export {fitBreakout} from './breakout.js';
import {breakoutPlate} from './breakout.js';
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
  breakout:breakoutPlate,brush:panel,blank:panel,coupler:panel,patch:panel
}));
const models=new Map();

// Reuse meshes for identical physical configurations across racks.
export function equipment(type,{modules,secondPsu,cassettes,batteryLead,managementCard}={},connected=false) {
  const device=deviceFor({type,secondPsu});
  if (device.module) modules??=fullChassis(device);
  // User labels and LED state belong to the instance. Cache only physical variants.
  const key=JSON.stringify([type,connected,!!secondPsu,!!batteryLead,!!managementCard,cassettes,modules?.map(label=>label!==null)]);
  if (models.has(key)) return models.get(key);
  const draw=renderers.get(device.geometry.kind);
  if (!draw) throw Error('Unknown geometry for '+type);
  const b=builder();
  draw(b,device,modules ?? cassettes,managementCard);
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

// Clear faceplate spans in mm [left, right, centre Y], between the factory
// markings. Keep tape off the vents, screen, controls and status lights.
const nameplateSpace=new Map(Object.entries({
  router:[27,159,2],
  switch:[73,152,0],
  crs518:[89,176,7],
  ccr2004:[45,178,-5],
  ccr2004Fibre:[98,170,-2],
  rb2011:[66,147,-4],
  rb3011:[66,147,-4],
  udmPro:[-181,-77,-11],
  // On UFiber units tape covers the wordmark up to the first PON light.
  olt:[-192,-146,0,1],
  olt4:[-128,-82,0,1]
}));

// Attach to the mounted instance, never the cached chassis or floating callouts.
export function routerNameplate(model,{type,label}) {
  const space=nameplateSpace.get(type);
  if (!space || !label?.trim()) return;
  const [left,right,y,fraction=.4]=space;
  const width=(right-left)*fraction,height=12;
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(width*10);
  canvas.height=height*10;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#b69635';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#ffda56';
  ctx.fillRect(2,2,canvas.width-4,canvas.height-4);
  ctx.fillStyle='#191b20';
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  // Prefer a natural break over squeezing a long hostname into a narrow gap.
  const maxWidth=canvas.width-32,mid=Math.ceil(label.length/2);
  ctx.font=width<36?'bold 64px Arial, sans-serif':'bold 76px Arial, sans-serif';
  if (ctx.measureText(label).width>maxWidth*1.4) {
    const breaks=Array.from(label.matchAll(/[-_ .]/g),m=>m.index+1);
    const split=breaks.sort((a,b)=>Math.abs(a-mid)-Math.abs(b-mid))[0];
    const cut=Math.abs(split-mid)<label.length/4?split:mid;
    ctx.font='bold 48px Arial, sans-serif';
    ctx.fillText(label.slice(0,cut).trim(),canvas.width/2,36,maxWidth);
    ctx.fillText(label.slice(cut).trim(),canvas.width/2,88,maxWidth);
  } else {
    ctx.fillText(label,canvas.width/2,63,maxWidth);
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  const plate=new THREE.Mesh(new THREE.PlaneGeometry(width,height),new THREE.MeshBasicMaterial({map}));
  plate.name='Router nameplate';
  plate.position.set((left+right)/2,y,.4);
  model.add(plate);
}

// Release only the buffers and printed inserts owned by this instance.
export function disposeEquipmentPart(mesh) {
  if (mesh.isInstancedMesh) mesh.dispose();
  if (mesh.userData.fibreEntry) {
    // During tracing the second finish belongs to the cable layer.
    const base=Array.isArray(mesh.material)?mesh.material[0]:mesh.material;
    base.map.dispose();
    mesh.geometry.dispose();
    base.dispose();
    for (const print of mesh.children) {
      print.material.map.dispose();
      print.material.dispose();
      print.geometry.dispose();
    }
  }
  if (mesh.name==='Module labels' || mesh.name==='Router nameplate') {
    mesh.material.map.dispose();
    mesh.material.dispose();
    mesh.geometry.dispose();
  }
}
