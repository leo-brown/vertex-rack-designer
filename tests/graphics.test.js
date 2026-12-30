import test from 'node:test';
import assert from 'node:assert/strict';
import {Matrix4} from '../public/vendor/three.module.js';
import {newRack,mountingPlane,centreY} from '../public/js/core/rack.js';
import {equipment} from '../public/js/render/models.js';
import {roomEquipment,bindRoomPicking} from '../public/js/render/room-view.js';
import {scheduleRender} from '../public/js/render/graphics.js';

test('multiple changes draw the latest state once per animation frame',t=>{
  const frames=[],seen=[];
  const previous=globalThis.requestAnimationFrame;
  // Capture frame requests so the test controls when drawing runs.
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

test('a double-click must hit the same physical tray twice',()=>{
  const canvas=new EventTarget(),opened=[];
  bindRoomPicking(canvas,e=>e.hit,()=>{},(id,tray)=>opened.push({id,tray}));
  const item={};
  function double(slots) {
    for (const slot of slots) {
      const event={button:0,pointerId:1,isPrimary:true,clientX:0,clientY:0,
        hit:{index:0,id:'bay',tray:{id:'bay',item,slot}}};
      canvas.dispatchEvent(Object.assign(new Event('pointerdown'),event));
      canvas.dispatchEvent(Object.assign(new Event('pointerup'),event));
    }
    canvas.dispatchEvent(new Event('dblclick'));
  }
  double([6,7]);
  assert.deepEqual(opened,[]);
  double([6,6]);
  assert.deepEqual(opened,[{id:'bay',tray:{id:'bay',item,slot:6}}]);
});

test('3D double-click opens only two matching rack picks and ignores orbit drags',()=>{
  const canvas=new EventTarget(),selected=[],opened=[];
  bindRoomPicking(canvas,e=>e.hit,i=>selected.push(i),id=>opened.push(id));
  // Simulate a pointer gesture with optional travel before release.
  function click(hit,dx=0) {
    const pointer={pointerId:1,button:0,isPrimary:true,clientX:0,clientY:0};
    canvas.dispatchEvent(Object.assign(new Event('pointerdown'),pointer));
    canvas.dispatchEvent(Object.assign(new Event('pointerup'),pointer,{hit,clientX:dx}));
  }
  // Deliver the browser double-click after both pointer gestures.
  const double=()=>canvas.dispatchEvent(new Event('dblclick'));
  const rack={index:0,id:'demo'},other={index:1,id:'second'},space={index:2};
  click(rack);
  assert.deepEqual(selected,[0]);
  assert.deepEqual(opened,[]);
  click(rack);
  double();
  assert.deepEqual(opened,['demo']);
  click(rack); click(other); double();
  click(space); click(space); double();
  click(rack); click(undefined); double();
  click(rack); click(rack,30); double();
  assert.deepEqual(opened,['demo']);
  assert.deepEqual(selected,[0,0,0,1,2,2,0,0]);
});
