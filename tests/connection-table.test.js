import test from 'node:test';
import {frameById} from '../public/js/core/catalog.js';
import assert from 'node:assert/strict';
import {insert,newBay,readLayout} from '../public/js/core/rack.js';
import {connectionPorts} from '../public/js/core/ports.js';
import {fibre} from '../public/js/core/cables.js';
import {updateLeads} from '../public/js/editor/connection-table.js';

const odf=frameById('cdr1500');

test('a custom insert survives export without changing slot numbers or adaptor polish',()=>{
  const rack=insert(newBay('Bay',odf),'lisaRight7',1);
  const chassis=rack.items[0];
  chassis.cassettes[4]='green';
  const tag={code:'A-05',service:'Lab',colour:'#aa1234'};
  chassis.trayLabels=Array(15).fill(null);
  chassis.trayLabels[4]=tag;
  const restored=readLayout({version:1,rack});
  const [trunk,first,...others]=connectionPorts(restored);
  assert.equal(trunk.end.port,5);
  assert.equal(first.end.port,97);
  assert.equal(others.at(-1).end.port,120);
  assert.equal(first.defaultEnd,'LC/APC');
  assert.match(trunk.label,/A-05 · Lab/);
  assert.deepEqual(first.tag,tag);
  assert.notEqual(first.tag,tag);
  for (const bad of [{colour:'red'},{service:'a'.repeat(33)},{code:null}]) {
    chassis.trayLabels[4]={...tag,...bad};
    assert.throws(()=>readLayout({version:1,rack}),/tray labels/);
  }
  chassis.trayLabels[4]=tag;
  chassis.cassettes[4]=null;
  assert.throws(()=>readLayout({version:1,rack}),/tray labels/);
});

test('multi-row edits keep legacy links, original order and addresses intact',()=>{
  const cables=[1,2,3].map(port=>({type:fibre.id,length:3000,ends:['a','b'].map(rack=>({rack,device:'core',port}))}));
  const room={cables},changes=new Map([[cables[0],{length:5000}],[cables[2],{diameter:5,jacket:'#123456'}]]);
  const saved=updateLeads(room,changes,true);
  assert.equal(saved.cables[0].length,5000);
  assert.equal(saved.cables[0].ends[1].termination,'LC/UPC');
  assert.equal(saved.cables[1],cables[1]);
  assert.equal(saved.cables[2].diameter,5);
  assert.equal(saved.cables[2].jacket,'#123456');
  assert.deepEqual(saved.cables.map(c=>c.ends[0].port),[1,2,3]);
  changes.set(cables[2],{length:0});
  assert.throws(()=>updateLeads(room,changes,true),/Invalid cable/);
  assert.equal(cables[0].length,3000);
});

test('bare fibres feed the ODF from the side and fall back to the rear on unmanaged racks',async()=>{
  const {roomRoutes}=await import('../public/js/core/routes.js');
  const {newRoom}=await import('../public/js/core/room.js');
  const {newRack}=await import('../public/js/core/rack.js');
  const bay=insert(newBay('Bay',odf),'lisaRight7',1);
  bay.items[0].deviceId='chassis';
  bay.items[0].cassettes[0]='green';
  const rack=insert(newRack('Rack'),'ianos',5);
  rack.items[0].deviceId='panel';
  const racks=new Map([['a',newBay('Left',odf)],['b',bay],['c',rack]]);
  const room={...newRoom('Lab'),places:[
    {odf:odf.id,x:600,z:400,turn:0,bays:['a','b'],doors:[false,false,false]},
    {id:'c',x:3100,z:400,turn:0}],
    runway:{width:240,left:400,right:4600,back:600,end:3600,base:2350,centre:null,
      crossDrops:[950,3500],sideDrops:[1200,2800],supports:false},
    cables:[{type:'bundle',diameter:6,length:12000,jacket:'#ffdb20',ends:[
      {rack:'b',device:'chassis',bank:'trunk',port:1},{rack:'c',device:'panel',bank:'trunk',port:1}]}]};
  const [link]=roomRoutes(room,racks);
  assert.equal(link.via,'overhead runway');
  for (const [i,p] of link.ports.entries()) {
    const path=i?[...link.points].reverse():link.points;
    const above=path.findIndex(v=>v[1]>=p.frame.top);
    assert.ok(above>0);
    if (i) assert.ok(path.slice(0,above).every(v=>v[2]<p.point[2]));
    else {
      assert.equal(p.normal[0],1);
      assert.ok(path.some(v=>v[0]>p.point[0]+55 && v[1]<p.frame.top));
    }
  }
});

import {pendingHandoffs} from '../public/js/editor/connection-table.js';

test('private optical handoffs survive import and join the right physical bank once',()=>{
  const item={type:'crs310',label:'Building',u:12,fibreNotes:{'SFP+ 1':'Exchange',uplink:'Peer only'}};
  const source={version:1,rack:{name:'Kitchen',style:'four-post',units:12,width:600,depth:500,inset:42,items:[item]}};
  const rack=readLayout(source),racks=new Map([['k',rack]]);
  const ports=connectionPorts(rack);
  assert.equal(ports.filter(p=>p.type==='fibre').length,9);
  assert.equal(ports.find(p=>p.end.bank==='SFP').handoff,undefined);
  const link=ports.find(p=>p.handoff==='Exchange');
  assert.equal(link.end.bank,'SFP+');
  assert.equal(pendingHandoffs(racks,['k'],[]).length,2);
  assert.deepEqual(pendingHandoffs(racks,['k'],[{ports:[link]}]).map(row=>row.note),['Peer only']);
  for (const key of ['SFP+ 5','RJ45 1','panel','bad']) {
    item.fibreNotes={[key]:'Bad port'};
    assert.throws(()=>readLayout(source),/fibre notes/);
  }
});
