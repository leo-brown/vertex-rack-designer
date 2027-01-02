import test from 'node:test';
import assert from 'node:assert/strict';
import {tuneNavigation,focusZoom} from '../public/js/render/graphics.js';
import {demoLinkId,fragment,parsePage,cameraMemory} from '../public/js/navigation.js';
import {EventDispatcher,Vector3,PerspectiveCamera,Raycaster,BoxGeometry,Mesh,Group} from '../public/vendor/three.module.js';

test('shared demo links survive chat formatting without accepting partial or ambiguous IDs',()=>{
  const id='01234567-89ab-4cde-8abc-0123456789ab';
  for (const suffix of ['', '*', '**', '%2A', ').', '”', '%20']) {
    const url=new URL('https://example.org/?demo#'+id+suffix);
    assert.equal(demoLinkId(url.hash),id);
  }
  assert.equal(demoLinkId('#'+id.toUpperCase()),id);
  for (const hash of ['', '#', '#'+id.slice(1), '#'+id+'f', '#'+id+'/'+id, '#'+id+'%ZZ', '#room/1/plan'])
    assert.equal(demoLinkId(hash),null);
});

test('room and rack fragments preserve pane, selection, display settings and return path',()=>{
  const room=fragment('room',2,'plan',{place:3,grid:0,labels:0,full:1});
  assert.deepEqual(parsePage(room),{kind:'room',id:2,mode:'plan',place:3,grid:false,labels:false,full:true});
  const rack=fragment('rack','test','detail',{u:8,socket:0,room:2,from:'aisle',style:'wireframe'});
  assert.deepEqual(parsePage(rack),{kind:'rack',id:'test',mode:'detail',u:8,socket:0,room:2,from:'aisle',
    grid:true,style:'wireframe',roomGrid:true,roomLabels:true,full:false,library:null});
  assert.equal(parsePage('#room/1/invalid').mode,'orbit');
  assert.equal(parsePage(fragment('room',2,'connections')).mode,'connections');
  for (const mode of ['fibres','metro']) assert.equal(parsePage(fragment('room',2,mode)).mode,mode);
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
  const middle=moveTo(1050),near=moveTo(8);
  assert.ok(middle.every((v,i)=>1<v && v<near[i]));
  assert.deepEqual(near,[1.45,1.2]);
  assert.deepEqual(moveTo(5000),[1,1]);
  assert.deepEqual([orbit.minDistance,orbit.maxDistance],[8,9000]);
  assert.equal(orbit.zoomToCursor,true);
});

test('zoom follows visible equipment beyond the old pivot without rotating or moving the camera',()=>{
  const handlers={};
  const canvas={
    getBoundingClientRect:()=>({left:10,top:20,width:200,height:200}),
    addEventListener:(type,handler)=>{handlers[type]=handler;}
  };
  const camera=new PerspectiveCamera(90,1,1,40000);
  camera.position.z=1000;
  const orbit={object:camera,domElement:canvas,target:new Vector3(0,0,500),
    enabled:true,enableZoom:true,minDistance:8,maxDistance:2000};
  const face=new Mesh(new BoxGeometry(100,100,20));
  face.position.set(500,0,-10);
  const hidden=new Group();
  hidden.visible=false;
  hidden.add(new Mesh(new BoxGeometry(2000,2000,50)));
  hidden.position.z=800;
  for (const object of [face,hidden]) object.updateMatrixWorld();
  focusZoom(orbit,new Raycaster(),()=>[face,hidden,null]);
  const wheel=(deltaY,timeStamp)=>handlers.wheel({clientX:160,clientY:120,deltaY,timeStamp});
  wheel(1,0);
  assert.equal(orbit.target.z,500);
  wheel(-1,10);
  assert.deepEqual(camera.position.toArray(),[0,0,1000]);
  assert.ok(orbit.target.distanceTo(new Vector3(0,0,1000-Math.hypot(500,1000)))<1e-6);
  orbit.target.z=500;
  wheel(-1,20);
  assert.equal(orbit.target.z,500); // No second pick during the same burst.
  handlers.touchstart({touches:[{clientX:140,clientY:100},{clientX:180,clientY:140}]});
  assert.ok(orbit.target.z<0);
  orbit.maxDistance=800;
  wheel(-1,300);
  assert.equal(orbit.target.z,200);
  face.visible=false;
  wheel(-1,600);
  assert.equal(orbit.target.z,200); // Preserve the pivot over empty space.
});
