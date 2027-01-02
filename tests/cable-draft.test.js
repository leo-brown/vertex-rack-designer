import test from 'node:test';
import assert from 'node:assert/strict';
import {newRack,readLayout} from '../public/js/core/rack.js';
import {newRoom} from '../public/js/core/room.js';
import {connectionPorts} from '../public/js/core/ports.js';
import {defaults,powerLead,powerPair} from '../public/js/core/cables.js';
import {cableDraft} from '../public/js/core/cable-draft.js';
import {rackRoutes,roomRoutes} from '../public/js/core/routes.js';
import {cableMeshes,disposeCables} from '../public/js/render/connections.js';

const large={type:'power',lead:powerLead([{bank:'C19'}])};
const lead={type:'power',...defaults.power};

// Start without device IDs, as when adding catalogue items to a new design.
function fixture() {
  const rack={...newRack('Test'),items:[
    {type:'pduC13',side:'rear',u:16},{type:'pduC19',side:'rear',u:13},{type:'ups',u:9}
  ]};
  return {id:'r',racks:new Map([['r',rack]])};
}

test('route a UPS to a PDU and its first outlet to a captive feed without double booking',()=>{
  const context=fixture(),rack=context.racks.get('r'),before=structuredClone(rack);
  const input=connectionPorts(rack).find(p=>p.item.type==='pduC19' && p.end.bank==='C20');
  const draft=cableDraft(context,null,powerPair(input));
  const [load]=draft.available(1,large).filter(p=>p.item===input.item);
  assert.deepEqual(draft.initial.ends,[undefined,load.end]);
  const outlets=draft.available(0,large,load);
  assert.deepEqual(outlets.map(p=>p.label),['Outlet 9 · C19']);
  const first=draft.preview([outlets[0],load],lead);
  assert.deepEqual(rack,before);
  assert.equal(first.pending.size,2);
  assert.equal(first.next.items[0].deviceId,undefined);
  context.racks.set('r',first.next);
  const second=cableDraft(context);
  const [out]=second.available(0,large);
  const inputs=second.available(1,large,out);
  assert.equal(out.item.type,'pduC19');
  assert.equal(out.end.port,1);
  assert.deepEqual(inputs.map(p=>p.label),['Captive lead · C20','Power input · C20']);
  const [feed]=inputs;
  assert.deepEqual(powerPair(feed,out),[out,feed]);
  assert.equal(powerPair(feed,second.available(0,{type:'power',lead:powerLead([{bank:'C13'}])})[0]),undefined);
  const {next}=second.preview([out,feed],lead);
  const saved=readLayout({version:1,rack:next});
  context.racks.set('r',saved);
  const links=rackRoutes('r',context.racks,[]);
  assert.equal(links.length,2);
  assert.deepEqual(links[1].points.at(-1),links[1].ports[1].boot);
  assert.notDeepEqual(links[1].points.at(-1),feed.loose);
  const group=cableMeshes(links);
  assert.equal(group.children.length,5); // Two jackets, three removable plugs.
  assert.deepEqual([...group.userData.feeds],[saved.items.find(i=>i.type==='pduC13')]);
  disposeCables(group);
  const update=cableDraft(context,saved.cables[1]);
  assert.equal(update.available(0,large).length,8);
  assert.equal(cableDraft(context).available(0,large).length,7);
  assert.ok(!cableDraft(context).available(1,large).some(p=>p.captive));
});

test('a local power connection made in the room list stays with its rack',()=>{
  const {racks}=fixture();
  const room={...newRoom('Lab'),places:[{id:'r',x:50,z:100,turn:1}]};
  const draft=cableDraft({racks,room});
  const [source]=draft.available(0,large);
  const [feed]=draft.available(1,large,source);
  assert.ok(feed.captive);
  const {local,next,rackId,route}=draft.preview([source,feed],lead);
  assert.ok(local);
  assert.equal(rackId,'r');
  assert.ok(next.cables[0].ends.every(end=>end.rack===undefined));
  racks.set(rackId,next);
  const [placed]=roomRoutes(room,racks);
  assert.equal(placed.used,route.used);
  assert.equal(placed.ports[1].item,next.items[0]);
});

