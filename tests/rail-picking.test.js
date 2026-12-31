import test from 'node:test';
import assert from 'node:assert/strict';
import {Ray,Vector3} from '../public/vendor/three.module.js';
import {frameById} from '../public/js/core/catalog.js';
import {insert,newRack,newBay,pitch,position} from '../public/js/core/rack.js';
import {pickRail} from '../public/js/render/frames.js';

const rack={...newRack(),depth:350,inset:0};
// Rays start outside the frame and point towards the chosen mounting face.
function straight(x,y,sign=1) {
  return new Ray(new Vector3(x,y,sign*1000),new Vector3(0,0,-sign));
}

test('both numbered edges resolve the first and last usable U and ignore fixed plates',()=>{
  for (const x of [-246,232]) {
    assert.deepEqual(pickRail(rack,straight(x,0)).location,{u:1});
    assert.deepEqual(pickRail(rack,straight(x,position(42),-1)).location,{u:42,side:'rear'});
    assert.equal(pickRail(rack,straight(x,-1)),undefined);
    assert.equal(pickRail(rack,straight(x,rack.units*pitch)),undefined);
  }
  assert.equal(pickRail(rack,straight(0,position(7))),undefined);
  assert.equal(pickRail(rack,straight(246,position(7)),800),undefined);
});

test('angled clicks through the opening resolve the visible inner strip on either face',()=>{
  for (const sign of [1,-1]) {
    const ray=new Ray(new Vector3(0,position(9),sign*1000),new Vector3(240,0,-sign*900).normalize());
    assert.deepEqual(pickRail(rack,ray).location,{u:9,side:sign===1?'front-inner':'rear-inner'});
    assert.equal(pickRail({...rack,innerOffset:0},ray),undefined);
  }
});

test('a device owns its entire span and never hides empty slots on opposite rails',()=>{
  const fitted=insert(newRack(),'ups',8);
  for (const u of [8,9]) {
    assert.equal(pickRail(fitted,straight(-245,position(u))).item,fitted.items[0]);
    assert.equal(pickRail(fitted,straight(-245,position(u),-1)).item,undefined);
  }
  assert.deepEqual(pickRail(fitted,straight(-245,position(10))).location,{u:10});
});

test('two-post flanges have independent slots while distribution bays remain front only',()=>{
  const comms={...rack,style:'two-post',width:500};
  const bay=newBay('Test',frameById('cdr1500'));
  for (const layout of [comms,bay]) {
    assert.deepEqual(pickRail(layout,straight(246,position(3))).location,{u:3});
  }
  const back=straight(246,position(3),-1);
  assert.equal(pickRail(bay,back),undefined);
  assert.deepEqual(pickRail(comms,back).location,{u:3,side:'rear'});
  const fitted=insert(comms,'blank',3,'rear');
  assert.equal(pickRail(fitted,back).item,fitted.items[0]);
  assert.equal(pickRail(fitted,straight(246,position(3))).item,undefined);
  assert.equal(pickRail(bay,straight(246,position(3)),1000),undefined);
});
