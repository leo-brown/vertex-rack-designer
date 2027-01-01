import test from 'node:test';
import assert from 'node:assert/strict';
import {Raycaster,Vector3} from '../public/vendor/three.module.js';
import {newRoom} from '../public/js/core/room.js';
import {newRack,readLayout} from '../public/js/core/rack.js';
import {defaults,cableFamily,readCables,cableSockets} from '../public/js/core/cables.js';
import {cableDraft} from '../public/js/core/cable-draft.js';
import {roomRoutes,rackRoutes,pathLength} from '../public/js/core/routes.js';
import {deviceStore,simulatedDevices} from '../public/js/core/device-state.js';
import {cableMeshes,filterCables,disposeCables} from '../public/js/render/connections.js';

// Adjacent racks with one copper fanout and spare cages for conflicting edits.
function fixture() {
  const racks=new Map(['switch','router'].map((type,i)=>[type,{
    ...newRack(type),items:[{type,u:31-i,deviceId:type}]
  }]));
  const cable={type:'breakout',...defaults.breakout,ends:[
    {rack:'switch',device:'switch',bank:'QSFP+',port:1},
    {rack:'router',device:'router',bank:'SFP28',port:9}
  ]};
  const room={...newRoom(),cables:[cable],places:[...racks.keys()].map((id,i)=>({id,x:800*i,z:350,turn:0}))};
  return {room,racks,cable};
}

test('a breakout reserves four consecutive ports and one QSFP with a single editable record',()=>{
  const {room,racks,cable}=fixture();
  assert.deepEqual(readCables([cable],id=>id),[cable]);
  assert.equal(cableSockets(cable).length,5);
  const second=structuredClone(cable);
  second.ends[0].port=2;
  second.ends[1].port=6;
  assert.throws(()=>readCables([cable,second],id=>id),/only carry/);
  const draft=cableDraft({room,racks});
  const tails=draft.available(1,{type:'breakout'}).filter(p=>p.end.device==='router');
  assert.deepEqual(tails.map(p=>p.end.port),[1,2,3,4,5]);
  assert.equal(cableDraft({room,racks},cable).available(1,{type:'breakout'}).at(-1).label,'SFP28 9–12');
  assert.ok(!draft.available(0,{type:'fibre',mode:'duplex'}).some(p=>p.end.bank==='SFP28' && p.end.port>=9));
  cable.ends[1].port=10;
  assert.match(roomRoutes(room,racks)[0].error,/consecutive/);
});

test('all four legs are visible, pickable and clipped in the correct rack, with one length and five lit sockets',()=>{
  const {room,racks}=fixture();
  const [link]=roomRoutes(room,racks);
  assert.equal(cableFamily(link),'Copper');
  assert.equal(link.paths.length,4);
  assert.equal(link.sockets.length,5);
  assert.equal(link.used,Math.ceil(Math.max(...link.paths.map(pathLength))+link.ports[0].bootLength+link.ports[1].bootLength));
  assert.ok(link.spare>0);
  const store=deviceStore();
  const items=[...racks.values()].map(r=>r.items[0]);
  simulatedDevices(store,items,[link]);
  assert.deepEqual(store.read(items[1]).ports.map(p=>p.port),[9,10,11,12]);
  assert.equal(store.read(items[0]).ports.length,1);
  for (const [id,count] of [['switch',1],['router',4]]) {
    const [local]=rackRoutes(id,racks,[room]);
    assert.equal(local.plugs.length,count);
    for (const line of local.paths) assert.ok(Math.abs(Math.abs(line.at(-1)[0])-300)<.01);
    const group=cableMeshes([local]);
    const legs=group.children.filter(m=>m.isMesh);
    assert.equal(legs.length,4);
    assert.ok(legs.every(m=>m.userData.link===local && m.geometry.attributes.position.array.every(Number.isFinite)));
    filterCables(group,new Set(['Fibre']));
    assert.ok(group.children.every(m=>!m.visible));
    disposeCables(group);
  }
});

