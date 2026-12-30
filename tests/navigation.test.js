import test from 'node:test';
import assert from 'node:assert/strict';
import {tuneNavigation} from '../public/js/render/graphics.js';
import {fragment,parsePage,cameraMemory} from '../public/js/navigation.js';
import {EventDispatcher,Vector3} from '../public/vendor/three.module.js';

test('room and rack fragments preserve pane, selection, display settings and return path',()=>{
  const room=fragment('room',2,'plan',{place:3,grid:0,labels:0,full:1});
  assert.deepEqual(parsePage(room),{kind:'room',id:2,mode:'plan',place:3,grid:false,labels:false,full:true});
  const rack=fragment('rack','test','detail',{u:8,socket:0,room:2,from:'aisle',style:'wireframe'});
  assert.deepEqual(parsePage(rack),{kind:'rack',id:'test',mode:'detail',u:8,socket:0,room:2,from:'aisle',
    grid:true,style:'wireframe',roomGrid:true,roomLabels:true,full:false,library:null});
  assert.equal(parsePage('#room/1/invalid').mode,'orbit');
  assert.equal(parsePage(fragment('room',2,'connections')).mode,'connections');
  assert.equal(parsePage('#rack/abc/iso').socket,null);
  assert.equal(parsePage('#room/0').kind,'projects');
  assert.equal(parsePage('#projects').kind,'projects');
});

test('camera restores the target and distance per pane and Fit clears only that pane',t=>{
  const saved=new Map();
  const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  const previousStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  // Supply a configurable browser global for the camera test.
  const stub=(name,value)=>Object.defineProperty(globalThis,name,{value,configurable:true});
  stub('window',{addEventListener(){}});
  stub('localStorage',{getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)});
  t.after(()=>{
    for (const [name,desc] of [['window',previousWindow],['localStorage',previousStorage]]) {
      if (desc) Object.defineProperty(globalThis,name,desc);
      else delete globalThis[name];
    }
  });
  const camera={position:new Vector3()};
  const orbit=Object.assign(new EventDispatcher(),{target:new Vector3(),update(){}});
  const memory=cameraMemory(camera,orbit,()=>{});
  memory.restore('example/orbit');
  orbit.dispatchEvent({type:'start'});
  camera.position.set(40,20,90);
  orbit.target.set(15,8,2);
  orbit.dispatchEvent({type:'change'});
  orbit.dispatchEvent({type:'end'});
  camera.position.setScalar(0);
  orbit.target.setScalar(0);
  memory.restore('example/aisle');
  assert.equal(memory.moved,false);
  memory.reset();
  memory.restore('example/orbit');
  assert.deepEqual(camera.position.toArray(),[40,20,90]);
  assert.deepEqual(orbit.target.toArray(),[15,8,2]);
  memory.reset();
  memory.restore('example/orbit');
  assert.equal(memory.moved,false);
});

test('close views ease the pan and zoom slowdown and wide views regain normal speed',()=>{
  let distance=3500;
  const orbit=Object.assign(new EventDispatcher(),{getDistance:()=>distance,maxDistance:9000});
  tuneNavigation(orbit);
  assert.deepEqual([orbit.panSpeed,orbit.zoomSpeed],[1,1]);
  const moveTo=mm=>{
    distance=mm;
    orbit.dispatchEvent({type:'change'});
    return [orbit.panSpeed,orbit.zoomSpeed];
  };
  const middle=moveTo(1050),near=moveTo(90);
  assert.ok(middle.every((v,i)=>1<v && v<near[i]));
  assert.deepEqual(near,[1.45,1.2]);
  assert.deepEqual(moveTo(5000),[1,1]);
  assert.deepEqual([orbit.minDistance,orbit.maxDistance],[90,9000]);
});
