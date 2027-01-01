import test from 'node:test';
import assert from 'node:assert/strict';
import {Box3,Raycaster,Vector3} from '../public/vendor/three.module.js';
import {newRack,frameHeight} from '../public/js/core/rack.js';
import {newRoom,readRoom,roomFile,checkRoom} from '../public/js/core/room.js';
import {newRunway,straights,profile,supportPositions} from '../public/js/core/runway.js';
import {fibreRunway,disposeRunway} from '../public/js/render/runway.js';

const racks=new Map([['demo',newRack()]]);
const room={...newRoom('Example'),places:[{id:'demo',x:300,z:1400,turn:1}]};
const runway={...newRunway(room,[]),centre:2500,crossDrops:[1100,3200],sideDrops:[1000,2000]};
const layout={...room,runway};

test('overhead routes stay separate from floor placement and survive both room formats',()=>{
  for (const r of [room,layout,{...room,runway:{...runway,supports:true}}]) {
    assert.deepEqual(readRoom(roomFile(r,racks),racks),r);
    assert.deepEqual(readRoom({version:1,room:r},racks,true),r);
  }
  const runs=straights(runway);
  assert.deepEqual(runs.map(s=>s.drops),[[1100],[3200],[1000,2000],[1000,2000]]);
  assert.deepEqual(runs.slice(-2).map(s=>s.sign),[1,-1]);
});

test('runway rejects wall, rack, ceiling and drop conflicts',()=>{
  for (const change of [{width:0},{left:50},{end:5000},{centre:runway.left},{base:1500},{base:2600},
    {sideDrops:[5]},{crossDrops:[2500]},{sideDrops:[1000,1010]},{crossDrops:['50']}]) {
    assert.throws(()=>checkRoom({...room,runway:{...runway,...change}},racks));
  }
  checkRoom({...layout,places:[{...room.places[0],x:2100}],runway:{...runway,base:1700}},racks);
});

test('support struts are opt-in for new and existing rooms',()=>{
  assert.equal(runway.supports,false);
  const legacy={...runway};
  delete legacy.supports;
  const restored=readRoom({version:1,room:{...room,runway:legacy}},racks,true);
  assert.equal(restored.runway.supports,false);
  assert.throws(()=>checkRoom({...layout,runway:{...runway,supports:'false'}},racks),/support/);
  for (const run of straights(runway)) {
    const positions=supportPositions(run);
    assert.ok(positions.length);
    for (const d of run.drops) assert.ok(positions.every(p=>Math.abs(d-p)>profile.dropWidth/2));
  }
});

test('disabled brackets release vertical and side clearance but retain joint clearance',()=>{
  const base=Math.ceil(frameHeight(racks.get('demo')))+profile.jointHeight;
  const low={...runway,base,left:runway.width/2+profile.jointOverhang};
  const places=[{...room.places[0],x:0}];
  checkRoom({...room,places,runway:low},racks);
  assert.throws(()=>checkRoom({...room,places,runway:{...low,supports:true}},racks),/inside/);
  assert.throws(()=>checkRoom({...room,places,runway:{...low,left:300,supports:true}},racks),/clear/);
  assert.throws(()=>checkRoom({...room,places,runway:{...low,base:base-1}},racks),/clear/);
});

test('the spout rolls down into the runway with a clear passage between its lips',()=>{
  const model=fibreRunway(layout);
  model.updateMatrixWorld(true);
  const {base,back,width,crossDrops}=runway;
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0));
  const heights=d=>{
    ray.ray.origin.set(crossDrops[0]+20,base+300,back+width/2-d);
    return ray.intersectObject(model).map(hit=>hit.point.y-base);
  };
  const [roof,inside,floor]=heights(65);
  assert.ok(roof<heights(5)[0]-45);
  assert.ok(inside-floor>30 && floor>45);
  disposeRunway(model);
});

test('channel and outlet geometry stays below the ceiling and above hardware',()=>{
  for (const supports of [false,true]) for (const centre of [null,2500]) {
    const model=fibreRunway({...layout,runway:{...runway,centre,supports}});
    const bounds=new Box3().setFromObject(model);
    assert.equal(bounds.max.y,supports?room.height:runway.base+profile.height+profile.wall+profile.dropRise);
    assert.equal(bounds.min.y,runway.base-(centre?profile.waterfall:supports?profile.bracketHeight:profile.jointHeight));
    assert.ok(bounds.min.x>=0 && bounds.max.x<=room.width && bounds.min.z>=0 && bounds.max.z<=room.depth);
    for (const mesh of model.children) assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    disposeRunway(model);
  }
});