test('straight QSFP DAC between two switches uses one jacket and round-trips in a single rack',()=>{
  const rack={...newRack(),items:[1,2].map(n=>({type:'switch',deviceId:'s'+n,u:n*2})),
    cables:[{type:'dac',...defaults.dac,ends:[1,2].map(n=>({device:'s'+n,bank:'QSFP+',port:n}))}]};
  const saved=readLayout({version:1,rack});
  const [link]=rackRoutes('a',new Map([['a',saved]]),[]);
  assert.equal(link.paths.length,1);
  assert.equal(link.sockets.length,2);
  assert.equal(link.error,undefined);
  for (const line of [link.points,link.points.slice().reverse()]) {
    const [boot,next]=line;
    assert.ok(next[2]>boot[2]);
    assert.ok(Math.abs(next[1]-boot[1])<.04*(next[2]-boot[2]));
  }
  const [first,last]=link.ports.map(p=>p.boot);
  const mid=link.points[(link.points.length-1)/2];
  assert.ok(Math.abs(mid[1]-(first[1]+last[1])/2)<.01);
  assert.ok(Math.abs(mid[2]-first[2]-Math.abs(first[1]-last[1])/2)<.01);
});

test('adjacent DAC tails enter matched front brushes, behind the channel, in both orientations',()=>{
  const {room,racks}=fixture();
  for (const rack of racks.values()) {
    Object.assign(rack,{depth:350,inset:0});
    rack.items.push({type:'brush',u:29},{type:'brush',u:26});
  }
  room.places.push({manager:true,width:200,depth:300,height:2000,x:600,z:475,turn:0});
  for (const turn of [0,1]) {
    if (turn) for (const p of room.places) {
      p.turn=1;
      [p.x,p.z]=[p.z,1400-p.x-(p.width??600)];
    }
    const [link]=roomRoutes(room,racks);
    assert.match(link.via,/U29 passthrough → .* U29 passthrough/);
    for (const [index,p] of link.ports.entries()) {
      const entries=new Set();
      for (const line of link.paths) {
        const local=line.map(p.frame.local);
        if (index) local.reverse();
        const hole=local.find(([x,y,z])=>Math.abs(x)<200 && Math.abs(y-28.5*44.45)<.1 && Math.abs(z-175)<.1);
        assert.ok(hole);
        // No diagonal across the faceplate. Stacked SFPs split by half a lane.
        const tolerance=index?(link.cable.diameter+1)/2:0;
        for (const [x] of local.slice(0,local.indexOf(hole)+1))
          assert.ok(Math.abs(x-local[0][0])<=tolerance+1e-6);
        entries.add(hole[0]);
        const span=local.filter(([x])=>Math.abs(x)>300 && Math.abs(x)<500);
        assert.ok(span.length && span.every(([,,z])=>z< -50 && z> -100));
      }
      assert.equal(entries.size,4);
    }
  }
  racks.get('router').items.splice(1);
  assert.equal(roomRoutes(room,racks)[0].via,'Direct copper');
});

