import test from 'node:test';
import assert from 'node:assert/strict';
import {devices,deviceFor} from '../public/js/core/catalog.js';
import {setSecondPsu, newRack, insert, move, validate, readLayout, freeUnit, position, clearance, mountingPlane, footMargin, setModule, usedUnits, centreY, unitRange} from '../public/js/core/rack.js';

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

test('original layouts default to four posts and unknown styles fail import',()=>{
  const original = insert(newRack(),'olt',1);
  const {style,...legacy} = original;
  assert.equal(style,'four-post');
  assert.deepEqual(readLayout({version:1,rack:legacy}),original);
  assert.equal(mountingPlane(original),358);
  assert.throws(()=>readLayout({version:1,rack:{...legacy,style:'other'}}),/style/);
});

test('two-post devices use the front of the centred posts and may overhang the feet',()=>{
  const rack = insert({...newRack(),style:'two-post',depth:400},'router',1);
  assert.equal(mountingPlane(rack),38);
  assert.equal(mountingPlane({...rack,depth:800}),38);
  assert.equal(clearance(rack),null);
  assert.equal(footMargin(rack,devices.router),-129);
  assert.equal(footMargin(rack,devices.switch),38);
  assert.deepEqual(readLayout({version:1,rack}),rack);
  assert.throws(()=>insert(rack,'switch',1),/occupied/);
  assert.throws(()=>validate({...rack,style:'four-post'}),/367 mm/);
  assert.throws(()=>validate({...rack,depth:199}),/depth/);
});

test('passive panels have no power inlets and the copper switch uses DC',()=>{
  for (const type of ['coupler','fibre','fibreApc','brush','blank']) {
    assert.deepEqual(devices[type].sockets,[]);
    assert.equal(insert(newRack(),type,1).items.length,1);
  }
  assert.equal(devices.copperSwitch.inlet,'DC jack');
  assert.equal(devices.copperSwitch.depth,144);
});

test('labels survive layout import and moves without importing extra fields',()=>{
  const rack = {...newRack(),items:[{type:'fibre',u:3,label:'Panel A',other:42}]};
  const layout = readLayout({version:1,rack});
  assert.deepEqual(move(layout,3,2).items,[{type:'fibre',u:2,label:'Panel A'}]);
  rack.items[0].label = 'a'.repeat(41);
  assert.throws(()=>validate(rack),/40 characters/);
});

test('IANOS labels and empty bays belong to the individual chassis',()=>{
  const rack = insert(insert(newRack(),'ianos',1),'ianos',2);
  const edited = setModule(setModule(rack,1,0,'North'),1,3,null);
  const layout = readLayout(JSON.parse(JSON.stringify({version:1,rack:move(edited,1,5)})));
  assert.deepEqual(layout.items[0],{type:'ianos',u:5,modules:['North','','',null,'','']});
  assert.deepEqual(layout.items[1].modules,Array(6).fill(''));
  assert.equal(rack.items[0].modules[0],'');
  assert.throws(()=>setModule(rack,1,6,'bad'),/position/);
  assert.throws(()=>setModule(rack,1,0,42),/configuration/);
  assert.throws(()=>setModule(rack,1,0,'x'.repeat(17)),/configuration/);
  assert.throws(()=>validate({...rack,items:[{type:'ianos',u:1,modules:[]}]}),/configuration/);
  assert.throws(()=>validate({...rack,items:[{type:'blank',u:1,modules:Array(6).fill('')}]}),/configuration/);
});

