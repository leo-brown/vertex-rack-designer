import test from 'node:test';
import assert from 'node:assert/strict';
import {newRack, insert, move, validate, readLayout, freeUnit, position, clearance} from '../rack.js';

test('U1 is at the bottom and a full rack has no vacant position',()=>{
  const rack = insert(newRack(),'olt',42);
  assert.equal(position(1),22.225);
  assert.equal(freeUnit(rack),41);
  assert.equal(freeUnit({...rack,units:1,items:[{type:'switch',u:1}]}),null);
});

test('placement and resizing respect rail depth and occupied units',()=>{
  const rack = insert(newRack(),'router',42);
  assert.equal(clearance(rack),716);
  assert.throws(()=>validate({...rack,depth:450}),/367 mm/);
  assert.throws(()=>validate({...rack,units:41}),/U41/);
  assert.throws(()=>insert(rack,'switch',42),/occupied/);
  assert.throws(()=>move(rack,42,0),/U1/);
  assert.equal(move(rack,42,3).items[0].u,3);
  assert.equal(rack.items[0].u,42);
});

test('import accepts only supported layouts and devices',()=>{
  const rack = insert(newRack(),'switch',2);
  assert.deepEqual(readLayout({version:1,rack}),rack);
  assert.throws(()=>readLayout({version:2,rack}));
  assert.throws(()=>readLayout({version:1,rack:{...rack,items:[{type:'constructor',u:1}]}}));
  assert.throws(()=>readLayout({version:1,rack:{...rack,depth:'800'}}));
});
