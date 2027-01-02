import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {devices,checkFrames,checkDevice,frameSpec,variantsFor} from '../public/js/core/catalog.js';
import {newRack,insert,readLayout,usedUnits} from '../public/js/core/rack.js';
import {equipment} from '../public/js/render/models.js';

test('every catalogue entry has its own file and packs without changing IDs or order',async()=>{
  const root=new URL('../',import.meta.url);
  const index=JSON.parse(await readFile(new URL('public/models/index.json',root)));
  const files=Object.values(index.devices);
  assert.equal(new Set(files).size,files.length);
  for (const [id,path] of Object.entries(index.devices)) {
    assert.match(path,/^[a-z0-9-]+\/[a-z0-9-]+\.json$/);
    assert.deepEqual(devices[id],JSON.parse(await readFile(new URL('public/models/'+path,root))));
  }
  const packed=JSON.parse(execFileSync(process.execPath,['scripts/pack-models.js'],{cwd:root}));
  assert.deepEqual(packed,{frame:frameSpec,devices});
  assert.deepEqual(Object.keys(packed.devices),Object.keys(index.devices));
});

test('all catalogue models fit, round-trip and render with finite geometry',t=>{
  const ctx={scale(){},translate(){},save(){},rotate(){},restore(){},fillText(){},fillRect(){}};
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  t.after(()=>{delete globalThis.document;});
  for (const [type,device] of Object.entries(devices)) {
    const rack=insert({...newRack(),depth:1000},type,1);
    assert.equal(usedUnits(rack),device.units,type);
    assert.deepEqual(readLayout({version:1,rack}),rack,type);
    const model=equipment(type,rack.items[0]);
    assert.ok(model.children.length,type);
    for (const mesh of model.children) {
      mesh.updateMatrix();
      assert.ok(mesh.matrix.elements.every(Number.isFinite),type);
      if (mesh.isInstancedMesh) assert.ok(mesh.instanceMatrix.array.every(Number.isFinite),type);
    }
  }
});

test('catalogue rejects invalid dimensions, sockets and unsafe specification links',()=>{
  for (const invalid of [{units:1.5},{width:-1},{height:null},{depth:0},{sockets:['12']},
      {optionalSocket:NaN},{source:'javascript:void(0)'},{module:{bays:[]}}]) {
    assert.throws(()=>checkDevice('example',{...devices.blank,...invalid}),/Invalid/);
  }
});

test('network faceplates validate lens shapes and vertical labels before rendering',()=>{
  const model=devices.router;
  for (const extra of [{portLenses:'unknown'},{ports:[{...model.geometry.ports[0],portLenses:'bad'}]},
    {verticalLabels:[['ETH',0]]},{labelDensity:-1}]) {
    assert.throws(()=>checkDevice('router',{...model,geometry:{...model.geometry,...extra}}),/Invalid/);
  }
});

test('only related devices offer a variant selector',()=>{
  assert.deepEqual(variantsFor(devices.ccr2004),['ccr2004','ccr2004Fibre']);
  assert.deepEqual(variantsFor(devices.ccr2004Fibre),variantsFor(devices.ccr2004));
  assert.deepEqual(variantsFor(devices.router),[]);
});

test('room catalogue supports no frames or several uniquely identified models',()=>{
  const {distributionFrames:[frame],pitch}=frameSpec;
  const another={...frame,id:'sample',name:'Alternative',height:frame.height+50};
  checkFrames([],pitch);
  checkFrames([frame,another],pitch);
  for (const invalid of [{wall:0},{projection:NaN},{rear:115},{front:180},{pitch:0}]) {
    const bundleGuide={...frame.bundleGuide,...invalid};
    assert.throws(()=>checkFrames([{...frame,bundleGuide}],pitch),/bundle guide/);
  }
  assert.throws(()=>checkFrames([frame,frame],pitch),/model/);
  assert.throws(()=>checkFrames([{...frame,width:500}],pitch),/dimensions/);
});

test('rack PDUs have numbered outlets separate from the C20 feed',()=>{
  for (const [id,kind,count,face] of [['pduC13','C13',12,'rear'],['pduC19','C19',8,'front']]) {
    const d=devices[id],bank=d.geometry.outlets;
    assert.equal(d.units,1);
    assert.equal(d.socketFace,face);
    assert.equal(d.iecInlet,'C20');
    assert.equal(d.sockets.length,1);
    assert.equal(bank.kind,kind);
    assert.equal(bank.x.length,count);
    assert.ok(d.sockets[0]<bank.x[0] || d.geometry.lead);
    const bad={...d,geometry:{...d.geometry,outlets:{...bank,x:[0,0]}}};
    assert.throws(()=>checkDevice(id,bad),/outlet bank/);
  }
  const rack=insert(insert(newRack(),'pduC13',2,'rear'),'pduC19',1,'rear');
  assert.deepEqual(readLayout({version:1,rack}),rack);
  assert.throws(()=>insert(rack,'pduC13',1,'rear'),/occupied/);
});

test('network models reject invalid label spans and copper dimensions',()=>{
  const {geometry:g}=devices.ccr2004;
  const copper=g.ports.find(b=>b.kind==='copper-bank');
  const validate=extra=>checkDevice('example',{...devices.ccr2004,geometry:{...g,...extra}});
  for (const bad of [{fraction:0},{fraction:1.2},{left:200},{right:334},{y:32},{wordmark:'missing'}])
    assert.throws(()=>validate({nameplate:{...g.nameplate,...bad}}),/nameplate/);
  for (const bad of [{pitch:2},{pitch:-1},{columns:0},{columns:2.5},{columns:200}])
    assert.throws(()=>validate({ports:[{...copper,...bad}]}),/copper block/);
});
