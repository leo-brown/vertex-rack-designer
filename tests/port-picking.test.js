import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Raycaster,Vector3} from '../public/vendor/three.module.js';
import {newRack} from '../public/js/core/rack.js';
import {connectionPorts,samePort} from '../public/js/core/ports.js';
import {socketTarget,portPicking} from '../public/js/render/port-picking.js';
import {powerPair} from '../public/js/core/cables.js';
import {portLinker} from '../public/js/editor/port-link.js';

// Deliberately omit IDs. Picking and cancelling must leave new devices alone.
function fixture() {
  const rack={...newRack('Test'),items:[
    {type:'pduC13',u:9,side:'rear'},{type:'pduC19',u:8,side:'rear-inner'},
    {type:'router',u:6},{type:'ups',u:1},{type:'olt',u:5,secondPsu:true},{type:'rs822rp',u:4}
  ]};
  const ports=connectionPorts(rack,'r').filter(p=>p.type==='power');
  const port=(type,bank,n=1)=>ports.find(p=>p.item.type===type && p.end.bank===bank && p.end.port===n);
  return {rack,ports,port};
}

test('every socket picks its cable address through room turns and rear mounts',()=>{
  const {ports}=fixture();
  for (let i=0;i<4;i++) {
    const frame=new Group();
    frame.position.set(780,50,920);
    frame.rotation.y=i*Math.PI/2;
    frame.updateMatrixWorld();
    const targets=ports.map(p=>socketTarget(p,frame.matrixWorld));
    for (const p of ports) {
      const origin=new Vector3(...p.point).applyMatrix4(frame.matrixWorld);
      const direction=new Vector3(0,0,-p.sign).transformDirection(frame.matrixWorld);
      const ray=new Raycaster(origin.clone().addScaledVector(direction,-15),direction);
      assert.equal(ray.intersectObjects(targets,false)[0]?.object.userData.port,p,p.title);
      const back=new Raycaster(origin.addScaledVector(direction,15),direction.negate());
      assert.equal(back.intersectObject(targets[ports.indexOf(p)]).length,0);
    }
  }
});

test('IEC picks work from either end, reject mismatches and never link a UPS to itself',()=>{
  const {port}=fixture();
  const load=port('router','C14',2),out=port('pduC13','C13',7);
  const ups=port('ups','C20'),large=port('pduC19','C19',8);
  assert.deepEqual(powerPair(load),[undefined,load]);
  assert.deepEqual(powerPair(load,out),[out,load]);
  assert.deepEqual(powerPair(large,ups),[large,ups]);
  assert.deepEqual(powerPair(ups,large),[large,ups]);
  assert.equal(powerPair(ups,out),undefined);
  assert.equal(powerPair(ups,port('ups','C19')),undefined);
  assert.equal(powerPair(load,port('olt','C14')),undefined);
  assert.equal(samePort(load,port('olt','C14',2)),false);
  assert.equal(samePort(out,port('pduC13','C13',8)),false);
});

test('occupied sockets trace, mismatches preserve the draft and cancellation creates no IDs',t=>{
  const {rack,port}=fixture(),before=structuredClone(rack);
  const load=port('router','C14',2),out=port('pduC13','C13',7),used=port('pduC13','C13',1);
  const link={ports:[{...used},port('router','C14')]};
  const workspace={append(){}};
  const old=globalThis.document;
  t.after(()=>{if (old) globalThis.document=old; else delete globalThis.document;});
  globalThis.document={createElement:()=>({setAttribute(){},append(){}})};
  const picker=portLinker(workspace,{close(){}});
  let selected,pair;
  picker.reset([link],p=>pair=p,l=>selected=l);
  picker.pick(used);
  assert.equal(selected,link);
  assert.equal(picker.active,false);
  picker.pick(load);
  assert.equal(picker.state(used),'occupied');
  assert.equal(picker.state(out),'compatible');
  picker.pick(used);
  picker.pick(port('pduC19','C19'));
  assert.equal(picker.state(load),'selected');
  assert.equal(pair,undefined);
  picker.pick(out);
  assert.deepEqual(pair,[out,load]);
  assert.equal(picker.active,false);
  picker.pick(load);
  picker.pick({...load});
  assert.equal(picker.active,false);
  picker.pick(out);
  assert.equal(picker.cancel(),true);
  assert.deepEqual(rack,before);
});

