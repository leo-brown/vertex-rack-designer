import test from 'node:test';
import assert from 'node:assert/strict';
import {frameById} from '../public/js/core/catalog.js';
import {newBay,newRack} from '../public/js/core/rack.js';
import {newRoom} from '../public/js/core/room.js';
import {roomRoutes} from '../public/js/core/routes.js';
import {fibreMap} from '../public/js/core/fibre-map.js';

// Use reversed leads and different row offsets at the two ends of the bundle.
function fixture() {
  const odf=frameById('cdr1500');
  const bay=(side,type)=>({...newBay(side,odf),items:[{type,deviceId:'tray',u:1,
    cassettes:['green',...Array(11).fill(null)],trayLabels:[{service:'Spine',code:'F 25 - 48',fibres:['West','East']}]}]});
  const fibre=(ends,mode='simplex')=>({type:'fibre',mode,ends,diameter:2,length:5000,jacket:'#ffd324'});
  const leads=[1,2].map(port=>fibre([
    {device:'panel',bank:'panel',port:24+port,termination:'LC/APC'},
    {device:'olt',bank:'PON',port,termination:'SC/UPC'}]));
  const rack={...newRack('Rack'),items:[{type:'olt',deviceId:'olt',u:5,label:'OLT 1'},
    {type:'ianos',deviceId:'panel',u:3,modules:['','',null,null,null,null]}],cables:leads};
  const racks=new Map([['in',bay('Left','lisaLeft')],['out',bay('Right','lisaRight')],['r',rack]]);
  const bundle={type:'bundle',diameter:6,length:9000,jacket:'#ffcf10',ends:[
    {rack:'r',device:'panel',bank:'trunk',port:2},{rack:'out',device:'tray',bank:'trunk',port:1}]};
  const patch=fibre(['out','in'].map(rack=>({rack,device:'tray',bank:'panel',port:1,termination:'LC/APC'})),'duplex');
  const room={...newRoom('Lab'),places:[{odf:odf.id,x:50,z:100,turn:0,bays:['in','out']},
    {id:'r',x:2500,z:50,turn:0}],cables:[bundle,patch]};
  return {room,racks,rack,patch,read:()=>fibreMap(room,racks,roomRoutes(room,racks))};
}

test('incoming routes preserve both duplex strands, panel offsets and rack-local endpoints',()=>{
  const {room,racks,read}=fixture(),before=structuredClone([room,racks]);
  const [group]=read();
  assert.equal(group.rows.length,24);
  assert.equal(group.routed,2);
  assert.deepEqual(group.rows.slice(0,2).map(row=>[row.number,row.node,...row.via.map(p=>p.end.port),
    row.destination.deviceName,row.destination.label]),[[25,'West',1,25,'OLT 1','PON 1'],[26,'East',2,26,'OLT 1','PON 2']]);
  assert.equal(group.rows[2].status,'Unpatched');
  assert.deepEqual([room,racks],before);
});

test('a removed lead, an absent bundle and a broken cross-patch stop at their last known port',()=>{
  const {room,rack,patch,read}=fixture();
  rack.cables.shift();
  let [group]=read();
  assert.equal(group.routed,1);
  assert.equal(group.rows[0].status,'Partial');
  assert.equal(group.rows[0].via.length,2);
  room.cables=[patch];
  assert.equal(read()[0].rows[0].via.length,1);
  patch.ends[0].device='missing';
  assert.equal(read()[0].rows[0].status,'Broken');
});

test('tray ranges from separate chassis form one cable, including unpatched and unnamed fibres',()=>{
  const {racks,read}=fixture(),items=racks.get('in').items;
  items.push({...items[0],deviceId:undefined,u:7,trayLabels:[{code:'F 01–24',service:'Spine'}]});
  const [group]=read();
  assert.deepEqual(group.rows.map(row=>row.number),Array.from({length:48},(_,i)=>i+1));
  assert.equal(group.rows[0].incoming.item.u,7);
  assert.equal(group.rows[24].node,'West');
  items[1].trayLabels=[];
  assert.equal(read().length,2);
  assert.deepEqual(fibreMap(newRoom('Empty'),new Map(),[]),[]);
});

