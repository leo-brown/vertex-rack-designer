import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Vector3} from '../public/vendor/three.module.js';
import {devices,frameById} from '../public/js/core/catalog.js';
import {newRack,newBay,insert,move,growRack,validate,readLayout,setModule,setSecondPsu,usedUnits} from '../public/js/core/rack.js';
import {connectionPorts} from '../public/js/core/ports.js';
import {railSides,freeUnit,itemAt,deviceGap,placeModel,projections} from '../public/js/core/mounting.js';
import {newRoom,projectionWarnings} from '../public/js/core/room.js';
import {parsePage,fragment} from '../public/js/navigation.js';
import {validateWorkspace} from '../public/js/workspace.js';

const odf=frameById('cdr1500');

const rack={...newRack(),depth:350,inset:0};
const sides=['front','front-inner','rear-inner','rear'];
const all=sides.reduce((r,side)=>insert(r,'coupler',4,side),rack);

test('four rail pairs share one U and retain their identity on save, move and resize',()=>{
  assert.deepEqual(railSides(rack),sides);
  assert.deepEqual(all.items[0],{u:4,type:'coupler'});
  const data={racks:[all],rackIds:['demo'],rooms:[]};
  assert.deepEqual(validateWorkspace(JSON.parse(JSON.stringify(data))),data);
  const moved=move(all,all.items[2],2,'front');
  assert.deepEqual(moved.items[2],{u:2,type:'coupler'});
  assert.equal(usedUnits(moved,'front'),2);
  assert.equal(usedUnits(moved,'rear-inner'),0);
  const grown=growRack(all,44,4,true);
  for (const side of sides) {
    assert.equal(itemAt(grown,{u:6,side}).type,'coupler');
    assert.throws(()=>insert(all,'blank',4,side),/occupied/);
    const page=parsePage(fragment('rack','demo','face',{side,u:4}));
    assert.equal(itemAt(all,page),all.items[sides.indexOf(side)]);
  }
  assert.equal(itemAt(all,parsePage('#rack/demo/rear?u=4')),all.items[0]);
});

test('all four transforms agree on chassis depth, orientation and inlet handedness',()=>{
  const models=all.items.map(item=>placeModel(new Group(),all,item));
  assert.deepEqual(models.map(o=>o.position.z),[175,100,-100,-175]);
  const points=models.map(o=>o.localToWorld(new Vector3(10,0,-35)));
  assert.deepEqual(points.map(p=>Math.round(p.x)),[10,10,-10,-10]);
  assert.deepEqual(points.map(p=>Math.round(p.z)),[140,65,-65,-140]);
  assert.deepEqual(all.items.map(item=>deviceGap(all,item)),[40,130,130,40]);
});

test('intersections on the same or opposite ends block moves and automatic placement',()=>{
  const top=insert(rack,'copperSwitch',42,'front-inner');
  assert.throws(()=>insert(top,'switch',42,'rear'),/overlap/);
  assert.throws(()=>insert(top,'switch',42,'front'),/overlap/);
  assert.equal(freeUnit(top,1,'rear',devices.switch.depth),41);
  assert.equal(freeUnit(top,1,'rear',devices.coupler.depth),42);
  const exact=insert(insert({...rack,depth:344},'switch',2),'copperSwitch',2,'rear');
  assert.equal(deviceGap(exact,exact.items[0]),0);
  assert.throws(()=>validate({...exact,depth:343,openRear:true}),/overlap/);
  assert.throws(()=>move(exact,2,2,'front-inner'),/overlap/);
  assert.throws(()=>insert(rack,'olt',2,'rear-inner'),/285.6/);
  assert.equal(freeUnit(rack,1,'rear-inner',devices.olt.depth),null);
  const pair=insert(newRack(),'ups',41,'rear');
  assert.throws(()=>insert(pair,'router',42),/overlap/);
  assert.equal(freeUnit(pair,2,'front',devices.ups.depth),39);
});

test('invalid rail changes are rejected without remapping hardware',()=>{
  const bay=newBay('Bay',odf);
  assert.deepEqual(railSides(bay),['front']);
  assert.throws(()=>insert(bay,'blank',1,'rear'),/unavailable/);
  for (const side of [null,'unknown',42]) assert.throws(()=>insert(rack,'blank',1,side),/unavailable/);
  assert.throws(()=>validate({...all,innerOffset:0}),/unavailable/);
  for (const innerOffset of [null,-1,2,180,1.5]) assert.throws(()=>validate({...all,innerOffset}),/Inner rails/);
  assert.deepEqual(railSides({...rack,depth:200,inset:50}),['front','rear']);
  const adjusted={...all,innerOffset:60};
  assert.deepEqual(readLayout({version:1,rack:adjusted}),adjusted);
});