// The two ODF bays face each other. Rays should hit the inner edge and
// distinguish both halves of a pair even when the whole frame is turned.
test('fibre hit planes follow the fitted adaptors and transceiver cages',()=>{
  for (const type of ['lisaLeft','lisaRight','ianos','fibreApc','router','olt','r760']) {
    const item={type,u:1,cassettes:['green']};
    const ports=connectionPorts({...newRack(),items:[item]}).filter(p=>p.type==='fibre');
    assert.ok(ports.length);
    for (const turn of [0,1,2,3]) {
      const frame=new Group();
      frame.rotation.y=turn*Math.PI/2;
      frame.updateMatrixWorld();
      const targets=ports.map(p=>socketTarget(p,frame.matrixWorld));
      for (const p of ports.slice(0,4)) {
        const normal=new Vector3(...(p.lateral?[p.sign,0,0]:[0,0,p.sign])).transformDirection(frame.matrixWorld);
        const origin=new Vector3(...p.point).applyMatrix4(frame.matrixWorld).addScaledVector(normal,20);
        const ray=new Raycaster(origin,normal.negate());
        assert.equal(ray.intersectObjects(targets,false)[0]?.object.userData.port,p);
      }
    }
  }
});

test('both duplex halves trace, simplex leaves its neighbour free and IEC never pairs with fibre',t=>{
  const old=globalThis.document;
  t.after(()=>{if (old) globalThis.document=old; else delete globalThis.document;});
  globalThis.document={createElement:()=>({setAttribute(){},append(){}})};
  const picker=portLinker({append(){}},{close(){}});
  const rack={...newRack(),items:[{type:'ianos',u:2},{type:'router',u:1}]};
  const ports=connectionPorts(rack);
  const [a,b,c,d]=ports.filter(p=>p.end.bank==='panel');
  const optic=ports.find(p=>p.item.type==='router' && p.type==='fibre');
  const input=ports.find(p=>p.type==='power');
  const busy={ports:[a],cable:{type:'fibre',mode:'duplex'}};
  let traced,picks;
  picker.reset([busy,{ports:[c],cable:{type:'fibre',mode:'simplex'}}],v=>picks=v,v=>traced=v);
  for (const port of [a,b,c]) assert.equal(picker.state(port),'occupied');
  picker.pick(b);
  assert.equal(traced,busy);
  picker.pick(d);
  assert.equal(picker.state(input),'invalid');
  picker.pick(input);
  assert.equal(picker.state(d),'selected');
  assert.equal(picker.state(optic),'compatible');
  picker.pick(optic);
  assert.deepEqual(picks,[d,optic]);
});

test('compatible rims upload once until the draft or visibility changes',t=>{
  const previous=globalThis.document;
  t.after(()=>{if (previous) globalThis.document=previous; else delete globalThis.document;});
  globalThis.document={createElement:()=>({})};
  const canvas={after(){},addEventListener(){}};
  const scene=new Group(),owner=new Group();
  const {rack}=fixture();
  const controller={active:true,state:()=>'compatible'};
  const picking=portPicking(canvas,scene,null,canvas,controller,()=>{},()=>[]);
  picking.add(rack,'r',null,new Map(rack.items.map(item=>[item,owner])));
  picking.sync();
  const [rims]=scene.children;
  assert.ok(rims.count>0);
  const version=rims.instanceMatrix.version;
  picking.sync();
  assert.equal(rims.instanceMatrix.version,version);
  owner.visible=false;
  picking.invalidate();
  picking.sync();
  assert.equal(rims.visible,false);
  owner.visible=true;
  picking.invalidate();
  picking.sync();
  assert.equal(rims.instanceMatrix.version,version+1);
  controller.active=false;
  controller.changed();
  picking.sync();
  assert.equal(rims.visible,false);
  picking.clear();
  assert.equal(scene.children.length,0);
});

