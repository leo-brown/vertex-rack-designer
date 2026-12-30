import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Raycaster,Vector3} from '../public/vendor/three.module.js';
import {newRack} from '../public/js/core/rack.js';
import {connectionPorts,samePort} from '../public/js/core/ports.js';
import {socketTarget} from '../public/js/render/power-picking.js';
import {powerPair} from '../public/js/core/cables.js';
import {powerLinker} from '../public/js/editor/power-link.js';

// Deliberately omit IDs. Picking and cancelling must leave new devices alone.
function fixture() {
  const rack={...newRack('Test'),items:[
    {type:'pduC13',u:9,side:'rear'},{type:'pduC19',u:8,side:'rear-inner'},
    {type:'router',u:6},{type:'ups',u:1},{type:'olt',u:5,secondPsu:true},{type:'rs822rp',u:4}
  ]};
  const ports=connectionPorts(rack,'r',{powerOnly:true});
  const port=(type,bank,n=1)=>ports.find(p=>p.item.type===type && p.end.bank===bank && p.end.port===n);
  return {rack,ports,port};
}

test('every socket picks its cable address through room turns and rear mounts',()=>{
  const {rack,ports}=fixture();
  assert.deepEqual(ports,connectionPorts(rack,'r').filter(p=>p.type==='power'));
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
  const picker=powerLinker(workspace,{close(){}});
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
