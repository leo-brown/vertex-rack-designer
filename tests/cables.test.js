import test from 'node:test';
import assert from 'node:assert/strict';
import {newRack,newBay,readLayout} from '../rack.js';
import {newRoom,odf,readRoom,roomFile,checkRoom} from '../room.js';
import {connectionPorts,forMode} from '../ports.js';
import {cableSpec,readCables,portKey} from '../cables.js';
import {rackRoutes,roomRoutes} from '../routes.js';
import {cableMeshes,highlightCable,disposeCables} from '../render/connections.js';

const fibre=(ends,mode='simplex')=>({type:'fibre',length:3000,diameter:2.1,jacket:'#de2380',mode,ends});
const ethernet=ends=>({type:'ethernet',length:2000,diameter:5.7,jacket:'#5345ff',ends});
const item=(type,u=1,extra={})=>({type,u,deviceId:type,...extra});
const rackWith=(...items)=>({...newRack('Lab'),items});

test('all optical and data banks have unique addresses and console sockets stay excluded',()=>{
  for (const [type,optical,copper] of [
    ['router',14,1],['ccr2004',2,16],['ccr2004Fibre',14,1],['switch',26,1],
    ['crs518',18,1],['copperSwitch',2,24],['olt',10,1],['rs822rp',0,4],
    ['coupler',0,48],['fibre',144,0],['fibreApc',144,0]
  ]) {
    const ports=connectionPorts(rackWith(item(type)));
    assert.equal(ports.filter(p=>p.type==='fibre').length,optical,type);
    assert.equal(ports.filter(p=>p.type==='ethernet').length,copper,type);
    assert.equal(new Set(ports.map(p=>portKey(p.end))).size,ports.length);
    assert.ok(ports.every(p=>p.point.every(Number.isFinite)));
  }
});

test('active modules, empty bays and duplex occupancy agree across room and rack',()=>{
  const rack=rackWith(item('ianos',1,{modules:[null,'A',null,null,null,null]}),item('olt',2));
  const ports=connectionPorts(rack);
  const sockets=ports.filter(p=>p.end.bank==='panel');
  assert.equal(sockets.length,24);
  assert.equal(sockets[0].end.port,25);
  assert.equal(forMode(sockets[1],'duplex'),null);
  assert.match(forMode(sockets[0],'duplex').title,/A · 1–2/);
  const end={...sockets[0].end,termination:'LC/APC'};
  const optic={device:'olt',bank:'PON',port:1,termination:'SC/UPC'};
  const cable=fibre([end,optic],'duplex');
  const second=fibre([{...end,port:26},{...optic,port:2}]);
  assert.throws(()=>readCables([cable,second]),/one cable/);
  assert.equal(readCables([{...cable,mode:'simplex'},second]).length,2);
  const racks=new Map([['a',{...rack,cables:[cable]}],['b',rackWith(item('olt'))]]);
  const room={...newRoom('Lab'),places:[{id:'a',x:0,z:0,turn:0},{id:'b',x:900,z:0,turn:0}],
    cables:[fibre(second.ends.map((e,i)=>({...e,rack:i?'b':'a'})))]};
  assert.throws(()=>checkRoom(room,racks),/already/);
  const [link]=rackRoutes('a',racks,[]);
  assert.equal(link.ports[0].termination,'LC/APC');
  assert.equal(link.ports[1].termination,'SC/UPC');
  assert.ok(link.points);
  end.termination='LC/UPC';
  assert.match(rackRoutes('a',racks,[])[0].error,/Incompatible/);
});

test('reject mixed media, invalid terminations, colours and dimensions',()=>{
  const ends=[{device:'one',port:1,bank:'SFP+',termination:'SC/APC'},
    {device:'two',port:1,bank:'MGMT'}];
  for (const c of [fibre(ends),ethernet(ends)]) assert.throws(()=>readCables([c]),/same cable type/);
  const cable=fibre([ends[0],{...ends[0],port:2}]);
  assert.deepEqual(readCables([cable]),[cable]);
  for (const overrides of [{jacket:'red'},{diameter:0},{diameter:NaN},{mode:'triple'}])
    assert.throws(()=>readCables([{...cable,...overrides}]));
  cable.ends[0].termination='LC/other';
  assert.throws(()=>readCables([cable]),/fibre ends/);
});

test('rear Ethernet runs round the frame with one jacket and survives export and highlight',()=>{
  const rack=rackWith(item('rs822rp'),item('ccr2004',8));
  rack.cables=[ethernet([{device:'rs822rp',bank:'LAN',port:2},{device:'ccr2004',bank:'RJ45',port:16}])];
  assert.deepEqual(readLayout({version:1,rack}),rack);
  const [link]=rackRoutes('a',new Map([['a',rack]]),[]);
  assert.equal(link.ports[0].sign,-1);
  assert.ok(link.points.some(p=>Math.abs(p[0])>rack.width/2));
  const group=cableMeshes([link]),strands=group.children.filter(o=>o.isMesh);
  assert.equal(strands.length,1);
  assert.equal(strands[0].geometry.parameters.radius,2.85);
  highlightCable(group,link);
  highlightCable(group,null);
  assert.equal(strands[0].material.color.getHexString(),'5345ff');
  disposeCables(group);
});

test('routed ODF patch and rear splice share a cassette and trace corresponding fibres',()=>{
  const bay=(name,type)=>({...newBay(name),items:[item(type,1,{cassettes:['white',...Array(11).fill(null)]})]});
  const racks=new Map([['a',bay('Incoming','lisaLeft')],['b',bay('Outgoing','lisaRight')],
    ['c',rackWith(item('ianos',3,{modules:['',null,null,null,null,null]}))]]);
  const patch=fibre(['a','b'].map((rack,i)=>({rack,device:i?'lisaRight':'lisaLeft',bank:'panel',
    port:i?23:1,termination:i?'LC/APC':'SC/UPC'})),'duplex');
  const bundle={type:'bundle',diameter:6,length:9000,jacket:'#ffcf10',ends:[
    {rack:'b',device:'lisaRight',bank:'trunk',port:1},{rack:'c',device:'ianos',bank:'trunk',port:1}]};
  const room={...newRoom('Room'),places:[{odf:odf.id,x:50,z:100,turn:1,bays:['a','b'],doors:[false,false,false]},
    {id:'c',x:2500,z:50,turn:0}],cables:[patch,bundle]};
  const restored=readRoom(roomFile(room,racks),racks);
  assert.deepEqual(restored.cables,room.cables);
  const [link,trunk]=roomRoutes(restored,racks);
  assert.equal(link.via,'ODF spools');
  assert.match(link.splices[0].title,/23–24/);
  assert.equal(link.splices[0].cable,trunk.cable);
  assert.ok(trunk.points);
  assert.equal(link.ports[0].normal[0],1);
  assert.equal(rackRoutes('b',racks,[room])[0].plugs[0].termination,'LC/APC');
  const group=cableMeshes([link,trunk]);
  assert.equal(group.children.filter(m=>m.isMesh).length,3);
  disposeCables(group);
  racks.get('b').items[0].cassettes[0]=null;
  assert.ok(roomRoutes(room,racks).every(r=>r.error));
});

test('unmodified legacy 100G leads retain their saved shape',()=>{
  const old={type:'duplex-lc-upc',length:7000,ends:['one','two'].map(device=>({device,port:2}))};
  assert.deepEqual(readCables([old]),[old]);
  assert.equal(cableSpec(old).mode,'duplex');
  assert.equal(cableSpec(old).ends[1].termination,'LC/UPC');
});
