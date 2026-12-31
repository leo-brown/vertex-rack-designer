import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Color,Matrix4} from '../public/vendor/three.module.js';
import {devices} from '../public/js/core/catalog.js';
import {deviceKey,deviceStore,simulatedDevices} from '../public/js/core/device-state.js';
import {connectionPorts,networkPorts} from '../public/js/core/ports.js';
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
      else assert.deepEqual(kinds,bank==='PON'?['link']:type==='olt'?['combined']:['activity','link'],type+' '+bank+' '+port);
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
  const flashes=new Map();
  const traffic={
    add:(mesh,lens)=>lens,
    set:(lens,on)=>flashes.set(lens,on),
    remove:lens=>flashes.delete(lens),
    clear:()=>flashes.clear()
  };
  const monitor=monitorIndicators(()=>renders++,traffic,s=>{
    store=s;
    return {close(){closed=true;}};
  });
  monitor.add(object,item);
  monitor.start([]);
  const [mesh,links]=object.children.filter(m=>m.name==='Device LEDs');
  const port={bank:'QSFP28',port:2,link:true,activity:true};
  store.ingest('a',{supplies:[false,true],ports:[port]});
  assert.equal(mesh.count,1);
  assert.equal(links.count,1);
  const matrix=new Matrix4();
  mesh.getMatrixAt(0,matrix);
  assert.equal(matrix.elements[13],-3); // PWR 2
  const tint=new Color();
  mesh.getColorAt(0,tint);
  assert.equal(tint.getHex(),0x009dff);
  links.getColorAt(0,tint);
  assert.equal(tint.getHex(),0x00f573);
  const lens=flashes.keys().next().value;
  assert.equal(lens.port,2);
  assert.equal(lens.kind,'activity');
  assert.equal(flashes.get(lens),true);
  const version=links.instanceMatrix.version;
  store.ingest('a',{supplies:[false,true],ports:[{...port,activity:false}]});
  assert.equal(flashes.get(lens),false);
  assert.equal(links.instanceMatrix.version,version);
  assert.equal(renders,1);
  store.ingest('a',{supplies:[true,false],ports:[]});
  assert.equal(links.count,0);
  assert.equal(flashes.size,0);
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
  links.dispose();
});

test('MikroTik arrows point to their own socket and CCR2004 SFP+ lamps are square',()=>{
  for (const {geometry:g,brand,model} of Object.values(devices)) {
    if (g.kind!=='network') continue;
    const lenses=indicatorLayout(g);
    for (const lens of lenses) {
      if (lens.supply || brand!=='MikroTik') assert.ok(!lens.direction,model);
    }
    if (brand!=='MikroTik') continue;
    networkPorts(g,(bank,port,title,x,y)=>{
      for (const lens of lenses.filter(l=>l.bank===bank && l.port===port)) {
        const square=model.startsWith('CCR2004') && bank==='SFP+';
        assert.equal(lens.shape,square?'squares':'arrows',model+' '+title);
        assert.equal(lens.direction,square?0:Math.sign(y-lens.y),model+' '+title);
      }
    });
  }
  const stack=indicatorLayout(devices.router.geometry).filter(l=>l.bank==='SFP28' && l.port<=2);
  assert.deepEqual(stack.map(l=>l.direction),[-1,-1,1,1]);
  const pair=indicatorLayout(devices.ccr2004Fibre.geometry).filter(l=>l.bank==='SFP28').sort((a,b)=>a.x-b.x);
  assert.deepEqual(pair.map(l=>[l.port,l.direction]),[[1,-1],[2,1],[1,-1],[2,1]]);
});

test('12 flashes per second uses 24 samples with dark intervals between flashes',()=>{
  const store=deviceStore(),item={type:'router'};
  const links=[{ports:[{type:'fibre',item,end:{port:1}}]}];
  const source=simulatedDevices(store,[item],links,()=>0);
  assert.equal(source.interval,1000/24);
  for (let i=0;i<24;i++) {
    source.tick();
    assert.equal(store.read(item).ports[0].activity,i%2===0);
  }
});

test('PON lenses stay white without a timer or overlay, including alongside active uplinks',()=>{
  const item={type:'olt'},store=deviceStore(),object=new Group();
  const ports=['PON','SFP+'].map(bank=>({type:'fibre',item,end:{bank,port:1}}));
  assert.equal(simulatedDevices(store,[item],[{ports:[ports[0]]}]).tick,null);
  const source=simulatedDevices(store,[item],[{ports}],()=>0);
  source.tick();
  assert.deepEqual(store.read(item).ports.map(p=>p.activity),[false,true]);
  const monitor=monitorIndicators(()=>{},{add:()=>assert.fail('unexpected flash'),clear(){}},s=>{
    s.ingest(item,{supplies:[true],ports:[{bank:'PON',port:1,link:true,activity:true}]});
    return {};
  });
  monitor.add(object,item);
  monitor.start([]);
  const lamp=object.children.find(m=>m.count);
  const tint=new Color();
  lamp.getColorAt(lamp.count-1,tint);
  assert.equal(tint.getHex(),0xffffff);
  monitor.clear();
});
