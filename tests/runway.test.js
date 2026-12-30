import test from 'node:test';
import assert from 'node:assert/strict';
import {Box3} from '../vendor/three.module.js';
import {newRack} from '../rack.js';
import {newRoom,readRoom,roomFile,checkRoom} from '../room.js';
import {newRunway,straights,profile} from '../runway.js';
import {fibreRunway,disposeRunway} from '../render/runway.js';

const racks=new Map([['demo',newRack()]]);
const room={...newRoom('Example'),places:[{id:'demo',x:300,z:1400,turn:1}]};
const runway={...newRunway(room,[]),centre:2500,crossDrops:[1100,3200],sideDrops:[1000,2000]};
const layout={...room,runway};

test('overhead routes stay separate from floor placement and survive both room formats',()=>{
  for (const r of [room,layout]) {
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

test('channel and outlet geometry stays below the ceiling and above hardware',()=>{
  for (const centre of [null,2500]) {
    const model=fibreRunway({...layout,runway:{...runway,centre}});
    const bounds=new Box3().setFromObject(model);
    assert.equal(bounds.max.y,room.height);
    assert.equal(bounds.min.y,runway.base-(centre?profile.waterfall:profile.bracketHeight));
    assert.ok(bounds.min.x>=0 && bounds.max.x<=room.width && bounds.min.z>=0 && bounds.max.z<=room.depth);
    for (const mesh of model.children) assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    disposeRunway(model);
  }
});
