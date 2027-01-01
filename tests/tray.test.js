import test from 'node:test';
import assert from 'node:assert/strict';
import {frameById} from '../public/js/core/catalog.js';
import {newRack,newBay,readLayout} from '../public/js/core/rack.js';
import {trayRows,fibreLabel,trayIdentity} from '../public/js/core/tray.js';
import {cableDraft} from '../public/js/core/cable-draft.js';
import {breakoutPlan,sleevePath,fitBreakout} from '../public/js/render/breakout.js';
import {centreY,mountZ} from '../public/js/core/mounting.js';
import {equipment} from '../public/js/render/models.js';
import {filterCables} from '../public/js/render/connections.js';
import {connectionPorts} from '../public/js/core/ports.js';
import {rackRoutes,roomRoutes} from '../public/js/core/routes.js';
import {streetIntake} from '../public/js/render/runway.js';
import {newRoom} from '../public/js/core/room.js';
import {labelDefaults} from '../public/js/core/label-settings.js';
import {trayAt} from '../public/js/render/tray-picking.js';
import {Group,Ray,Vector3} from '../public/vendor/three.module.js';

const odf=frameById('cdr1500');
const bay=(name,type)=>({...newBay(name,odf),items:[{type,u:1,deviceId:name,
  cassettes:['pairedApc',...Array(type==='lisaLeft'?11:14).fill(null)]}]});

test('tray numbers are local to each row, while duplex and simplex use physical addresses',()=>{
  const rack=bay('Left','lisaLeft'),other=bay('Right','lisaRight7');
  other.items[0].trayLabels=[{code:'Y3 - 2',service:'OLT',colour:'#ffcc00'},...Array(14).fill(null)];
  const racks=new Map([['a',rack],['b',other]]);
  const ends=(a,b)=>[{rack:'a',device:'Left',port:a},{rack:'b',device:'Right',port:b}]
    .map(end=>({...end,bank:'panel',termination:'LC/APC'}));
  const room={...newRoom('Lab'),places:[{odf:odf.id,x:10,z:10,turn:0,bays:['a','b']}],
    cables:[{type:'fibre',length:6000,diameter:2,jacket:'#ffcc00',mode:'duplex',ends:ends(1,3)},
      {type:'fibre',length:6000,diameter:2,jacket:'#ffcc00',mode:'simplex',ends:ends(290,6)}]};
  const rows=trayRows(rack,'a',rack.items[0],0,roomRoutes(room,racks));
  assert.deepEqual(rows.map(r=>r.fibres.length),[24,24]);
  assert.equal(rows[0].fibres[1].link,rows[0].fibres[0].link);
  assert.equal(rows[1].fibres[1].link.cable,room.cables[1]);
  assert.equal(rows[1].fibres[0].link,undefined);
  assert.equal(fibreLabel(rows[0].fibres[1],{},labelDefaults),'Y3-2 A/4');
  assert.equal(fibreLabel(rows[1].fibres[1],{format:'code',code:'Y1'},labelDefaults),'Y1 · 2');
  const draft=cableDraft({room,racks},null,[{...rows[0].fibres[3].port,singleFibre:true}]);
  assert.equal(draft.initial.mode,'simplex');
  assert.equal(draft.initial.ends[0].port,4);
});

test('tray labels round-trip without sharing the override array',()=>{
  const rack=bay('Left','lisaLeft');
  const tag={code:'Y1',service:'Transit',colour:'#ffcc00',format:'service',fibres:Array(48).fill('')};
  tag.fibres[25]='Spare';
  rack.items[0].trayLabels=[tag,...Array(11).fill(null)];
  const restored=readLayout({version:1,rack});
  assert.deepEqual(restored.items[0].trayLabels[0],tag);
  assert.notEqual(restored.items[0].trayLabels[0].fibres,tag.fibres);
  tag.fibres.pop();
  assert.throws(()=>readLayout({version:1,rack}),/tray labels/);
});

