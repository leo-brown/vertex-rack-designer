import test from 'node:test';
import {frameById} from '../public/js/core/catalog.js';
import assert from 'node:assert/strict';
import {Box3,Raycaster,Vector3} from '../public/vendor/three.module.js';
import {newBay,newRack,validate,insert,readLayout,frameHeight,clearance} from '../public/js/core/rack.js';
import {projectAt,newRoom,footprint,checkRoom,roomFile,readRoom,linkedIds} from '../public/js/core/room.js';
import {equipment,frame,disposeFrame} from '../public/js/render/models.js';
import {distributionFrame} from '../public/js/render/fibre.js';

const odf=frameById('cdr1500');

// Create a two-bay frame with independent rack IDs and a removable centre door.
function sample() {
  const racks=new Map([['a',newBay('Left',odf)],['b',newBay('Right',odf)]]);
  const p={x:0,z:0,turn:0,odf:odf.id,bays:['a','b'],doors:[true,false,true]};
  const room={...newRoom('Example'),places:[p]};
  return {racks,p,room};
}

test('a double ODF rotates as one footprint and reserves clearance for refitted doors',()=>{
  const {racks,room,p}=sample();
  assert.deepEqual(linkedIds(p),['a','b']);
  for (let turn=0;turn<4;turn++) {
    const b=footprint({...p,turn,doors:[false,false,false]},racks);
    assert.deepEqual([b.width,b.depth,b.height],turn%2?[328,1500,2236]:[1500,328,2236]);
  }
  const edge={space:'Access',width:100,depth:100,x:0,z:328,turn:0};
  checkRoom({...room,places:[p,edge]},racks);
  assert.throws(()=>checkRoom({...room,places:[p,{...edge,z:327}]},racks),/overlaps/);
  assert.throws(()=>checkRoom({...room,height:2235},racks),/ceiling/);
});

test('room files resolve both bay names and reject missing or duplicate references',()=>{
  const {racks,p,room}=sample();
  const file=roomFile(room,racks);
  assert.deepEqual(file.room.places[0].bays,['Left','Right']);
  assert.deepEqual(readRoom(file,racks),room);
  assert.deepEqual(readRoom({version:1,room},racks,true),room);
  for(const patch of [{bays:['a','a']},{bays:['a','unknown']},{doors:[false]},{doors:[false,0,false]},{odf:'unknown'}]) {
    assert.throws(()=>checkRoom({...room,places:[{...p,...patch}]},racks));
  }
  assert.throws(()=>checkRoom({...room,places:[{id:'a',x:0,z:0,turn:0}]},racks),/distribution frame/);
  racks.set('a',newRack());
  assert.throws(()=>checkRoom(room,racks),/matching/);
});

test('fixed 47U bay dimensions, 6U and 7U spans and cassette colours survive export',()=>{
  const bay=newBay('Bay',odf);
  assert.equal(frameHeight(bay),2236);
  assert.equal(clearance(bay),264);
  assert.throws(()=>validate({...bay,units:48}),/fixed/);
  for (const [type,u,count] of [['lisaLeft',42,12],['lisaRight',42,12],['lisaRight7',41,15]]) {
    const rack=insert(bay,type,u);
    const slots=rack.items[0].cassettes;
    assert.equal(slots.length,count);
    slots[0]='green';
    slots[1]='white';
    assert.deepEqual(readLayout({version:1,rack}),rack);
    assert.throws(()=>insert(bay,type,u+1),/position/);
    assert.throws(()=>insert(rack,'blank',47),/occupied/);
    const mesh=equipment(type,rack.items[0]);
    assert.notEqual(mesh,equipment(type));
    slots[0]='invalid';
    assert.throws(()=>validate(rack),/cassette/);
    slots.pop();
    assert.throws(()=>validate(rack),/cassette/);
  }
});

test('distribution frame rails, spools and independent doors stay inside the enclosure',t=>{
  globalThis.document={createElement:()=>({getContext:()=>({scale(){},fillText(){}})})};
  t.after(()=>{delete globalThis.document;});
  const bay=frame(newBay('Bay',odf));
  const bounds=new Box3().setFromObject(bay);
  assert.ok(Math.abs(bounds.max.y-bounds.min.y-odf.height)<0.01);
  // A patch through the middle of each bay must not meet an internal wall.
  const opening=new Raycaster(new Vector3(-320,500,50),new Vector3(1,0,0),0,640);
  assert.equal(opening.intersectObject(bay,true).length,0);
  disposeFrame(bay);
  for (const doors of [[false,false,false],[true,false,false],[false,true,false],[false,false,true],[true,true,true]]) {
    const assembly=distributionFrame(odf,doors);
    const box=new Box3().setFromObject(assembly);
    for (const sign of [-1,1]) {
      const ray=new Raycaster(new Vector3(sign*300,500,50),new Vector3(sign,0,0));
      const hit=ray.intersectObject(assembly,true)[0];
      assert.ok(hit && Math.abs(hit.point.x)>odf.width/2-15);
    }
    assert.ok(box.min.x>=-odf.width/2 && box.max.x<=odf.width/2);
    assert.ok(box.min.z>=-odf.depth/2 && box.max.z<=odf.depth/2);
    assert.equal(box.max.z>odf.bay.depth-odf.depth/2,doors.some(Boolean));
    assembly.children.forEach(mesh=>mesh.dispose());
  }
});

test('plan and scene picks follow the bay as the frame rotates, leaving the spools unlinked',()=>{
  const {p}=sample();
  const corners=[[.1,.5],[.5,.9],[.9,.5],[.5,.1]];
  for (const [turn,[x,z]] of corners.entries()) {
    const frame={...p,turn};
    assert.equal(projectAt(frame,x,z),'a');
    assert.equal(projectAt(frame,1-x,1-z),'b');
    assert.equal(projectAt(frame,.5,.5),undefined);
  }
  assert.equal(projectAt({id:'rack'},.5,.5),'rack');
  assert.equal(projectAt({manager:true},.5,.5),undefined);
});

test('bay projects retain the chosen model and reject unknown frame IDs',()=>{
  const rack=newBay('Bay',odf);
  assert.equal(readLayout({version:1,rack}).frameId,odf.id);
  assert.throws(()=>validate({...rack,frameId:'absent'}),/fixed/);
  const {frameId,...byDimensions}=rack;
  assert.equal(frameHeight(validate(byDimensions)),odf.height);
});
