import test from 'node:test';
import assert from 'node:assert/strict';
import {Matrix4} from '../vendor/three.module.js';
import {newRack,mountingPlane,centreY} from '../rack.js';
import {equipment} from '../models.js';
import {roomEquipment} from '../room-view.js';
import {scheduleRender} from '../graphics.js';

test('multiple changes draw the latest state once per animation frame',t=>{
  const frames=[],seen=[];
  const previous=globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame=fn=>frames.push(fn);
  t.after(()=>{
    if (previous) globalThis.requestAnimationFrame=previous;
    else delete globalThis.requestAnimationFrame;
  });
  let current=0;
  const render=scheduleRender(()=>seen.push(current));
  render();
  current++;
  render();
  render();
  assert.equal(frames.length,1);
  frames.shift()();
  current++;
  render();
  frames.shift()();
  assert.deepEqual(seen,[1,2]);
});

test('room batches keep every device transform without modifying the shared model',()=>{
  const items=[1,8,12].map(u=>({type:'blank',u}));
  const rack={...newRack(),items};
  const source=equipment('blank');
  const original=source.children.filter(m=>m.isInstancedMesh);
  const buffers=original.map(m=>m.instanceMatrix.array.slice());
  const batched=roomEquipment(rack);
  const meshes=batched.children.filter(m=>m.isInstancedMesh);
  assert.ok(meshes.length>0 && meshes.length<=original.length);
  for (const mesh of meshes) {
    const ref=original.find(m=>m.geometry===mesh.geometry && m.material===mesh.material);
    assert.equal(mesh.count,ref.count*items.length);
    for (const [index,item] of items.entries()) {
      const offset=new Matrix4().makeTranslation(0,centreY(item),mountingPlane(rack));
      for (let i=0;i<ref.count;i++) {
        const actual=new Matrix4(), expected=new Matrix4();
        ref.getMatrixAt(i,expected);
        mesh.getMatrixAt(index*ref.count+i,actual);
        assert.deepEqual(actual.elements,expected.premultiply(offset).elements.map(Math.fround));
      }
    }
    mesh.dispose();
  }
  original.forEach((m,i)=>assert.deepEqual(m.instanceMatrix.array,buffers[i]));
});
