import test from 'node:test';
import assert from 'node:assert/strict';
import {newRack} from '../public/js/core/rack.js';
import {checkRoom,newRoom,readRoom,roomFile,unplace} from '../public/js/core/room.js';
import {connectionPorts,supplyPorts} from '../public/js/core/ports.js';
import {cableDraft} from '../public/js/core/cable-draft.js';
import {powerLead,readCables} from '../public/js/core/cables.js';
import {rackRoutes,roomRoutes} from '../public/js/core/routes.js';
import {socketTarget} from '../public/js/render/port-picking.js';
import {Vector3} from '../public/vendor/three.module.js';

function fixture(turn=0) {
  const manager={manager:true,width:200,height:2134,depth:300,powerId:'Y',x:1500,z:1400,turn};
  const rack={...newRack('Y1'),items:[
    {type:'ups',deviceId:'ups',u:9,label:'UPS-Y'},
    {type:'pdu6C19',deviceId:'a',side:'rear',u:14},
    {type:'pdu6C19',deviceId:'b',side:'rear',u:13}
  ]};
  const racks=new Map([['id',rack]]);
  const ports=connectionPorts(rack,'id');
  const cables=supplyPorts(manager).map(p=>({
    type:'power',diameter:12,jacket:p.colour,length:4000,
    ends:[p.end,ports.find(q=>q.end.bank==='C20' && q.end.device===(p.circuit==='A'?'a':'ups')).end]
  }));
  const room={...newRoom('Test'),places:[manager,{id:'id',x:2100,z:1400,turn}],cables};
  return {room,racks,rack,manager};
}

test('both 32A outlets face down at the bottom pair of ovals at every room rotation',()=>{
  for(let turn=0;turn<4;turn++){
    const {room,racks,manager}=fixture(turn);
    const [a,b]=supplyPorts(manager);
    assert.equal(a.point[1]-54,manager.height/32);
    assert.equal(b.point[0]-a.point[0],96);
    assert.equal(socketTarget(a).getWorldDirection(new Vector3()).y,-1);
    const links=roomRoutes(room,racks);
    for(const {ports:[source,load],points,spare,via} of links){
      assert.match(via,/Rear rise/);
      assert.ok(points[1][1]<source.boot[1]);
      assert.ok(points.every(p=>p[1]>6));
      assert.ok(load.boot[1]>source.boot[1]);
      assert.deepEqual(points[0],source.boot);
      assert.deepEqual(points.at(-1),load.boot);
      assert.ok(spare>0);
      assert.equal(source.boot[1],source.point[1]-source.bootLength);
      for(const axis of [0,2])assert.equal(source.boot[axis],source.point[axis]);
    }
    manager.reverseFeeds=true;
    assert.deepEqual(supplyPorts(manager)[0].point,b.point);
    assert.equal(rackRoutes('id',racks,[room]).filter(l=>l.remote&&l.points).length,2);
  }
});

test('room and portable imports preserve independent outlet identities and reject conflicts',()=>{
  const {room,racks,manager}=fixture();
  assert.deepEqual(readRoom(roomFile(room,racks),racks),room);
  assert.deepEqual(unplace(room,0).cables,[]);
  assert.throws(()=>readCables(room.cables));
  assert.throws(()=>checkRoom({...room,places:[...room.places,{...manager,x:200}]},racks),/unique/);
  const end=room.cables[1].ends[0];
  end.port=1;
  assert.throws(()=>checkRoom(room,racks),/one cable/);
  end.port=3;
  assert.throws(()=>checkRoom(room,racks),/supply outlet/);
  end.port=2;
  end.rack='@power-X';
  assert.throws(()=>checkRoom(room,racks),/reconnect/);
});

test('feed trace follows the UPS and clears when its Commando is unplugged',()=>{
  const {room,racks,rack}=fixture();
  rack.cables=[{type:'power',jacket:'#23262c',diameter:10,length:2000,ends:[
    {device:'ups',bank:'C19',port:1},{device:'b',bank:'C20',port:1}]}];
  const [strip,a,b]=roomRoutes(room,racks);
  assert.equal(strip.feed.name,'Zone Y · B · Grid supply → UPS-Y');
  assert.equal(a.feed.colour,'#db283e');
  assert.equal(b.feed.colour,'#3275cd');
  assert.equal(connectionPorts(rack).filter(p=>p.end.device==='a'&&p.end.bank==='C19').length,6);
  const old=room.cables.pop();
  assert.equal(roomRoutes(room,racks)[0].feed,undefined);
  const draft=cableDraft({room,racks},null,b.ports);
  assert.equal(draft.initial.jacket,b.feed.colour);
  const options={type:'power',lead:powerLead(old.ends)};
  const sources=draft.available(0,options);
  assert.deepEqual(sources.map(p=>p.end),[old.ends[0]]);
  const inputs=draft.available(1,options,sources[0]);
  const {route}=draft.preview([sources[0],inputs[0]],old);
  assert.deepEqual(route.cable,old);
});