test('optical clicks retain the exact panel address and default to duplex only for free pairs',()=>{
  const rack={...newRack(),items:[{type:'ianos',u:2,deviceId:'panel'},{type:'olt',u:1,deviceId:'olt'}]};
  const context={id:'r',racks:new Map([['r',rack]])};
  const ports=connectionPorts(rack);
  const [odd,even]=ports.filter(p=>p.end.bank==='panel');
  const [first,second]=ports.filter(p=>p.end.bank==='SFP+');
  const pon=ports.find(p=>p.end.bank==='PON');
  const start=(a,b)=>cableDraft(context,null,[a,b]).initial;
  assert.equal(start(even).mode,'duplex');
  assert.equal(start(first,even).ends[1].port,2);
  assert.equal(start(even,odd).mode,'simplex');
  assert.equal(start(even,pon).mode,'simplex');
  const draft=cableDraft(context);
  const cable={type:'fibre',...defaults.fibre,length:1000,mode:'simplex'};
  const ends=[odd,first].map((p,i)=>draft.available(i,cable).find(q=>q.end.bank===p.end.bank && q.end.port===p.end.port));
  rack.cables=draft.preview(ends,cable,['LC/APC','LC/UPC']).next.cables;
  assert.equal(start(second,even).mode,'simplex');
  assert.equal(start(even,second).mode,'simplex');
});

test('Ethernet picks in a room choose the exact management jack and save in the correct layout',()=>{
  const racks=new Map(['a','b'].map(id=>[id,{...newRack(id),items:[
    {type:'router',u:12},{type:'olt',u:11},{type:'copperSwitch',u:5,side:'rear'}
  ]}]));
  const room={...newRoom('Lab'),places:[{id:'a',x:500,z:500,turn:0},{id:'b',x:1500,z:500,turn:1}]};
  const ports=id=>connectionPorts(racks.get(id),id);
  for (const [type,to] of [['olt','a'],['router','b']]) {
    const source=ports('a').find(p=>p.item.type===type && p.end.bank==='MGMT');
    const dest=ports(to).find(p=>p.end.bank==='RJ45' && p.end.port===24);
    const draft=cableDraft({racks,room},null,[source,dest]);
    const {ends,...properties}=draft.initial;
    assert.equal(properties.type,'ethernet');
    const find=(i,other)=>draft.available(i,properties,other).find(p=>p.end.device===ends[i].device && p.end.port===ends[i].port);
    const a=find(0),b=find(1,a);
    const {next,local,route}=draft.preview([a,b],{...properties,length:7000});
    assert.equal(local,to==='a');
    assert.ok(route.used>0);
    const [cable]=next.cables;
    assert.deepEqual(cable.ends.map(e=>[e.bank,e.port]),[['MGMT',1],['RJ45',24]]);
    assert.deepEqual(cable.ends.map(e=>e.rack),local?[undefined,undefined]:['a','b']);
    assert.ok(!room.cables?.length);
  }
});

test('local edits compare only installed managers without changing the original lead',()=>{
  const cable={type:'fibre',mode:'duplex',diameter:3.2,length:1000,jacket:'#ffd324',
    ends:['a','b'].map(device=>({device,bank:'SFP28',port:1,termination:'LC/UPC'}))};
  const rack={...newRack(),units:45,cables:[cable],items:[
    {type:'router',deviceId:'a',u:32},{type:'router',deviceId:'b',u:44}]};
  const racks=new Map([['r',rack]]);
  const room={...newRoom('Lab'),places:[{id:'r',x:1000,z:600,turn:0},
    {manager:true,x:800,z:600,width:200,depth:300,height:2100,turn:0}]};
  const draft=cableDraft({id:'r',racks,rooms:[room]},cable);
  const ports=cable.ends.map((e,i)=>draft.available(i,cable).find(p=>p.end.device===e.device && p.end.port===1 && p.end.bank===e.bank));
  const run=managerSide=>draft.preview(ports,{...cable,managerSide},cable.ends.map(e=>e.termination));
  const {route,lengths,next}=run('left');
  assert.deepEqual(lengths,{'':run(undefined).route.used,left:route.used});
  assert.ok(lengths.left>lengths['']);
  assert.equal(roomRoutes(room,new Map([['r',next]]))[0].used,route.used);
  assert.throws(()=>run('right'),/No right manager/);
  assert.equal(cable.managerSide,undefined);
  assert.equal(next.cables[0].length,cable.length);
});
