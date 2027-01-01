import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Color,Matrix4,PerspectiveCamera} from '../public/vendor/three.module.js';
import {devices,frameById} from '../public/js/core/catalog.js';
import {deviceKey,deviceStore,simulatedDevices} from '../public/js/core/device-state.js';
import {readCables} from '../public/js/core/cables.js';
import {connectionPorts,networkLayout,networkPorts} from '../public/js/core/ports.js';
import {newBay,newRack} from '../public/js/core/rack.js';
import {newRoom} from '../public/js/core/room.js';
import {rackRoutes,roomRoutes} from '../public/js/core/routes.js';
import {indicatorLayout,monitorIndicators,filmTraffic} from '../public/js/render/indicators.js';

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

test('optical ports and equipped copper banks have the right lamps and supply count',()=>{
  for (const [type,model] of Object.entries(devices)) {
    const g=model.geometry;
    if (g.kind!=='network') continue;
    const item={type,u:1},lenses=indicatorLayout(g),store=deviceStore();
    simulatedDevices(store,[item],[]);
    assert.deepEqual(store.read(item).supplies,model.sockets.map(()=>true));
    const supplies=lenses.filter(l=>l.supply).map(l=>l.supply).sort();
    if (!model.status) assert.deepEqual(supplies,model.sockets.map((_,i)=>i+1),type);
    const ports=connectionPorts({...newRack('Lab'),items:[item]});
    for (const {type:medium,linkLight,end:{bank='QSFP28',port}} of ports) {
      const kinds=lenses.filter(l=>l.bank===bank && l.port===port).map(l=>l.kind).sort();
      if (medium!=='fibre') assert.deepEqual(kinds,
        linkLight?.activityDx!=null?['activity','link']:linkLight?['link']:[]);
      else {
        const strip=g.indicators?.find(i=>i.bank===bank);
        const expected=strip?[strip.activity===false?'link':'combined']:['activity','link'];
        assert.deepEqual(kinds,expected,type+' '+bank+' '+port);
      }
    }
    assert.equal(new Set(lenses.map(l=>[l.x,l.y].join(','))).size,lenses.length);
  }
});

test('a direct optical lead lights the router but does not supply street fibre to the PON',()=>{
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
  const mgmt=[{bank:'MGMT',port:1,link:true,activity:false}];
  assert.deepEqual(store.read(olt).ports,mgmt);
  assert.deepEqual(store.read(router).ports,[{bank:'SFP28',port:2,link:true,activity:false}]);
  assert.equal(store.read(panel),undefined);
  links[0].error='Missing endpoint';
  assert.equal(simulatedDevices(store,items,links).tick,null);
  assert.deepEqual(store.read(olt).ports,mgmt);
});

test('PON lights follow the exact fibre across a bundle and ODF patch in room and rack views',()=>{
  const odf=frameById('cdr1500'),store=deviceStore();
  const bay=type=>({...newBay('Bay',odf),items:[{type,deviceId:'tray',u:1,
    cassettes:['green','green',...Array(10).fill(null)]}]});
  const olt={type:'olt',deviceId:'olt',u:5};
  const panel={type:'ianos',deviceId:'panel',u:3,modules:['','',null,null,null,null]};
  const fibre=ends=>({type:'fibre',mode:'simplex',ends,diameter:2,length:5000,jacket:'#ffd324'});
  const leads=[1,2].map(port=>fibre([
    {device:'panel',bank:'panel',port:24+port,termination:'LC/APC'},
    {device:'olt',bank:'PON',port,termination:'SC/UPC'}]));
  const rack={...newRack('Test'),items:[olt,panel],cables:leads};
  const racks=new Map([['in',bay('lisaLeft')],['out',bay('lisaRight')],['r',rack]]);
  const bundle={type:'bundle',diameter:6,length:9000,jacket:'#ffcf10',ends:[
    {rack:'r',device:'panel',bank:'trunk',port:2},{rack:'out',device:'tray',bank:'trunk',port:1}]};
  const patch=fibre(['out','in'].map(rack=>({rack,device:'tray',bank:'panel',port:1,termination:'LC/APC'})));
  const room={...newRoom('Lab'),places:[{odf:odf.id,x:50,z:100,turn:0,bays:['in','out']},
    {id:'r',x:2500,z:50,turn:0}],cables:[bundle,patch]};
  // Reuse the store so removing a cross-patch must clear stale lights.
  function expectLit(...numbers) {
    for (const links of [roomRoutes(room,racks),rackRoutes('r',racks,[room])]) {
      assert.equal(simulatedDevices(store,[olt],links).tick,null);
      assert.deepEqual(store.read(olt).ports,numbers.map(port=>({bank:'PON',port,link:true,activity:false})));
    }
  }
  expectLit(1);
  patch.ends[0].port=2;
  expectLit(2);
  patch.ends[0].port=25; // Same position on the neighbouring tray.
  expectLit();
  patch.ends[0].port=1;
  patch.ends.reverse();
  patch.mode='duplex';
  expectLit(1,2);
  patch.ends[0].device='missing';
  expectLit();
  patch.ends[0].device='tray';
  room.cables=[patch];
  expectLit();
  room.cables=[bundle];
  expectLit();
});

