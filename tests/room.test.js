import test from 'node:test';
import assert from 'node:assert/strict';
import {newRack,frameHeight,baseHeight,pitch,validate,growRack,readLayout} from '../rack.js';
import {newRoom,footprint,checkRoom,firstFree,projectionWarnings,roomFile,readRoom} from '../room.js';

const racks=new Map([['a',newRack('First')],['b',{...newRack('Second'),style:'two-post'}]]);
const first={id:'a',turn:1,x:0,z:0};
const space={space:'Clearance',x:800,z:0,width:400,depth:500,turn:0};
const layout={...newRoom('Lab'),places:[first,space]};

test('rotation swaps the rack footprint and allows touching edges',()=>{
  const b=footprint(first,racks);
  assert.deepEqual([b.width,b.depth],[800,600]);
  assert.equal(checkRoom(layout,racks),layout);
  const next=firstFree(layout,racks,{id:'b',turn:3});
  assert.deepEqual([next.x,next.z],[1200,0]);
  assert.throws(()=>checkRoom({...layout,places:[first,{...space,x:799}]},racks),/overlaps/);
  assert.throws(()=>checkRoom({...layout,places:[first,{...first,x:900}]},racks),/once/);
  assert.throws(()=>checkRoom({...layout,width:1100},racks),/outside/);
  assert.throws(()=>checkRoom({...layout,height:1500},racks),/taller/);
});

test('export uses project names and a local link follows a renamed project',()=>{
  const file=roomFile(layout,racks);
  assert.equal(file.room.places[0].rack,'First');
  assert.equal(file.room.places[0].id,undefined);
  assert.deepEqual(readRoom(file,racks),layout);
  const renamed=new Map([['a',newRack('Changed')]]);
  assert.throws(()=>readRoom(file,renamed),/Expected/);
  assert.deepEqual(readRoom({version:1,room:layout},renamed,true),layout);
  assert.throws(()=>readRoom(file,new Map([...racks,['c',newRack('First')]])),/Expected/);
});

test('overhanging chassis warn at walls in each orientation',()=>{
  const map=new Map([['a',{...newRack(),depth:350,inset:0,openRear:true,items:[{type:'ups',u:1}]}]]);
  for(const [turn,x,z] of [[0,0,0],[1,0,0],[2,0,3650],[3,4650,0]]) {
    const room={...layout,places:[{...first,x,z,turn}]};
    checkRoom(room,map);
    assert.match(projectionWarnings(room,map)[0],/wall/);
  }
});

test('fixed plates are outside usable space in either rack style',()=>{
  for(const config of [{style:'two-post'},{endPlates:true}]) {
    const rack=readLayout({version:1,rack:{...newRack(),...config}});
    assert.equal(baseHeight(rack),2*pitch);
    assert.ok(Math.abs(frameHeight(rack)-(rack.units+3)*pitch)<0.001);
  }
});

test('growing a populated rack keeps both ends anchored and preserves metadata',()=>{
  const r={...newRack(),items:[{type:'ups',u:1},{type:'olt',u:42,label:'Edge',secondPsu:true}]};
  const next=validate(growRack(r,45,3,true));
  assert.deepEqual(next.items.map(item=>item.u),[1,45,3,4,5]);
  assert.deepEqual(next.items[1],{...r.items[1],u:45});
  assert.equal(r.items[1].u,42);
  assert.throws(()=>growRack(r,45,2,false),/split/);
  assert.equal(growRack(r,45,1,false).items[0].u,4);
});
