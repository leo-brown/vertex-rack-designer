import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Color,Matrix4} from '../public/vendor/three.module.js';
import {devices} from '../public/js/core/catalog.js';
import {deviceKey,deviceStore,simulatedDevices} from '../public/js/core/device-state.js';
import {connectionPorts} from '../public/js/core/ports.js';
import {newRack} from '../public/js/core/rack.js';
import {newRoom} from '../public/js/core/room.js';
import {rackRoutes,roomRoutes} from '../public/js/core/routes.js';
import {indicatorLayout,monitorIndicators} from '../public/js/render/indicators.js';

// Two identical models in different racks can reuse the same rack-local ID.
test('room and cropped rack links drive only the connected fibre ports',()=>{
  const a={type:'router',u:1,deviceId:'r',guid:'one'};
  const b={...a,guid:'two'},spare={type:'router',u:4};
  const racks=new Map([['a',{...newRack('A'),items:[a,spare]}],['b',{...newRack('B'),items:[b]}]]);
  const room={...newRoom('Test'),places:[{id:'a',x:100,z:0,turn:0},{id:'b',x:900,z:0,turn:1}],
    cables:[{type:'fibre',mode:'duplex',length:7000,diameter:3,jacket:'#ffdd00',
      ends:['a','b'].map(rack=>({rack,device:'r',port:2,termination:'LC/UPC'}))}]};
  const before=structuredClone([room,racks]);
  const store=deviceStore(),draws=[.2,.9,.1];
  const source=simulatedDevices(store,[a,b,spare],roomRoutes(room,racks),()=>draws.shift());
  const link={bank:'QSFP28',port:2,link:true,activity:false};
  assert.deepEqual(store.read('one'),{supplies:[true,true],ports:[link]});
  assert.deepEqual(store.read(deviceKey(spare)),{supplies:[true,true],ports:[]});
  source.tick();
  assert.deepEqual(store.read('one').ports,[{...link,activity:true}]);
  assert.deepEqual(store.read('two').ports,[link]);
  source.tick();
  assert.deepEqual(store.read('one').ports,[link]);
  assert.equal(store.read('two').ports[0].activity,true);
  const local=deviceStore();
  simulatedDevices(local,[b],rackRoutes('b',racks,[room]));
  assert.deepEqual(local.read('two').ports,[link]);
  assert.equal(local.read('one'),undefined);
  assert.deepEqual([room,racks],before);
  room.cables=[];
  assert.equal(simulatedDevices(local,[b],rackRoutes('b',racks,[room])).tick,null);
  assert.deepEqual(local.read('two'),{supplies:[true,true],ports:[]});
});

test('every active optical port has the right lamps and supply count',()=>{
  for (const [type,model] of Object.entries(devices)) {
    const g=model.geometry;
    if (g.kind!=='network') continue;
    const item={type,u:1},lenses=indicatorLayout(g),store=deviceStore();
    simulatedDevices(store,[item],[]);
    assert.deepEqual(store.read(item).supplies,model.sockets.map(()=>true));
    const supplies=lenses.filter(l=>l.supply).map(l=>l.supply).sort();
    if (!model.status) assert.deepEqual(supplies,model.sockets.map((_,i)=>i+1),type);
    const ports=connectionPorts({...newRack('Lab'),items:[item]});
    for (const {type:medium,end:{bank='QSFP28',port}} of ports) {
      const kinds=lenses.filter(l=>l.bank===bank && l.port===port).map(l=>l.kind).sort();
      if (medium!=='fibre') assert.deepEqual(kinds,[]);
      else assert.deepEqual(kinds,type==='olt'?['combined']:['activity','link'],type+' '+bank+' '+port);
    }
    assert.equal(new Set(lenses.map(l=>[l.x,l.y].join(','))).size,lenses.length);
  }
});

test('local fibre lights both ends while copper, passive panels and broken routes stay dark',()=>{
  const olt={type:'olt',u:1,secondPsu:true,deviceId:'a'};
  const router={type:'ccr2004Fibre',u:2,deviceId:'b'};
  const panel={type:'ianos',u:3,deviceId:'c'};
  const items=[olt,router,panel];
  const cables=[{type:'fibre',mode:'simplex',length:3000,diameter:2,jacket:'#ffdd00',ends:[
    {device:'a',bank:'PON',port:5,termination:'SC/UPC'},{device:'b',bank:'SFP28',port:2,termination:'LC/UPC'}]},
    {type:'ethernet',length:3000,diameter:6,jacket:'#999999',ends:['a','b'].map(device=>({device,bank:'MGMT',port:1}))}];
  const rack={...newRack('Test'),items,cables};
  const links=rackRoutes('a',new Map([['a',rack]]),[]);
  const store=deviceStore();
  simulatedDevices(store,items,links);
  assert.deepEqual(store.read(olt).supplies,[true,true]);
  assert.deepEqual(store.read(olt).ports,[{bank:'PON',port:5,link:true,activity:false}]);
  assert.deepEqual(store.read(router).ports,[{bank:'SFP28',port:2,link:true,activity:false}]);
  assert.equal(store.read(panel),undefined);
  links[0].error='Missing endpoint';
  assert.equal(simulatedDevices(store,items,links).tick,null);
  assert.deepEqual(store.read(olt).ports,[]);
});

test('a replacement source updates a single PSU and activity without rebuilding the chassis',()=>{
  const item={type:'router',guid:'a'},object=new Group();
  let store,closed=false,renders=0;
  const monitor=monitorIndicators({},()=>renders++,s=>{
    store=s;
    return {close(){closed=true;}};
  });
  monitor.add(object,item);
  monitor.start([]);
  const mesh=object.getObjectByName('Device LEDs');
  const port={bank:'QSFP28',port:2,link:true,activity:true};
  store.ingest('a',{supplies:[false,true],ports:[port]});
  assert.equal(mesh.count,3);
  const matrix=new Matrix4();
  mesh.getMatrixAt(0,matrix);
  assert.equal(matrix.elements[13],-3); // PWR 2
  const colours=Array.from({length:3},(_,i)=>{
    const tint=new Color();
    mesh.getColorAt(i,tint);
    return tint.getHex();
  });
  assert.deepEqual(colours,[0x009dff,0x00f573,0xffad16]);
  store.ingest('a',{supplies:[true,false],ports:[]});
  assert.equal(mesh.count,1);
  mesh.getMatrixAt(0,matrix);
  assert.equal(matrix.elements[13],-8); // PWR 1
  store.ingest('a',{supplies:[false,false],ports:[port]});
  assert.equal(mesh.count,0);
  monitor.clear();
  store.ingest('a',{supplies:[true,true],ports:[]});
  assert.ok(closed);
  assert.equal(renders,3);
  assert.equal(mesh.count,0);
  mesh.dispose();
});