test('a replacement source updates a single PSU and activity without rebuilding the chassis',()=>{
  const item={type:'switch',guid:'a'},object=new Group();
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
  const port={bank:'SFP+',port:2,link:true,activity:true};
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
  assert.ok(tint.g>0 && tint.g<.1);
  assert.equal(flashes.size,2);
  const reverse=[...flashes.keys()].find(l=>l.kind==='link');
  assert.equal(flashes.get(reverse),false);
  const lens=flashes.keys().next().value;
  assert.equal(lens.port,2);
  assert.equal(lens.kind,'activity');
  assert.equal(flashes.get(lens),true);
  const version=links.instanceMatrix.version;
  store.ingest('a',{supplies:[false,true],ports:[{...port,activity:false,reverseActivity:true}]});
  assert.equal(flashes.get(lens),false);
  assert.equal(flashes.get(reverse),true);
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
        if (bank==='RJ45') {
          if (model.startsWith('CCR2004')) assert.equal(lens.kind,lens.x<x?'activity':'link');
          else assert.equal(lens.kind,'link');
          assert.equal(Math.sign(lens.y),Math.sign(y));
          continue;
        }
        const square=model.startsWith('CCR2004') && bank==='SFP+';
        const round=model.startsWith('CCR2216') && bank==='QSFP28';
        assert.equal(lens.shape,square?'squares':round?'round':'arrows',model+' '+title);
        assert.equal(lens.direction,square||round?0:Math.sign(y-lens.y),model+' '+title);
      }
    });
  }
});

