import test from 'node:test';
import assert from 'node:assert/strict';
import {newRack} from '../public/js/core/rack.js';
import {newRoom,readRoom,roomFile} from '../public/js/core/room.js';
import {rackRoutes,roomRoutes} from '../public/js/core/routes.js';

test('the IEC route is per lead, rotates with both racks and survives a room export',()=>{
  const racks=new Map(['supply','load'].map((id,i)=>[id,{...newRack(id),items:[
    {type:i?'pduC13':'pdu6C19',deviceId:id,side:i?'front':'rear',u:i?16:13}
  ]}]));
  const cable={type:'power',powerRoute:'between',length:2000,diameter:10,jacket:'#23262c',
    ends:[{rack:'supply',device:'supply',port:2,bank:'C19'},{rack:'load',device:'load',port:1,bank:'C20'}]};
  const room={...newRoom('Lab'),places:[
    {id:'supply',x:900,z:900,turn:0,floorPort:true},
    {id:'load',x:1700,z:900,turn:0,floorPort:true}
  ],cables:[cable]};
  const restored=readRoom(roomFile(room,racks),racks);
  assert.equal(restored.cables[0].powerRoute,'between');
  for (const turn of [0,1,2,3]) {
    for (const p of restored.places) p.turn=turn;
    restored.places[1][turn%2?'x':'z']=900;
    restored.places[1][turn%2?'z':'x']=1700;
    const [link]=roomRoutes(restored,racks);
    assert.equal(link.via,'Between racks');
    assert.ok(link.spare>0);
    assert.deepEqual(link.points[0],link.ports[0].boot);
    assert.deepEqual(link.points.at(-1),link.ports[1].boot);
    assert.ok(link.points.every(p=>p[1]>0 && p[1]<=Math.max(...link.ports.map(p=>p.boot[1]))));
    for (const id of racks.keys()) {
      const [local]=rackRoutes(id,racks,[restored]);
      assert.equal(Math.abs(local.points.at(-1)[0]),racks.get(id).width/2);
    }
  }
  cable.powerRoute='overhead';
  assert.equal(roomRoutes(room,racks)[0].via,'direct overhead');
  cable.powerRoute='underfloor';
  assert.equal(roomRoutes(room,racks)[0].via,'Underfloor');
  delete room.places[1].floorPort;
  assert.match(roomRoutes(room,racks)[0].error,/floor opening/);
  cable.powerRoute='bad';
  assert.throws(()=>roomFile(room,racks),/supported route/);
});

test('opposed captive leads turn through the free U below the strip in every rack rotation',()=>{
  const load={type:'pduC13',deviceId:'strip',side:'rear',u:15};
  const racks=new Map([
    ['a',{...newRack(),items:[{type:'pdu6C19',deviceId:'feed',side:'rear',u:14}]}],
    ['b',{...newRack(),items:[load]}]
  ]);
  const cable={type:'power',powerRoute:'between',length:7000,diameter:10,jacket:'#23262c',
    ends:[{rack:'a',device:'feed',port:2,bank:'C19'},{rack:'b',device:'strip',port:1,bank:'C20'}]};
  const room={...newRoom(),cables:[cable]};
  for (const turn of [0,1,2,3]) {
    room.places=[{id:'a',x:1700,z:1700,turn},{id:'b',x:turn%2?1700:900,z:turn%2?900:1700,turn}];
    const [link]=roomRoutes(room,racks);
    assert.equal(link.via,'Between racks');
    const [a,b]=link.ports;
    assert.deepEqual(link.points[0],a.boot);
    assert.deepEqual(link.points.at(-1),b.boot);
    assert.ok(link.spare>0 && link.points.every(p=>p[1]>0 && p[1]<=b.boot[1]));
    const atStrip=link.points.map(b.frame.local);
    assert.ok(atStrip.at(-2)[2]>atStrip.at(-1)[2]);
    assert.ok(atStrip.some(([,y,z])=>Math.abs(y-13.5*44.45)<.01 && z<b.frame.local(b.boot)[2]));
    for (const id of racks.keys()) {
      const [cropped]=rackRoutes(id,racks,[room]);
      assert.equal(Math.abs(cropped.points.at(-1)[0]),racks.get(id).width/2);
    }
  }
  racks.get('b').items.push({type:'blank',u:14});
  assert.equal(roomRoutes(room,racks)[0].via,'Between racks');
  racks.get('b').items.push({type:'blank',u:14,side:'rear'});
  assert.match(roomRoutes(room,racks)[0].error,/free U/);
  cable.powerRoute='overhead';
  assert.equal(roomRoutes(room,racks)[0].via,'direct overhead');
});
