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
  const ctx={scale(){},translate(){},fillText(){},fillRect(){}};
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  t.after(()=>{delete globalThis.document;});
  for (const [type,device] of Object.entries(devices)) {
    const rack=insert(newRack(),type,1);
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
  assert.throws(()=>checkFrames([frame,frame],pitch),/model/);
  assert.throws(()=>checkFrames([{...frame,width:500}],pitch),/dimensions/);
});
