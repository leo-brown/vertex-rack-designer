import test from 'node:test';
import assert from 'node:assert/strict';
import {labelDefaults} from '../public/js/core/label-settings.js';
import {tagPlacements,addCableTags,showCableTags,focusCableTags} from '../public/js/render/cable-tags.js';
import {Group,Vector3} from '../public/vendor/three.module.js';
import {disposeCables,filterCables} from '../public/js/render/connections.js';

function lead(profile) {
  return {
    cable:{length:1000,type:'fibre',mode:'simplex',diameter:2,printLabel:profile},
    ports:['border-X','core'].map(deviceName=>({deviceName,label:'SFP+ 2',bootLength:40,normal:[0,1]})),
    points:[[40,0,0],[70,0,0],[70,0,0],[960,0,0]]
  };
}
const centre=t=>new Vector3().setFromMatrixPosition(t.matrix).toArray();

test('rigid slides respect the connector datums, both print lines and jacket count',()=>{
  const link=lead({lineB:'Override',offsetA:120,offsetB:75,holderLength:40});
  const tags=tagPlacements(link,{...labelDefaults,origin:'initials'});
  assert.deepEqual(tags.map(centre),[[140,0,0],[905,0,0]]);
  for (const tag of tags) {
    assert.deepEqual(tag.lines,['A b-X SFP+2','Override']);
    assert.deepEqual([tag.width,tag.depth,tag.length],[9.6,7.2,40]);
    assert.equal(new Vector3(0,1,0).transformDirection(tag.matrix).y>0,true);
  }
  link.cable.mode='duplex';
  assert.equal(tagPlacements(link,labelDefaults)[0].width,11.6);
});

test('a cropped B run starts at its own plug and never gains a phantom A tag',()=>{
  const fullRoute=lead({offsetA:150,offsetB:65});
  const stub={...fullRoute,fullRoute,remote:true,localEnd:1,plugs:[fullRoute.ports[1]],points:[[0,0,0],[0,150,0]]};
  const [tag]=tagPlacements(stub,labelDefaults);
  assert.equal(tag.end,1);
  assert.deepEqual(centre(tag),[0,40,0]);
  assert.equal(tag.lines[0],'A border-X SFP+2');
  stub.points[1][1]=50;
  assert.deepEqual(tagPlacements(stub,labelDefaults),[]);
});

test('visible slack compresses clearances only, preserving the inventory and ODF exclusions',()=>{
  const link=lead({offsetA:100,offsetB:100});
  link.points=[[0,0,0],[80,0,0]];
  assert.deepEqual(tagPlacements(link,labelDefaults).map(centre),[[25,0,0],[55,0,0]]);
  assert.equal(link.cable.printLabel.offsetA,100);
  link.cable.printLabel.enabled=false;
  assert.deepEqual(tagPlacements(link,labelDefaults),[]);
  delete link.cable.printLabel;
  link.ports.forEach(p=>p.frame={rack:{style:'odf'}});
  assert.deepEqual(tagPlacements(link,labelDefaults),[]);
  link.ports[1].frame.rack.style='two-post';
  assert.equal(tagPlacements(link,labelDefaults).length,2);
  link.points[1][0]=55;
  assert.deepEqual(tagPlacements(link,labelDefaults),[]);
});

test('batches retain picking ownership through tracing, layer changes and disposal',t=>{
  const ctx={save(){},restore(){},scale(){},translate(){},fillText(){assert.equal(this.fillStyle,'#000');},measureText:()=>({width:100})};
  const original=globalThis.document;
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  t.after(()=>{if (original) globalThis.document=original;else delete globalThis.document;});
  const group=new Group(),links=[lead(),lead()];
  Object.assign(group.userData,{links,palette:new Map(),entries:[],highlighted:[]});
  addCableTags(group,links,labelDefaults);
  const [batch]=group.children,[body,paper]=batch.children;
  assert.equal(paper.material.transparent,true);
  assert.equal(paper.material.depthWrite,false);
  assert.equal(body.count,4);
  focusCableTags(group,new Set([links[1].cable]));
  assert.equal(body.count,2);
  assert.equal(body.userData.owners[0],links[1]);
  assert.equal(paper.geometry.drawRange.count,12);
  showCableTags(group,false);
  filterCables(group,new Set(['Fibre']));
  assert.equal(batch.visible,false);
  showCableTags(group,true);
  assert.equal(batch.visible,true);
  filterCables(group,new Set(['Copper']));
  assert.equal(batch.visible,false);
  focusCableTags(group);
  assert.equal(body.count,4);
  assert.equal(body.userData.owners[0],links[0]);
  let disposed=0;
  for (const object of [body,body.geometry,body.material,paper.geometry,paper.material,paper.material.map])
    object.addEventListener('dispose',()=>disposed++);
  disposeCables(group);
  assert.equal(disposed,6);
});

test('compact slides fit the jacket and leave the standard holder unchanged',()=>{
  const link=lead({holderLength:21,offsetA:80,offsetB:130});
  const [a,b]=tagPlacements(link,labelDefaults);
  assert.equal(a.length,21);
  assert.deepEqual([a.width,a.depth],[6.2,4.8]);
  link.cable.mode='duplex';
  assert.equal(tagPlacements(link,labelDefaults)[0].width,8.2);
  assert.deepEqual([centre(a),centre(b)],[[90.5,0,0],[859.5,0,0]]);
  assert.equal(tagPlacements(lead(),labelDefaults)[0].length,30);
});