test('a 25G AOC occupies two SFP28 cages and follows the selected managers as a single optical jacket',()=>{
  const {room,racks,cable}=fixture();
  Object.assign(cable,{type:'aoc',...defaults.aoc,length:7000,managerSide:'left'});
  assert.throws(()=>readCables([cable],id=>id),/same cable type/);
  racks.get('switch').items[0].type='router';
  for (const end of cable.ends) end.bank='SFP28';
  assert.deepEqual(readCables([cable],id=>id),[cable]);
  assert.match(roomRoutes(room,racks)[0].error,/left manager/);
  for (const x of [0,2400]) room.places.push({manager:true,width:120,depth:300,height:2000,x,z:850,turn:0});
  room.places[0].x=120;
  room.places[1].x=2520;
  room.runway={width:240,left:0,right:4000,back:650,end:2900,base:2300,crossDrops:[450,2450],sideDrops:[]};
  const [link]=roomRoutes(room,racks);
  assert.equal(link.via,'overhead runway');
  assert.equal(cableFamily(link),'Fibre');
  assert.ok(link.points.some(p=>p[1]>=room.runway.base));
  for (const p of link.ports) assert.ok(link.points.map(p.frame.local).some(([x,y])=>x< -300 && x> -420 && y>1600));
  const draft=cableDraft({room,racks});
  assert.ok(draft.available(0,cable).every(p=>p.end.bank==='SFP28' && p.end.port!==cable.ends.find(e=>e.rack===p.rackId).port));
  const group=cableMeshes([link]);
  assert.equal(group.children.filter(m=>m.isMesh).length,1);
  const plain={...cable,pullTabs:false};
  assert.deepEqual(readCables([plain],id=>id),[plain]);
  assert.throws(()=>readCables([{...cable,pullTabs:1}],id=>id),/Pull tabs/);
  const noTabs=cableMeshes([{...link,cable:plain}]);
  group.updateMatrixWorld();
  noTabs.updateMatrixWorld();
  for (const p of link.ports) {
    const [x,y,z]=p.point,side=p.inverted?-1:1;
    const ray=new Raycaster(new Vector3(x,y+side*12,z+40),new Vector3(0,-side,0),0,10);
    const [hit]=ray.intersectObject(group,true);
    assert.equal(hit.object.userData.owners[hit.instanceId],link);
    assert.equal(ray.intersectObject(noTabs,true).length,0);
  }
  disposeCables(noTabs);
  disposeCables(group);
});

test('aligned automatic AOCs cross the shared manager in separate lanes without climbing to the runway',()=>{
  const {room,racks,cable}=fixture();
  const rack=racks.get('switch');
  rack.items[0].type='router';
  rack.items[0].u=30;
  Object.assign(cable,{type:'aoc',...defaults.aoc,length:1500});
  for (const end of cable.ends) Object.assign(end,{bank:'SFP28',port:1});
  room.cables.push({...cable,ends:cable.ends.map(e=>({...e,port:2}))});
  room.places.push({manager:true,width:200,depth:300,height:2000,x:600,z:475,turn:0});
  const links=roomRoutes(room,racks);
  for (const l of links) {
    assert.equal(l.via,'Shared manager');
    assert.ok(l.spare>0);
    assert.deepEqual(l.points[0],l.ports[0].boot);
    assert.deepEqual(l.points.at(-1),l.ports[1].boot);
    assert.ok(l.points.every(p=>Math.abs(p[1]-l.points[0][1])<45));
  }
  assert.notEqual(links[0].points[20][2],links[1].points[20][2]);
  room.places.pop();
  assert.ok(roomRoutes(room,racks).every(l=>l.via==='direct overhead'));
});

test('a 10G DAC uses two SFP+ cages and stays a single copper lead on export and edit',()=>{
  const cable={type:'dac10',...defaults.dac10,ends:[
    {device:'nni',bank:'SFP+',port:1},{device:'sw',bank:'SFP+',port:17}]};
  const rack={...newRack(),items:[{type:'ccr2004Fibre',deviceId:'nni',u:25},
    {type:'switch',deviceId:'sw',u:32}],cables:[cable]};
  const saved=readLayout({version:1,rack}),racks=new Map([['a',saved]]);
  assert.deepEqual(saved.cables,[cable]);
  const [link]=rackRoutes('a',racks,[]);
  assert.equal(cableFamily(link),'Copper');
  assert.equal(link.paths.length,1);
  assert.equal(link.sockets.length,2);
  assert.equal(link.used+link.spare,1000);
  const draft=cableDraft({id:'a',racks},saved.cables[0]);
  for (const i of [0,1]) {
    const options=draft.available(i,{type:'dac10'});
    assert.ok(options.every(p=>p.end.bank==='SFP+'));
    assert.ok(options.some(p=>p.end.device===cable.ends[i].device && p.end.port===cable.ends[i].port));
  }
  assert.throws(()=>readCables([{...cable,type:'dac'}]),/same cable type/);
  const managed={...cable,managerSide:'left'};
  assert.deepEqual(readCables([managed]),[managed]);
  saved.cables=[managed];
  assert.match(rackRoutes('a',racks,[])[0].error,/No left manager/);
});
