import test from 'node:test';
import assert from 'node:assert/strict';
import {newRack,insert,growRack,move,readLayout,setBatteryLead,removeDevice} from '../public/js/core/rack.js';
import {batteryPair,installedDepth,projections} from '../public/js/core/mounting.js';
import {equipment} from '../public/js/render/models.js';
import {devices,frameSpec} from '../public/js/core/catalog.js';
import {roomEquipment} from '../public/js/render/room-view.js';
import {newRoom,projectionWarnings} from '../public/js/core/room.js';

const pair=insert(insert(newRack(),'ups',3),'battery',1);
const connected=setBatteryLead(pair,3,true);
const [ups,battery]=connected.items;
const lead=devices.battery.batteryLink;

test('short lead connects from either end and round trips with the layout',()=>{
  assert.deepEqual(setBatteryLead(pair,1,true),connected);
  assert.deepEqual(setBatteryLead(connected,3,false),pair);
  assert.equal(batteryPair(connected,ups).battery,battery);
  assert.deepEqual(readLayout({version:1,rack:connected}),connected);
  assert.throws(()=>setBatteryLead(move(pair,3,4),1,true),/directly above/);
  assert.throws(()=>readLayout({version:1,rack:{...pair,items:[battery]}}),/compatible/);
  assert.throws(()=>readLayout({version:1,rack:{...pair,items:[ups,{...battery,side:'rear'}]}}),/compatible/);
});

test('removing, moving or splitting the pair detaches the lead without changing the snapshot',()=>{
  assert.deepEqual(removeDevice(connected,3),removeDevice(pair,3));
  assert.deepEqual(move(connected,1,12),move(pair,1,12));
  assert.deepEqual(growRack(connected,44,3,false),growRack(pair,44,3,false));
  assert.equal(growRack(connected,44,1,false).items[1].batteryLead,true);
  assert.equal(battery.batteryLead,true);
});

test('projection accounts for the lead on either face without changing chassis depth',()=>{
  const r={...connected,depth:350,inset:0,openRear:true};
  assert.equal(installedDepth(r,ups),devices.ups.depth+lead.projection);
  assert.equal(projections(r).rear,250+lead.projection);
  const rear={...r,items:r.items.map(item=>({...item,side:'rear'}))};
  assert.equal(projections(rear).front,250+lead.projection);
  const room={...newRoom(),places:[{id:'rack',x:0,z:300,turn:0}]};
  assert.equal(projectionWarnings(room,new Map([['rack',r]])).length,1);
  assert.equal(projectionWarnings(room,new Map([['rack',setBatteryLead(r,1,false)]])).length,0);
});

test('the fitted cable ends at the two battery sockets and is also visible in a room',t=>{
  globalThis.document={createElement:()=>({getContext:()=>({scale(){},translate(){},fillRect(){},fillText(){}})})};
  t.after(()=>{delete globalThis.document;});
  const model=equipment('battery',battery);
  const path=model.getObjectByName(lead.name).geometry.parameters.path;
  const z=-devices.battery.depth-lead.boot;
  assert.deepEqual(path.getPoint(0).toArray(),[devices.battery.sockets[0],0,z]);
  assert.deepEqual(path.getPoint(1).toArray(),[devices.ups.geometry.batteryX,2*frameSpec.pitch,z]);
  assert.equal(path.getPoint(.5).z-lead.radius,-devices.battery.depth-lead.projection);
  assert.ok(roomEquipment(connected).getObjectByName(lead.name));
  assert.equal(equipment('battery').getObjectByName(lead.name),undefined);
});

test('installed battery cable names both devices without modifying the shared model',()=>{
  const contents=roomEquipment(connected);
  const wire=contents.getObjectByName(lead.name);
  assert.equal(wire.userData.link.battery,lead);
  const titles=wire.userData.link.ports.map(port=>port.title);
  assert.match(titles[0],/U1 · Battery port/);
  assert.match(titles[1],/U3 · Battery port/);
  assert.equal(equipment('battery',battery).getObjectByName(lead.name).userData.link,undefined);
});

test('the short lead detaches when only one device turns around',()=>{
  const flipped=move({...connected,openRear:true},3,3,'front','rear');
  assert.equal(flipped.items[1].batteryLead,undefined);
  assert.throws(()=>setBatteryLead(flipped,1,true),/same way/);
  const both=move(flipped,1,1,'front','rear');
  assert.equal(setBatteryLead(both,1,true).items[1].batteryLead,true);
});

test('a battery above its UPS points both plugs down to the correct pair of sockets',()=>{
  const stack=insert(insert(newRack(),'ups',18),'battery',20);
  const wired=setBatteryLead(stack,20,true);
  assert.deepEqual(setBatteryLead(stack,18,true),wired);
  assert.deepEqual(readLayout({version:1,rack:wired}),wired);
  assert.deepEqual(setBatteryLead(wired,18,false),stack);
  assert.equal(move(wired,18,17).items[1].batteryLead,undefined);
  const wire=roomEquipment(wired).getObjectByName(lead.name);
  const path=wire.geometry.parameters.path;
  for (const [t,u] of [[0,20],[1,18]]) {
    const plug=wire.localToWorld(path.getPoint(t));
    assert.ok(Math.abs(plug.y-u*frameSpec.pitch)<1e-6);
  }
  assert.equal(roomEquipment(connected).getObjectByName(lead.name).scale.y,1);
});

test('a second battery cannot take an occupied socket in either direction',()=>{
  const stack=insert(insert(newRack(),'ups',3),'battery',5);
  const wired=insert(setBatteryLead(stack,5,true),'battery',1);
  assert.equal(batteryPair(wired,wired.items[0]).battery.u,5);
  assert.throws(()=>setBatteryLead(wired,1,true),/matching UPS/);
  const original=insert(connected,'battery',5);
  assert.equal(batteryPair(original,original.items[0]).battery.u,1);
  assert.throws(()=>setBatteryLead(original,5,true),/matching UPS/);
});