test('stacked arrows alternate across each column and light the matching sockets',()=>{
  for (const {geometry:g,model} of Object.values(devices)) {
    if (g.kind!=='network') continue;
    const lenses=indicatorLayout(g);
    const columns=new Map();
    for (const {name,bank,sockets} of networkLayout(g)) {
      if ((bank.portLenses??g.portLenses)!=='arrows' || bank.lights===false) continue;
      for (const {x,y,n,stacked} of sockets) {
        if (!stacked) continue;
        if (!columns.has(x)) columns.set(x,[]);
        const lamps=lenses.filter(l=>l.bank===name && l.port===n);
        assert.equal(lamps.length,2,model);
        assert.ok(lamps.every(l=>l.direction===Math.sign(y)),model);
        columns.get(x).push(...lamps);
      }
    }
    for (const [x,lamps] of columns) {
      lamps.sort((a,b)=>a.x-b.x);
      const where=model+' at '+x;
      assert.deepEqual(lamps.map(l=>l.direction),[-1,1,-1,1],where);
      const order=lamps[0].bank==='SFP28'
        ? ['activity','link','link','activity']
        : ['link','link','activity','activity'];
      assert.deepEqual(lamps.map(l=>l.kind),order,where);
    }
  }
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

test('OLT management speed legends clear the lit lens',()=>{
  const g=devices.olt.geometry;
  const led=indicatorLayout(g).find(l=>l.bank==='MGMT');
  const labels=g.labels.filter(([label])=>['MGMT','10/100','1000'].includes(label));
  assert.equal(labels.length,3);
  for (const [,x] of labels) assert.ok(x-led.x>=8);
});

test('PON lenses stay white without a timer or overlay, including alongside active uplinks',()=>{
  const item={type:'olt'},store=deviceStore(),object=new Group();
  const ports=['PON','SFP+'].map(bank=>({type:'fibre',item,end:{bank,port:1}}));
  const pon={ports:[ports[0]],splices:[{streetPatched:true}]};
  assert.equal(simulatedDevices(store,[item],[pon]).tick,null);
  const source=simulatedDevices(store,[item],[pon,{ports:[ports[1]]}],()=>0);
  assert.equal(source.tick,null);
  assert.deepEqual(store.read(item).ports.map(p=>p.activity),[false,false]);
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

test('UFiber terminals expose only the fitted GPON and uplink sockets',()=>{
  for (const [type,pon,uplink] of [['olt4',4,1],['olt',8,2]]) {
    const ports=connectionPorts({...newRack('Lab'),items:[{type,u:1}]});
    for (const [bank,count] of [['PON',pon],['SFP+',uplink],['MGMT',1],['C14',1]]) {
      assert.deepEqual(ports.filter(p=>p.end.bank===bank).map(p=>p.end.port),
        Array.from({length:count},(_,i)=>i+1),type+' '+bank);
    }
  }
});

test('an Ethernet feed-through joins matching sides, lights both jacks and clears on unplug',()=>{
  const sw={type:'crs354',u:44,deviceId:'s'},panel={type:'coupler',u:45,deviceId:'c'};
  const olt={type:'olt',u:35,deviceId:'o'};
  const rack={...newRack(),style:'two-post',width:500,depth:560,units:45,items:[sw,panel,olt]};
  const ports=connectionPorts(rack);
  const jacks=ports.filter(p=>p.end.bank==='RJ45');
  assert.equal(jacks.length,48);
  assert.equal(jacks[31].label,'ether32');
  assert.ok(jacks[31].point[1]>jacks[30].point[1]);
  const lead=(a,b)=>({type:'ethernet',length:5000,diameter:6,jacket:'#22995a',ends:[a,b]});
  rack.cables=[
    lead(jacks[31].end,{device:'c',bank:'front',port:16}),
    {...lead({device:'o',bank:'MGMT',port:1},{device:'c',bank:'rear',port:16}),managerSide:'right'}
  ];
  const racks=new Map([['rack',rack]]),room={...newRoom(),places:[
    {id:'rack',x:0,z:0,turn:0},{manager:true,width:200,depth:300,height:2134,x:500,z:130,turn:0}
  ]};
  const links=roomRoutes(room,racks);
  assert.match(links[0].through,/MGMT/);
  assert.match(links[1].through,/ether32/);
  assert.equal(links[1].via,'Right manager · rear opening');
  assert.ok(links[1].points.some(([x,,z])=>Math.abs(x-552)<1 && z===130));
  assert.deepEqual(rackRoutes('rack',racks,[room]).map(l=>l.through),links.map(l=>l.through));
  const store=deviceStore();
  assert.equal(simulatedDevices(store,rack.items,links).tick,null);
  assert.equal(store.read(sw).ports[0].port,32);
  assert.equal(store.read(olt).ports[0].bank,'MGMT');
  rack.cables[1].ends[1].port=15;
  const broken=roomRoutes(room,racks);
  assert.ok(broken.every(l=>!l.through));
  simulatedDevices(store,rack.items,broken);
  assert.deepEqual(store.read(sw).ports,[]);
  assert.deepEqual(store.read(olt).ports,[]);
});

test('UFiber uplinks show speed without flashing or lighting spare ports',()=>{
  for (const type of ['olt','olt4']) {
    const item={type},object=new Group(),store=deviceStore();
    const monitor=monitorIndicators(()=>{},{
      add:()=>assert.fail('unexpected uplink flash'),clear(){}
    },target=>{
      const close=store.subscribe((key,state)=>target.ingest(key,state));
      return {close};
    });
    monitor.add(object,item);
    monitor.start([]);
    const [mesh]=object.children;
    const port={type:'fibre',item,end:{bank:'SFP+',port:type==='olt'?2:1}};
    function check(expected) {
      assert.equal(mesh.count,1);
      const tint=new Color();
      mesh.getColorAt(0,tint);
      assert.equal(tint.getHex(),expected);
    }
    for (const [bank,speed,colour] of [['SFP+',10000,0xffffff],['SFP',1000,0x74ed8e]]) {
      const peer={type:'fibre',item:{type:'switch'},end:{bank,port:1}};
      const source=simulatedDevices(store,[item],[{ports:[peer,port]}],()=>0);
      assert.equal(store.read(item).ports[0].speedMbps,speed);
      check(colour);
      assert.equal(source.tick,null);
    }
    const state=store.read(item);
    store.ingest(item,{...state,ports:[{...state.ports[0],speedMbps:10000,activity:true}]});
    check(0xffffff);
    store.ingest(item,{...state,ports:[{...state.ports[0],link:false}]});
    assert.equal(mesh.count,0);
    monitor.clear();
    mesh.dispose();
  }
});

test('paired arrows skip independently and copper flashes only on linked jacks',()=>{
  const store=deviceStore(),router={type:'switch'},mgmt={type:'ccr2004'};
  const port=(item,bank,number)=>({item,type:bank==='RJ45'?'ethernet':'fibre',linkLight:bank==='RJ45',end:{bank,port:number}});
  const draws=[.2,.97,.2,.01, .2,.04];
  const feed=simulatedDevices(store,[router,mgmt],[
    {ports:[port(router,'SFP+',1)]},
    {ports:[port(mgmt,'RJ45',1)]},{ports:[port(mgmt,'RJ45',4)]},
    {ports:[port(mgmt,'RJ45',5),{end:{bank:'front'}}]}
  ],()=>draws.shift());
  feed.tick();
  const arrows=()=>store.read(router).ports.map(p=>[p.activity,!!p.reverseActivity]);
  const copper=()=>store.read(mgmt).ports.map(p=>[p.port,p.activity]);
  assert.deepEqual(arrows(),[[true,false]]);
  assert.deepEqual(copper(),[[1,false],[4,true]]);
  feed.tick();
  assert.deepEqual(arrows(),[[false,true]]);
  assert.deepEqual(copper(),[[1,true],[4,false]]);
});

test('film activity repeats on seek and stops when equipment loses power',()=>{
  const camera=new PerspectiveCamera(41,16/9,5,5000);
  camera.position.set(-198.6,0,90);
  const item={type:'switch'},object=new Group();
  const traffic=filmTraffic({matches:false});
  const monitor=monitorIndicators(()=>{},traffic);
  monitor.add(object,item);
  monitor.start([{ports:[{type:'fibre',item,end:{bank:'SFP+',port:1}}]}]);
  object.updateMatrixWorld();
  const host=object.children.at(-1);
  const sample=t=>{
    traffic.sample(camera,t);
    return host.children[0]?.count??0;
  };
  const sequence=Array.from({length:24},(_,i)=>sample(i/8));
  assert.ok(sequence.includes(2) && sequence.includes(0));
  assert.deepEqual(sequence.map((_,i)=>sample(i/8)),sequence);
  host.visible=false;
  assert.equal(sample(sequence.indexOf(2)/8),0);
  assert.equal(traffic.animated,false);
  monitor.clear();
});

test('stacking switch arrows flash green independently on the same clock as the editor',()=>{
  const camera=new PerspectiveCamera(41,16/9,5,5000);
  for (const [type,bank] of [['switch','SFP+'],['switch','QSFP+']]) {
    const item={type},object=new Group(),traffic=filmTraffic({matches:false});
    const monitor=monitorIndicators(()=>{},traffic);
    const lens=indicatorLayout(devices[type].geometry).find(l=>l.bank===bank);
    camera.position.set(lens.x,0,90);
    monitor.add(object,item);
    monitor.start([{ports:[{type:'fibre',item,end:{bank,port:1}}]}]);
    object.updateMatrixWorld();
    const seen=new Set(),tint=new Color(),m=new Matrix4();
    let previous=[];
    for (let i=0;i<300;i++) {
      traffic.sample(camera,i/24);
      const active=[];
      object.traverse(mesh=>{
        if (!mesh.parent?.isInstancedMesh) return;
        for (let j=0;j<mesh.count;j++) {
          mesh.getColorAt(j,tint);
          assert.equal(tint.getHex(),0x00f573);
          mesh.getMatrixAt(j,m);
          const x=m.elements[12];
          assert.ok(!previous.includes(x),'a flash must be followed by a dark sample');
          active.push(x);
        }
      });
      seen.add(active.length);
      previous=active;
    }
    assert.deepEqual([...seen].sort(),[0,1,2]);
    monitor.clear();
  }
});

test('CCR2004 ACT blinks once per second while 10G stays lit in the editor and demo',()=>{
  for (const type of ['ccr2004','ccr2004Fibre']) {
    const item={type},store=deviceStore(),object=new Group();
    const links=[{ports:[{type:'fibre',item,end:{bank:'SFP+',port:1}}]}];
    const feed=simulatedDevices(store,[item],links);
    const traffic=filmTraffic({matches:false}),monitor=monitorIndicators(()=>{},traffic);
    const camera=new PerspectiveCamera(41,16/9,5,5000);
    const act=indicatorLayout(devices[type].geometry).find(l=>l.bank==='SFP+' && l.kind==='activity');
    camera.position.set(act.x,act.y,90);
    monitor.add(object,item);
    monitor.start(links);
    object.updateMatrixWorld();
    const host=object.children.at(-1);
    for (let i=0;i<48;i++) {
      feed.tick();
      const [port]=store.read(item).ports;
      const on=i%24<12;
      assert.equal(port.link,true);
      assert.equal(port.activity,on);
      traffic.sample(camera,i/24);
      assert.equal(host.count,1);
      assert.equal(host.children[0]?.count??0,Number(on));
    }
    traffic.sample(camera,.25);
    assert.equal(host.children[0].count,1);
    monitor.clear();
  }
});


test('stacked SFP28 speed and activity point to the connected row, even at lower rates',()=>{
  for (const type of ['router','ccr2004Fibre','crs518']) {
    const object=new Group(),item={type},camera=new PerspectiveCamera(41,16/9,5,5000);
    const traffic=filmTraffic({matches:false});
    let store;
    const monitor=monitorIndicators(()=>{},traffic,s=>{store=s;return {};});
    monitor.add(object,item);
    monitor.start([]);
    object.updateMatrixWorld();
    const lenses=indicatorLayout(devices[type].geometry).filter(l=>l.bank==='SFP28');
    const host=object.children.find(m=>m.material.uniforms.shape.value===1);
    const matrix=new Matrix4(),tint=new Color();
    for (const port of [1,2]) {
      const speed=lenses.find(l=>l.port===port && l.kind==='link');
      const act=lenses.find(l=>l.port===port && l.kind==='activity');
      camera.position.set(speed.x,0,90);
      for (const [cable,lit] of [[{type:'aoc'},true],[{type:'fibre',speedMbps:25000},true],
        [{type:'breakout'},false],[{type:'fibre',speedMbps:10000},false],[{type:'fibre'},false]]) {
        simulatedDevices(store,[item],[{cable,ports:[{item,type:'fibre',end:{bank:'SFP28',port}}]}]);
        assert.equal(host.count,Number(lit));
        if (lit) {
          host.getMatrixAt(0,matrix);
          assert.ok(Math.abs(matrix.elements[12]-speed.x)<.001);
          host.getColorAt(0,tint);
          assert.equal(tint.getHex(),0x00f573);
        }
        const states=new Set();
        for (let i=0;i<48;i++) {
          traffic.sample(camera,i/24);
          const flash=host.children[0];
          states.add(flash?.count??0);
          if (!flash?.count) continue;
          flash.getMatrixAt(0,matrix);
          assert.ok(Math.abs(matrix.elements[12]-act.x)<.001);
          flash.getColorAt(0,tint);
          assert.equal(tint.getHex(),0xffad16);
        }
        assert.deepEqual(states,new Set([0,1]));
      }
    }
    monitor.clear();
  }
});

test('a recorded optical rate survives a cable round trip without changing port identity',()=>{
  const cable={type:'fibre',mode:'simplex',speedMbps:25000,diameter:2,jacket:'#ffd324',length:1000,
    ends:[{device:'a',port:1,bank:'SFP28',termination:'LC/UPC'},
      {device:'b',port:1,bank:'panel',termination:'SC/APC'}]};
  assert.deepEqual(readCables([cable]),[cable]);
  assert.throws(()=>readCables([{...cable,speedMbps:-1}]),/rate/);
});