test('labels and optional power supplies change only on the chosen rail pair',()=>{
  // Place identical devices at the same height on opposite rails.
  const pair=type=>insert(insert(newRack(),type,2),type,2,'rear');
  const rear={u:2,side:'rear'};
  const labelled=setModule(pair('ianos'),rear,0,'Test');
  assert.deepEqual(labelled.items.map(i=>i.modules[0]),['','Test']);
  const dual=setSecondPsu(pair('olt'),rear,true);
  assert.deepEqual(dual.items.map(i=>!!i.secondPsu),[false,true]);
});

test('rear-mounted overhang projects towards the front in every room orientation',()=>{
  const r=insert({...rack,openRear:true},'router',1,'rear');
  assert.deepEqual(projections(r),{front:17,rear:0});
  for (const [turn,x,z] of [[0,0,3650],[1,4650,0],[2,0,0],[3,0,0]]) {
    const room={...newRoom(),places:[{id:'test',x,z,turn}]};
    assert.match(projectionWarnings(room,new Map([['test',r]]))[0],/wall/);
  }
});

test('turning a device around uses the other surface of its own strip and mirrors the ports',()=>{
  for (const [i,side] of sides.entries()) {
    const r=insert({...rack,openRear:true},'coupler',4,side);
    const orientation=i<2?'rear':'front';
    const flipped=move(r,r.items[0],4,side,orientation);
    const item=itemAt(flipped,{u:4,side});
    const model=placeModel(new Group(),flipped,item);
    assert.equal(model.position.z,[171,96,-96,-171][i]);
    const [before]=connectionPorts(r),[after]=connectionPorts(flipped);
    assert.equal(after.sign,-before.sign);
    assert.equal(after.point[0],-before.point[0]);
    assert.equal(after.point[2],model.position.z);
    assert.equal(move(flipped,item,5).items[0].orientation,orientation);
    assert.deepEqual(move(flipped,item,4,side,i<2?'front':'rear'),r);
    assert.throws(()=>insert(flipped,'blank',4,side),/occupied/);
    const data={racks:[flipped],rackIds:['test'],rooms:[]};
    assert.deepEqual(validateWorkspace(JSON.parse(JSON.stringify(data))),data);
  }
});

test('inward-facing PDUs need enough space towards the outside of the frame',()=>{
  const outer=insert(rack,'coupler',42);
  assert.equal(freeUnit(outer,1,'front-inner',65,65,'rear'),41);
  assert.equal(freeUnit(outer,1,'front-inner',65),42);
  assert.throws(()=>insert(outer,'pduC19',42,'front-inner','rear'),/overlap/);
  assert.throws(()=>insert(rack,'router',1,'rear-inner','front'),/overhang/);
  const open=insert({...rack,openRear:true},'router',1,'rear-inner','front');
  assert.deepEqual(projections(open),{front:0,rear:288});
  for (const orientation of [null,'left',false,0])
    assert.throws(()=>insert(rack,'blank',1,'front',orientation),/orientation/);
  assert.throws(()=>insert(newBay('Bay',odf),'blank',1,'front','rear'),/face front/);
});

test('rear-facing equipment on two posts projects towards the front foot',()=>{
  const frame={...rack,style:'two-post',depth:560,rearFoot:350,width:500};
  const rear=insert(frame,'router',2,'rear');
  assert.equal(placeModel(new Group(),rear,rear.items[0]).position.z,-38);
  assert.deepEqual(projections(rear),{front:119,rear:0});
  assert.deepEqual(projections(move(rear,{u:2,side:'rear'},2,'front','front')),{front:0,rear:0});
});

test('two-post front and rear share height only when the chassis clear each other',()=>{
  const frame={...rack,style:'two-post',width:500,depth:560};
  assert.deepEqual(railSides(frame),['front','rear']);
  assert.throws(()=>insert(frame,'blank',1,'rear-inner'),/unavailable/);
  const front=insert(frame,'blank',frame.units);
  assert.equal(freeUnit(front,1,'rear',devices.blank.depth),frame.units);
  const both=insert(front,'blank',frame.units,'rear');
  assert.deepEqual(readLayout({version:1,rack:both}),both);
  for (const side of railSides(frame)) assert.equal(usedUnits(both,side),1);
  assert.throws(()=>insert(front,'router',frame.units,'rear'),/overlap/);
  const reversed=insert(frame,'router',2,'front','rear');
  assert.ok(placeModel(new Group(),reversed,reversed.items[0]).position.z>0);
});
