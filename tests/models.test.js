import test from 'node:test';
import assert from 'node:assert/strict';
import {Raycaster, Vector3} from '../vendor/three.module.js';
import {frame, equipment, disposeFrame} from '../models.js';
import {deviceFor,newRack,position,mountingPlane} from '../rack.js';

// The rail number texture is incidental to the geometry being tested.
function testFrame(rack) {
  globalThis.document = {createElement:()=>({getContext:()=>({scale(){},fillText(){}})})};
  try { return frame(rack); }
  finally { delete globalThis.document; }
}

function hit(object,x,y,side=1) {
  const ray = new Raycaster(new Vector3(x,y,side*700),new Vector3(0,0,-side));
  return ray.intersectObject(object)[0]?.point.z;
}

for (const style of ['two-post','four-post']) {
  test(style+' mounting holes pass through the flanges on both faces',()=>{
    const rack = {...newRack(),style,units:3};
    const model = testFrame(rack);
    model.updateMatrixWorld(true);
    for (const side of [-1,1]) for (const end of [-1,1]) {
      for (const dy of [-15.875,0,15.875]) {
        const x = side*232.55, y = position(2)+dy;
        assert.equal(hit(model,x,y,end),undefined);
        assert.equal(hit(model,x+2,y+2,end),undefined);
        assert.ok(Math.abs(hit(model,x+3,y+3,end)-end*mountingPlane(rack))<0.01);
      }
    }
    disposeFrame(model);
  });
}

test('mounting washers have equal horizontal and vertical radii',()=>{
  const model = equipment('blank');
  model.updateMatrixWorld(true);
  for (const [dx,dy] of [[5,0],[0,5],[-5,0],[0,-5]]) {
    assert.ok(Math.abs(hit(model,232.55+dx,15.875+dy)-2.6)<0.01);
  }
});

test('OLT rear sockets match the fitted modules and have separate indices',()=>{
  globalThis.document = {createElement:()=>({getContext:()=>({scale(){},translate(){},fillText(){}})})};
  try {
    for (const secondPsu of [true,false,true]) {
      const item = {type:'olt',secondPsu};
      const model = equipment(item.type,item);
      const sockets = model.children.filter(mesh=>mesh.name==='IEC C14');
      assert.deepEqual(sockets.map(mesh=>mesh.position.x),deviceFor(item).sockets);
      assert.deepEqual(sockets.map(mesh=>mesh.userData.socket),secondPsu?[0,1]:[0]);
    }
  } finally { delete globalThis.document; }
});