test('RJ45 targets pair only with Ethernet, skip console jacks and trace occupied sockets',t=>{
  const old=globalThis.document;
  t.after(()=>{if (old) globalThis.document=old; else delete globalThis.document;});
  globalThis.document={createElement:()=>({setAttribute(){},append(){}})};
  const picker=portLinker({append(){}},{close(){}});
  const rack={...newRack(),items:[{type:'olt',u:3},{type:'router',u:2},{type:'copperSwitch',u:1}]};
  const ports=connectionPorts(rack);
  const copper=ports.filter(p=>p.type==='ethernet');
  assert.deepEqual(copper.map(p=>p.label),['MGMT','MGMT',...Array.from({length:24},(_,i)=>'RJ45 '+(i+1))]);
  const [olt,router,first]=copper,last=copper.at(-1);
  const link={ports:[olt,first],cable:{type:'ethernet'}};
  let picks,traced;
  picker.reset([link],v=>picks=v,v=>traced=v);
  const canvas={after(){},focus(){},addEventListener(){}};
  const scene=new Group();
  const picking=portPicking(canvas,scene,null,canvas,picker,()=>{},()=>[]);
  picking.add(rack);
  const hit=port=>picking.pick(new Raycaster(new Vector3(...port.point).add(new Vector3(0,0,25)),new Vector3(0,0,-1)));
  assert.equal(hit(olt),true);
  assert.equal(traced,link);
  hit(last);
  assert.equal(picker.state(first),'occupied');
  assert.equal(picker.state(router),'compatible');
  for (const p of ports.filter(p=>p.type!=='ethernet')) assert.equal(picker.state(p),'invalid');
  hit(router);
  assert.ok(samePort(picks[0],last) && samePort(picks[1],router));
  picking.clear();
});

test('printed IANOS tags leave both LC halves clickable while solid clips still block picks',async t=>{
  const {moduleLabels,equipment}=await import('../public/js/render/models.js');
  const {devices}=await import('../public/js/core/catalog.js');
  const {placeModel}=await import('../public/js/core/mounting.js');
  const old=globalThis.document;
  t.after(()=>{if (old) globalThis.document=old;else delete globalThis.document;});
  globalThis.document={createElement:()=>({getContext:()=>({scale(){},clearRect(){},fillText(){}})})};
  const item={type:'ianos',u:1,modules:['Y2',null,null,null,null,null]};
  const rack={...newRack(),items:[item]};
  const model=placeModel(equipment(item.type,item).clone(),rack,item);
  moduleLabels(model,item.modules,devices.ianos.module);
  model.updateMatrixWorld(true);
  const canvas={after(){},focus(){},addEventListener(){}};
  const picked=[];
  const picking=portPicking(canvas,new Group(),null,canvas,{pick:p=>picked.push(p.end.port)},()=>{},()=>[model]);
  picking.add(rack);
  const ports=connectionPorts(rack).filter(p=>p.end.bank==='panel');
  for (const {point} of ports) {
    const ray=new Raycaster(new Vector3(...point).add(new Vector3(0,0,80)),new Vector3(0,0,-1));
    assert.ok(picking.pick(ray));
  }
  assert.deepEqual(picked,Array.from({length:24},(_,i)=>i+1));
  const origin=new Vector3(...ports[0].point).add(new Vector3(0,0,80));
  const clip=new Vector3(...origin);
  clip.x=devices.ianos.module.bays[0].x;
  clip.z-=57;
  assert.equal(picking.pick(new Raycaster(origin,clip.sub(origin).normalize())),false);
});