test('a rotated bay picks the fitted slot from the front and ignores vacant slots',()=>{
  const rack=bay('Left','lisaLeft'),item=rack.items[0];
  const frame=new Group();
  frame.rotation.y=Math.PI/2;
  frame.position.set(700,74,1200);
  frame.updateMatrixWorld();
  const hit=y=>trayAt(new Ray(frame.localToWorld(new Vector3(0,y,500)),new Vector3(-1,0,0)),frame,rack,'a');
  assert.equal(hit(10).slot,0);
  assert.equal(hit(10).item,item);
  assert.equal(hit(40),undefined);
});

test('incoming legends follow the selected strand and port across repatches',()=>{
  const left=bay('Left','lisaLeft'),right=bay('Right','lisaRight7');
  const tag={code:'F 49 - 96',service:'Spine',fibres:Array(48).fill('')};
  tag.fibres[27]='Site';
  left.items[0].trayLabels=[tag];
  const olt={type:'olt',deviceId:'olt',label:'OLT A',u:12,ponStreets:{2:['West Road','East Lane']}};
  const rack={...newRack(),items:[{type:'ianos',deviceId:'panel',u:10},olt]};
  const racks=new Map([['a',left],['b',right],['c',rack]]);
  const lead=ends=>({type:'fibre',length:4000,mode:'simplex',diameter:2,jacket:'#ffcc00',ends});
  const room={...newRoom('Room'),places:[
    {odf:odf.id,x:100,z:100,turn:0,bays:['a','b']},{id:'c',x:2500,z:50,turn:0}
  ],cables:[{type:'bundle',length:9000,diameter:6,jacket:'#ffcc00',ends:[
    {rack:'b',device:'Right',bank:'trunk',port:1},{rack:'c',device:'panel',bank:'trunk',port:1}]},
    {...lead([{rack:'a',device:'Left',bank:'panel',port:291,termination:'LC/APC'},
      {rack:'b',device:'Right',bank:'panel',port:3,termination:'LC/APC'}]),mode:'duplex'}]};
  rack.cables=[lead([{device:'panel',bank:'panel',port:4,termination:'LC/APC'},
    {device:'olt',bank:'PON',port:2,termination:'SC/UPC'}])];
  const read=links=>trayRows(left,'a',left.items[0],0,links)[1].fibres.map(f=>trayIdentity(f,tag));
  for (const links of [roomRoutes(room,racks),rackRoutes('a',racks,[room])]) {
    const fibres=read(links);
    assert.equal(fibres[2].endpoint,'');
    assert.equal(fibres[3].id,'F76');
    assert.equal(fibres[3].summary,'OLT A · PON 2 · West Road +1');
    assert.deepEqual(fibres[3].streets,['West Road','East Lane']);
    assert.equal(trayIdentity(trayRows(right,'b',right.items[0],0,links)[0].fibres[2],tag),undefined);
  }
  rack.cables[0].ends[1].port=1;
  assert.equal(read(roomRoutes(room,racks))[3].summary,'OLT A · PON 1');
  rack.cables=[];
  assert.equal(read(roomRoutes(room,racks))[3].summary,'');
  assert.equal(tag.fibres[27],'Site');
  const copy=readLayout({version:1,rack}).items.find(i=>i.type==='olt');
  assert.notEqual(copy.ponStreets[2],olt.ponStreets[2]);
  olt.ponStreets[9]=['Invalid'];
  assert.throws(()=>readLayout({version:1,rack}),/PON street/);
});

test('a fitted breakout occupies U44–47, adds no sockets and follows the Fibre layer',()=>{
  const rack=bay('Incoming','lisaLeft');
  const ports=connectionPorts(rack).length;
  rack.items[0].trayLabels=[{code:'F 1 - 48',service:'Test',colour:'#ffcc00'},...Array(11).fill(null)];
  const item={type:'cdrBreakout',u:44,breakoutEntry:true,breakoutLabels:{Test:'T1'}};
  rack.items.push(item);
  assert.deepEqual(readLayout({version:1,rack}).items.at(-1),item);
  assert.equal(connectionPorts(rack).length,ports);
  assert.ok(!equipment(item.type).children.some(m=>m.userData.fibreEntry));
  assert.deepEqual(breakoutPlan(rack,item).jackets[0].trays.map(t=>t.tubes.map(t=>t.element)),[[1,2,3,4]]);
  const model=equipment(item.type,item).clone();
  fitBreakout(model,rack,item);
  const mesh=model.children.find(m=>m.userData.fibreEntry);
  assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
  filterCables(null,new Set(['Power']),[mesh]);
  assert.equal(mesh.visible,false);
  filterCables(null,new Set(['Fibre']),[mesh]);
  assert.equal(mesh.visible,true);
  item.u++;
  assert.throws(()=>readLayout({version:1,rack}));
});