test('evidence follows an incoming socket across repatches, imports and deletions',async()=>{
  const {setFibreNote,readLayout,fibreNoteLimit}=await import('../public/js/core/rack.js');
  const {racks,room,read}=fixture();
  const initial=racks.get('in'),item=initial.items[0];
  item.trayLabels=undefined;
  const [a,b,spare]=read()[0].rows;
  assert.deepEqual([a.pairPort,b.pairPort,spare.pairPort],[2,1,undefined]);
  const changed=setFibreNote(initial,item,[1,a.pairPort],'  Will · 5 June\nF5/F6  ');
  assert.equal(item.fibreNotes,undefined);
  const copy=readLayout({version:1,rack:changed});
  assert.notEqual(copy.items[0].fibreNotes,changed.items[0].fibreNotes);
  racks.set('in',copy);
  room.cables=[];
  assert.deepEqual(read()[0].rows.slice(0,3).map(r=>r.note),['Will · 5 June\nF5/F6','Will · 5 June\nF5/F6','']);
  assert.equal(read()[0].rows[0].pairPort,undefined);
  assert.throws(()=>setFibreNote(copy,copy.items[0],[1],'a'.repeat(fibreNoteLimit+1)),/Invalid fibre notes/);
  assert.equal(setFibreNote(copy,copy.items[0],[1,2],' ').items[0].fibreNotes,undefined);
});

test('service IDs persist on input sockets and follow only the patched strand',async()=>{
  const {setFibreService,readLayout}=await import('../public/js/core/rack.js');
  const {rackRoutes}=await import('../public/js/core/routes.js');
  const {printedLabel,labelDefaults}=await import('../public/js/core/label-settings.js');
  const {racks,room,read,rack,patch}=fixture();
  const initial=racks.get('in'),item=initial.items[0];
  item.trayLabels=undefined;
  const changed=setFibreService(initial,item,[1],' #00123 ');
  const copy=readLayout({version:1,rack:changed});
  assert.equal(item.fibreServices,undefined);
  assert.notEqual(copy.items[0].fibreServices,changed.items[0].fibreServices);
  assert.throws(()=>setFibreService(initial,item,[1],'#123 other'),/numeric/);
  assert.throws(()=>setFibreService(initial,item,['panel'],'123'),/Invalid fibre/);
  racks.set('in',setFibreService(copy,copy.items[0],[2],'456'));
  assert.deepEqual(read()[0].rows.slice(0,2).map(r=>r.serviceId),['00123','456']);
  const links=roomRoutes(room,racks);
  const route=cable=>links.find(l=>l.cable===cable);
  assert.equal(route(room.cables[0]).serviceIds,undefined);
  assert.deepEqual(route(patch).serviceIds,['00123','456']);
  assert.deepEqual(route(rack.cables[1]).serviceIds,['456']);
  const lead=route(rack.cables[0]);
  assert.deepEqual(lead.serviceIds,['00123']);
  assert.deepEqual(rackRoutes('r',racks,[room])[0].serviceIds,lead.serviceIds);
  const label=profile=>printedLabel(lead,labelDefaults,profile).lines;
  assert.equal(label().join(' ').match(/#00123/g).length,1);
  assert.equal(label({lineA:'My text'})[0],'My text');
  assert.match(label({lineA:'My text'})[1],/#00123/);
  assert.deepEqual(label({lineA:'one',lineB:'two'}),['one','two']);
  assert.equal(label({lineB:'Port #00123'}).join(' ').match(/#00123/g).length,1);
  racks.set('in',setFibreService(initial,item,[1,2],'789'));
  assert.deepEqual(roomRoutes(room,racks).find(l=>l.cable===patch).serviceIds,['789']);
  patch.ends[1].port=3;
  assert.ok(roomRoutes(room,racks).every(l=>!l.serviceIds));
  const updated=racks.get('in');
  assert.equal(setFibreService(updated,updated.items[0],[1,2],'').items[0].fibreServices,undefined);
});