test('2U power equipment occupies a contiguous pair anchored at the lower U',()=>{
  const rack = insert(insert(newRack(),'ups',41),'battery',39);
  assert.equal(usedUnits(rack),4);
  assert.equal(unitRange(rack.items[0]),'U42–41');
  assert.equal(centreY(rack.items[0]),41*44.45);
  assert.equal(freeUnit(rack,2),37);
  assert.throws(()=>insert(rack,'blank',42),/occupied/);
  assert.throws(()=>insert(rack,'ups',38),/occupied/);
  assert.throws(()=>move(rack,39,40),/occupied/);
  assert.throws(()=>move(rack,41,42),/U41/);
  assert.throws(()=>validate({...rack,units:41}),/U40/);
  assert.equal(move(rack,39,1).items[1].u,1);
  assert.deepEqual(readLayout({version:1,rack}),rack);
});

test('separated gaps cannot accommodate a 2U battery',()=>{
  const rack = insert({...newRack(),units:3},'blank',2);
  assert.equal(freeUnit(rack,2),null);
  assert.equal(freeUnit(rack),3);
  assert.throws(()=>insert({...newRack(),units:1},'ups',1),/requires 2U/);
});

test('a second AC supply can be fitted individually or to every OLT in one rack',()=>{
  const rack = insert(insert(insert(newRack(),'olt',1),'blank',2),'olt',3);
  const one = setSecondPsu(rack,1,true);
  // Count the sockets exposed by the current supply configuration.
  const count = item=>deviceFor(item).sockets.length;
  assert.deepEqual(rack.items.map(count),[1,0,1]);
  assert.deepEqual(one.items.map(count),[2,0,1]);
  const all = setSecondPsu(one,null,true);
  assert.deepEqual(all.items.map(count),[2,0,2]);
  assert.deepEqual(setSecondPsu(all,3,false),one);
  const restored = readLayout(JSON.parse(JSON.stringify({version:1,rack:move(all,3,4)})));
  assert.deepEqual(restored.items.map(count),[2,0,2]);
  assert.equal(usedUnits(restored),3);
  for (const item of [{type:'olt',u:1,secondPsu:'true'},{type:'blank',u:2,secondPsu:true}])
    assert.throws(()=>readLayout({version:1,rack:{...rack,items:[item]}}),/power supply/);
});

test('OLT status light settings are independent of AC modules and persist on import',()=>{
  for (const statusLed of ['off','blue','flashing','white']) {
    const rack = {...newRack(),items:[{type:'olt',u:1,statusLed,secondPsu:true}]};
    assert.deepEqual(readLayout({version:1,rack}),rack);
  }
  for (const statusLed of ['constructor',false,'red']) {
    assert.throws(()=>validate({...newRack(),items:[{type:'olt',u:1,statusLed}]}),/status LED/);
  }
});

test('open rear allows overhang without bypassing occupancy or height checks',()=>{
  const rack = insert({...newRack(),depth:350,inset:0,openRear:true},'router',2);
  assert.equal(footMargin(rack,devices.router),-17);
  assert.deepEqual(readLayout({version:1,rack}),rack);
  assert.throws(()=>validate({...rack,openRear:false}),/367 mm/);
  assert.throws(()=>insert(rack,'olt',2),/occupied/);
  assert.throws(()=>validate({...rack,units:1}),/U1/);
});

test('rear foot sets the actual clearance and both feet must span the post',()=>{
  const rack={...newRack(),style:'two-post',depth:700,rearFoot:420};
  assert.deepEqual(readLayout({version:1,rack}),rack);
  assert.equal(footMargin(rack,devices.router),420+38-devices.router.depth);
  for (const rearFoot of [null,10,690,300.2,'400']) assert.throws(()=>validate({...rack,rearFoot}),/foot/);
  assert.throws(()=>validate({...rack,style:'four-post'}),/foot/);
});

test('rack IDs and locations survive a layout round trip without changing its name',()=>{
  const rack={...newRack('Exchange'),assetId:'CAB-001',location:'Floor 1, suite 2'};
  assert.deepEqual(readLayout({version:1,rack}),rack);
  for (const invalid of [{assetId:42},{location:[]},{assetId:'x'.repeat(81)},{location:'x'.repeat(161)}])
    assert.throws(()=>validate({...rack,...invalid}),/rack ID or location/);
});