test('incoming jacket order follows fitted trays across chassis and lands at each splice entry',()=>{
  const rack=bay('Left','lisaLeft'),base=rack.items[0];
  const plate={type:'cdrBreakout',u:44,breakoutEntry:true,breakoutLabels:{First:'A/1'}};
  const upper={...base,u:7,deviceId:'Upper'};
  rack.items=[upper,plate,base];
  for (const [part,services] of [[base,['First','First','First','First','Second']],[upper,['Second',null,'Third']]]) {
    part.cassettes=services.map(name=>name?'green':null);
    part.trayLabels=services.map(service=>service?{service}:null);
  }
  const {jackets,straps}=breakoutPlan(rack,plate);
  assert.deepEqual(jackets.map(j=>[j.print,j.tubes.length]),[['A/1',8],['Second',4],['Third',2]]);
  assert.deepEqual(jackets.map(j=>j.trays.map(t=>t.tubes.length)),[[4,4],[2,2],[2]]);
  assert.deepEqual(straps.filter(b=>b.wall===undefined).map(b=>b.jacket),[0,1,2]);
  const wallBands=straps.filter(b=>b.wall!==undefined);
  assert.ok(wallBands.length>0);
  for (const band of wallBands) assert.ok(Math.abs(band.centre.x-band.depth/2-1.55-band.wall)<1e-6);
  const tubes=jackets.flatMap(j=>j.tubes);
  for (const [i,t] of tubes.entries()) {
    assert.equal(t.port.end.bank,'trunk');
    assert.ok(!i || t.end.y>=tubes[i-1].end.y);
    assert.equal(t.half,i%2);
    const path=sleevePath(t);
    assert.ok(path.some(p=>p.equals(t.join)) && path.some(p=>p.equals(t.leave)));
    assert.equal(t.join.x,t.leave.x);
    assert.equal(t.join.z,t.leave.z);
    assert.ok(path.at(-1).equals(t.end));
    if (t.half===0) continue;
    const previous=tubes[i-1];
    assert.equal(previous.port,t.port);
    assert.ok(t.end.distanceTo(previous.end)>t.radius*2);
    const p=t.end.clone().lerp(previous.end,.5).add(new Vector3(0,centreY(plate),mountZ(rack,plate)));
    assert.ok(p.distanceTo(new Vector3(...t.port.point))<1e-6);
  }
  upper.cassettes[0]=null;
  assert.equal(breakoutPlan(rack,plate).jackets[1].tubes.length,2);
  plate.breakoutEntry=false;
  assert.equal(breakoutPlan(rack,plate).jackets.length,0);
});

test('street cables clear the back of the runway and meet their jacket ends',()=>{
  const room={width:5514,height:2700,runway:{base:2300,width:240,back:490}};
  const ends=Array.from({length:8},(_,i)=>new Vector3(2015+42*i,2220,485));
  const intake=streetIntake(room,ends);
  const {basket,cables}=intake;
  assert.equal(cables.children.length,ends.length);
  for (const [i,cable] of cables.children.entries()) {
    const {path,radius}=cable.geometry.parameters;
    assert.ok(path.getPoint(0).x<0 && path.getPoint(0).y>room.runway.base+90);
    assert.ok(path.getPoint(1).distanceTo(ends[i])<1e-6);
    for (const p of path.getSpacedPoints(350))
      assert.ok(p.z+radius<365 || p.y+radius<2293);
  }
  filterCables(null,new Set(['Power']),[cables]);
  assert.ok(!cables.visible && basket.visible);
  intake.dispose();
  assert.equal(streetIntake(room,[]),null);
  assert.equal(streetIntake({...room,runway:null},ends),null);
});
