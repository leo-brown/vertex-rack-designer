import {flightFrame,flightPlan} from '../public/js/render/cable-flight.js';
import test from 'node:test';
import {frameById,devices,checkDevice} from '../public/js/core/catalog.js';
import assert from 'node:assert/strict';
import {newRack,newBay,readLayout} from '../public/js/core/rack.js';
import {newRoom,readRoom,roomFile,checkRoom} from '../public/js/core/room.js';
import {connectionPorts,forMode} from '../public/js/core/ports.js';
import {cableFamily,cableSpec,readCables,portKey} from '../public/js/core/cables.js';
import {pathLength} from '../public/js/core/cable-path.js';
import {rackRoutes,roomRoutes} from '../public/js/core/routes.js';
import {filterCables,cableMeshes,highlightCable,disposeCables} from '../public/js/render/connections.js';

const odf=frameById('cdr1500');

const fibre=(ends,mode='simplex')=>({type:'fibre',length:3000,diameter:2.1,jacket:'#de2380',mode,ends});
const ethernet=ends=>({type:'ethernet',length:2000,diameter:5.7,jacket:'#5345ff',ends});
const item=(type,u=1,extra={})=>({type,u,deviceId:type,...extra});
const rackWith=(...items)=>({...newRack('Lab'),items});

test('all optical and data banks have unique addresses and console sockets stay excluded',()=>{
  for (const [type,optical,copper] of [
    ['router',14,1],['ccr2004',2,16],['ccr2004Fibre',14,1],['switch',26,1],
    ['rb2011',1,10],['rb3011',1,10],['crs518',18,1],['copperSwitch',2,24],['olt',10,1],['rs822rp',0,4],
    ['coupler',0,48],['fibre',144,0],['fibreApc',144,0]
  ]) {
    const ports=connectionPorts(rackWith(item(type)));
    assert.equal(ports.filter(p=>p.type==='fibre').length,optical,type);
    assert.equal(ports.filter(p=>p.type==='ethernet').length,copper,type);
    assert.equal(new Set(ports.map(p=>portKey(p.end))).size,ports.length);
    assert.ok(ports.every(p=>p.point.every(Number.isFinite)));
  }
});

test('standard SFP and ETH10 on the RB3011 both route and survive export',()=>{
  const rack=rackWith(item('rb3011'),item('switch',3));
  rack.cables=[
    fibre([{device:'rb3011',bank:'SFP',port:1,termination:'LC/UPC'},
      {device:'switch',bank:'SFP+',port:2,termination:'LC/UPC'}],'duplex'),
    ethernet([{device:'rb3011',bank:'RJ45',port:10},{device:'switch',bank:'MGMT',port:1}])
  ];
  assert.deepEqual(readLayout({version:1,rack}),rack);
  const links=rackRoutes('a',new Map([['a',rack]]),[]);
  assert.deepEqual(links.map(link=>link.ports[0].point[0]),[-190,-10]);
  assert.ok(links.every(link=>link.points.length>1));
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
  const bay=(name,type)=>({...newBay(name,odf),items:[item(type,1,{cassettes:['white',...Array(11).fill(null)]})]});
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
  assert.match(link.splices[0].title,/Top left · F23–24$/);
  assert.doesNotMatch(link.splices[0].title,/24F/);
  const plan=flightPlan(link);
  assert.equal(plan.legs[1].a.end.rack,'b');
  assert.equal(plan.legs[1].b.end.rack,'c');
  assert.equal(link.splices[0].cable,trunk.cable);
  assert.ok(trunk.points);
  // Both sockets face the spools, including when the frame turns.
  for (const [turn,[dx,dz]] of [[1,0],[0,-1],[-1,0],[0,1]].entries()) {
    const places=[{...restored.places[0],turn},restored.places[1]];
    const [cross]=roomRoutes({...restored,places},racks);
    for (const [i,p] of cross.ports.entries()) {
      const sign=i?-1:1;
      assert.equal(p.normal[0]+0,sign*dx+0);
      assert.equal(p.normal[1]+0,sign*dz+0);
      assert.deepEqual(p.boot,i?cross.points.at(-1):cross.points[0]);
      const next=cross.points.at(i?-2:1);
      assert.ok(sign*((next[0]-p.boot[0])*dx+(next[2]-p.boot[2])*dz)>0);
    }
  }
  assert.equal(rackRoutes('b',racks,[room])[0].plugs[0].termination,'LC/APC');
  const group=cableMeshes([link,trunk]);
  assert.equal(group.children.filter(m=>m.isMesh).length,3);
  disposeCables(group);
  racks.get('b').items[0].cassettes[0]=null;
  assert.ok(roomRoutes(room,racks).every(r=>r.error));
});

test('cross-bay patches rise over the top centre spool without a dip or side drum contact',()=>{
  const {spools}=odf;
  const centre=spools.columns.find(c=>c.x===0);
  const height=centre.first+(centre.count-1)*centre.pitch;
  for (const [left,right] of [[36,1],[1,36],[42,1],[42,42],[1,1]]) {
    const racks=new Map(['a','b'].map((id,i)=>{
      const type=i?'lisaRight':'lisaLeft';
      return [id,{...newBay(id,odf),items:[item(type,i?right:left,{cassettes:Array(12).fill('white')})]}];
    }));
    const ends=['a','b'].map((rack,i)=>({rack,device:i?'lisaRight':'lisaLeft',bank:'panel',
      port:i?1:287,termination:i?'LC/APC':'SC/UPC'}));
    for (const turn of [0,1,2,3]) {
      const room={...newRoom('Room'),places:[{odf:odf.id,x:50,z:100,turn,bays:['a','b']}],
        cables:[fibre(ends,'duplex')]};
      const [link]=roomRoutes(room,racks);
      const [reverse]=roomRoutes({...room,cables:[fibre([...ends].reverse(),'duplex')]},racks);
      assert.deepEqual(link.points,[...reverse.points].reverse());
      assert.equal(link.used,reverse.used);
      const {frame}=link.ports[0];
      const points=link.points.map(p=>[frame.local(p)[0]+frame.dx,p[1]]);
      const peak=Math.max(...points.map(p=>p[1]));
      assert.ok(peak>=height+spools.radius && peak<odf.height-36);
      const apex=points.findIndex(p=>p[1]===peak);
      assert.ok(Math.abs(points[apex][0])<1);
      for (const [i,[x,y]] of points.entries()) {
        if (i) assert.ok((y-points[i-1][1])*(i<=apex?1:-1)>=-1e-8);
        for (const column of spools.columns) {
          for (let j=0;j<column.count;j++) {
            const gap=Math.hypot(x-column.x,y-column.first-j*column.pitch);
            assert.ok(gap>spools.radius+link.cable.diameter, 'drum clearance '+gap);
          }
        }
      }
    }
  }
});

test('crowded ODF drums keep separate, stable lanes for mixed single and paired jackets',()=>{
  const racks=new Map(['a','b'].map((id,i)=>{
    const type=i?'lisaRight':'lisaLeft';
    return [id,{...newBay(id,odf),items:[item(type,1,{cassettes:Array(12).fill('green')})]}];
  }));
  const cables=Array.from({length:122},(_,i)=>{
    const ends=['a','b'].map((rack,j)=>({rack,device:j?'lisaRight':'lisaLeft',
      bank:'panel',port:2*i+1,termination:'LC/APC'}));
    return i%15?fibre(ends):{...fibre(ends,'duplex'),diameter:3.2};
  });
  const room={...newRoom('Room'),places:[{odf:odf.id,x:0,z:0,turn:0,bays:['a','b']}],cables};
  const links=roomRoutes(room,racks);
  const reversed=roomRoutes({...room,cables:cables.map(c=>({...c,ends:[...c.ends].reverse()})).reverse()},racks).reverse();
  const crests=[];
  for (const [i,link] of links.entries()) {
    assert.equal(link.via,'ODF spools');
    assert.deepEqual(link.points,reversed[i].points.reverse());
    const [,y,z]=link.points.reduce((a,b)=>b[1]>a[1]?b:a);
    const r=link.cable.diameter*(link.cable.mode==='duplex'?1:.5);
    assert.ok(z-r>17+13 && z+r<17+odf.spools.length-3);
    for (const other of crests) assert.ok(Math.hypot(y-other.y,z-other.z)>r+other.r);
    crests.push({y,z,r});
  }
  assert.ok(new Set(crests.map(c=>c.y)).size>2);
});

test('unmodified legacy 100G leads retain their saved shape',()=>{
  const old={type:'duplex-lc-upc',length:7000,ends:['one','two'].map(device=>({device,port:2}))};
  assert.deepEqual(readCables([old]),[old]);
  assert.equal(cableSpec(old).mode,'duplex');
  assert.equal(cableSpec(old).ends[1].termination,'LC/UPC');
});

test('a paired APC cassette preserves tray A and gives B an independent 24F splice and 12 pairs',()=>{
  const bay={...newBay('Outgoing',odf),items:[item('lisaRight7',1,{cassettes:['green',...Array(14).fill(null)]})]};
  const original=connectionPorts(bay).map(p=>portKey(p.end));
  bay.items[0].cassettes[0]='pairedApc';
  const ports=connectionPorts(readLayout({version:1,rack:bay}));
  assert.deepEqual(ports.slice(0,25).map(p=>portKey(p.end)),original);
  assert.equal(new Set(ports.map(p=>portKey(p.end))).size,50);
  for (const name of ['Tray A','Tray B']) {
    const tray=ports.filter(p=>p.label.includes(name));
    assert.equal(tray.filter(p=>p.type==='bundle').length,1);
    const fibres=tray.filter(p=>p.type==='fibre');
    assert.equal(fibres.length,24);
    assert.equal(fibres.filter(p=>forMode(p,'duplex')).length,12);
    assert.ok(fibres.every(p=>p.fixed==='LC/APC'));
  }
});

test('a rack flight follows the right tray in either direction without changing the design',()=>{
  const tray=item('lisaRight7',1,{cassettes:[null,null,'pairedApc',...Array(12).fill(null)]});
  const rack=rackWith(item('ianos',10),item('switch',12));
  const ends=[
    {device:'ianos',bank:'panel',port:4,termination:'LC/APC'},
    {device:'switch',bank:'SFP+',port:20,termination:'LC/UPC'}
  ];
  rack.cables=[fibre(ends)];
  const racks=new Map([['a',newBay('Incoming',odf)],['b',{...newBay('ODF Outgoing',odf),items:[tray]}],['c',rack]]);
  const room={...newRoom('Room'),places:[
    {odf:odf.id,x:100,z:100,turn:0,bays:['a','b'],doors:[false,false,false]},
    {id:'c',x:2500,z:50,turn:0}
  ],cables:[{type:'bundle',diameter:6,length:9000,jacket:'#ffcf10',ends:[
    {rack:'b',device:'lisaRight7',bank:'trunk',port:3},{rack:'c',device:'ianos',bank:'trunk',port:1}]}]};
  for (const [port,trayName] of [[3,'A'],[18,'B']]) {
    room.cables[0].ends.find(p=>p.rack==='b').port=port;
    const before=JSON.stringify([room,rack]);
    const [patch]=rackRoutes('c',racks,[room]);
    assert.equal(patch.splices[0].title,'ODF Outgoing › Right Cassette 3 · Tray '+trayName+' · F4');
    const plan=flightPlan(patch);
    assert.equal(plan.legs.length,2);
    assert.equal(plan.legs[0].a.end.port,20);
    assert.equal(plan.legs[1].b.end.rack,'b');
    assert.equal(plan.arrival.end.port,(port-1)*24+4);
    assert.deepEqual(flightFrame(plan,plan.total).target,plan.arrival.point);
    assert.equal(flightFrame(plan,plan.total).name,patch.splices[0].title);
    for (let i=0;i<=50;i++) assert.ok(flightFrame(plan,plan.total*i/50).position.every(Number.isFinite));
    assert.equal(JSON.stringify([room,rack]),before);
    rack.cables[0].ends.reverse();
    room.cables[0].ends.reverse();
  }
});

test('a flight continues over the ODF spools only for a matching patch on the same tray',()=>{
  const bay=(name,type)=>({...newBay(name,odf),items:[item(type,1,{cassettes:['pairedApc',...Array(14).fill(null)]})]});
  const incoming=bay('ODF Incoming','lisaLeft'),outgoing=bay('ODF Outgoing','lisaRight7');
  incoming.items[0].trayLabels=[{code:'F 49 - 96',service:'Test spine · 96F'}];
  const rack=rackWith(item('ianos',10),item('switch',12));
  const racks=new Map([['a',incoming],['b',outgoing],['c',rack]]);
  const panel=(rack,device,port)=>({rack,device,bank:'panel',port,termination:'LC/APC'});
  const patch=fibre([panel('a','lisaLeft',292),panel('b','lisaRight7',3)]);
  const bundle={type:'bundle',diameter:6,length:9000,jacket:'#ffcf10',ends:[
    {rack:'b',device:'lisaRight7',bank:'trunk',port:1},{rack:'c',device:'ianos',bank:'trunk',port:1}]};
  const room={...newRoom('Room'),places:[
    {odf:odf.id,x:100,z:100,turn:0,bays:['a','b'],doors:[false,false,false]},
    {id:'c',x:2500,z:50,turn:0}
  ],cables:[bundle,patch]};
  rack.cables=[fibre([{device:'switch',bank:'SFP+',port:20,termination:'LC/UPC'},
    {device:'ianos',bank:'panel',port:3,termination:'LC/APC'}])];
  for (const mode of ['simplex','duplex']) {
    patch.mode=rack.cables[0].mode=mode;
    const first=mode==='duplex'?3:4;
    patch.ends.find(e=>e.rack==='a').port=288+first;
    const [local]=rackRoutes('c',racks,[room]);
    const plan=flightPlan(local),last=plan.legs.at(-1);
    assert.equal(plan.legs.length,3);
    assert.equal(last.route.cable,patch);
    assert.equal(last.a.end.rack,'b');
    assert.equal(last.b.end.rack,'a');
    const finish=flightFrame(plan,plan.total);
    assert.deepEqual(finish.target,last.b.point);
    assert.equal(finish.name,'ODF Incoming › U1 · Left Cassette 1 · Tray B · '+
      (mode==='duplex'?'F3–4 › Test spine F75–76':'F4 › Test spine F76'));
    assert.equal(plan.total,3000+plan.legs.reduce((sum,l)=>sum+Math.round((2600+Math.min(7200,l.length*.95))/.8),0));
    const links=roomRoutes(room,racks),group=cableMeshes(links);
    highlightCable(group,links[0]);
    assert.ok(group.userData.strands.get(patch).every(m=>group.userData.highlighted.includes(m)));
    disposeCables(group);
    patch.ends.reverse();
    bundle.ends.reverse();
    rack.cables[0].ends.reverse();
  }
  // The same socket number on tray B does not patch tray A.
  patch.ends.find(e=>e.rack==='b').port=363;
  const [local]=roomRoutes(room,racks);
  assert.equal(local.splices[0].patch,undefined);
  assert.equal(flightPlan(local).legs.length,2);
});

test('both tray feeds use the paired waterfall, rack front and manager backplate in either direction',()=>{
  const racks=new Map([
    ['a',newBay('Incoming',odf)],
    ['b',{...newBay('Outgoing',odf),items:[item('lisaRight7',1,{cassettes:['pairedApc',...Array(14).fill(null)]})]}],
    ['c',{...rackWith(item('ianos',10)),depth:350,inset:0}]
  ]);
  const room={...newRoom('Lab'),places:[
    {odf:odf.id,x:600,z:400,turn:0,bays:['a','b'],doors:[false,false,false]},
    {id:'c',x:3100,z:400,turn:0},{manager:true,width:200,height:2000,depth:300,x:2900,z:525,turn:0}],
    runway:{width:240,left:400,right:4600,back:550,end:3600,base:2350,centre:1900,
      crossDrops:[3050],sideDrops:[],supports:false},
    cables:[1,16].map((port,i)=>({type:'bundle',diameter:6,length:10000,jacket:'#ffa012',ends:[
      {rack:'b',device:'lisaRight7',bank:'trunk',port},{rack:'c',device:'ianos',bank:'trunk',port:i+1}]}))};
  const links=roomRoutes(room,racks);
  const [lower,upper]=links.map(l=>l.ports[0].guide);
  const {wall,projection,pitch}=odf.bundleGuide;
  assert.equal(lower.x,upper.x);
  assert.equal(lower.x+links[0].cable.diameter/2,odf.bay.width/2-wall-projection);
  assert.equal(upper.z-lower.z,pitch);
  // Check the rendered spline, including the two metres between bends.
  const mesh=cableMeshes(links);
  for (const tube of mesh.children.filter(child=>child.isMesh)) {
    const {frame,guide}=tube.userData.link.ports[0];
    const path=tube.geometry.parameters.path;
    for (const mm of [400,1100,1800]) {
      const [x,,z]=frame.local(path.getPointAt(mm/path.getLength()).toArray());
      assert.ok(Math.hypot(x-guide.x,z-guide.z)<.01);
    }
  }
  disposeCables(mesh);
  const local=rackRoutes('b',racks,[room]);
  assert.ok(local[0].points.some(([x,,z])=>x===lower.x && z===lower.z));
  const mouths=links.map(l=>l.points.find(([x,y,z])=>Math.abs(x-3050)<50 && y===2350 && z>750));
  assert.ok(mouths.every(Boolean));
  assert.ok(Math.abs(mouths[0][0]-mouths[1][0])>=7);
  const tracks=links.map(l=>l.points.find(([x])=>x>2300 && x<2350));
  assert.ok(Math.abs(tracks[0][2]-tracks[1][2])>=7);
  for (const {points,ports} of links) {
    assert.ok(points.some(([x,y])=>x>1900 && x<2000 && y===2295));
    assert.ok(points.some(([x,,z])=>x>2900 && x<3100 && z===525));
    assert.equal(ports[1].normal[1],-1);
  }
  room.cables.forEach(c=>c.ends.reverse());
  assert.deepEqual(roomRoutes(room,racks).map(l=>l.used),links.map(l=>l.used));
});

function bundleRoom() {
  const racks=new Map([
    ['a',newBay('Incoming',odf)],
    ['b',{...newBay('Outgoing',odf),items:[item('lisaRight7',1,{cassettes:['green',...Array(14).fill(null)]})]}],
    ['c',{...rackWith(item('ianos',10)),style:'two-post',depth:560,width:500}]
  ]);
  const left={manager:true,width:120,height:2100,depth:300,x:3900,z:1000,turn:3};
  const right={...left,width:200,z:1620};
  const room={...newRoom('Lab'),places:[
    {odf:odf.id,x:600,z:400,turn:0,bays:['a','b'],doors:[false,false,false]},
    {id:'c',x:3770,z:1120,turn:3},left,right],
    cables:[{type:'bundle',managerSide:'left',diameter:6,length:10000,jacket:'#ffa012',ends:[
      {rack:'b',device:'lisaRight7',bank:'trunk',port:1},{rack:'c',device:'ianos',bank:'trunk',port:1}]}]};
  return {racks,room,left};
}

test('slim manager loops follow either rail in every orientation and consume only available slack',()=>{
  const {room,racks,left}=bundleRoom();
  const [odf,rack]=room.places,[cable]=room.cables;
  const link=()=>roomRoutes(room,racks)[0];
  for (const turn of [0,1,2,3]) for (const sign of [-1,1]) {
    const dx=sign*[1,0,-1,0][turn],dz=sign*[0,-1,0,1][turn];
    const manager={...left,turn,x:3300+dx*310-(turn%2?150:60),z:1450+dz*310-(turn%2?60:150)};
    room.places=[odf,{...rack,turn,x:3300-(turn%2?280:250),z:1450-(turn%2?250:280)},manager];
    cable.length=15000;
    cable.managerSide=sign<0?'left':'right';
    const full=link();
    assert.equal(full.strap?.manager,manager);
    assert.ok(full.points.every(p=>p[1]>0));
    delete cable.managerSide;
    assert.deepEqual(link().points,full.points);
    cable.length=full.used-80;
    const shorter=link();
    assert.equal(shorter.strap?.manager,manager);
    assert.equal(shorter.spare,0);
    const boots=shorter.ports.reduce((sum,p)=>sum+p.bootLength,0);
    assert.equal(Math.round(pathLength(shorter.points)+boots),shorter.used);
    cable.ends.reverse();
    const reversed=link().points.reverse();
    assert.equal(reversed.length,shorter.points.length);
    shorter.points.forEach((p,i)=>assert.ok(p.every((v,k)=>Math.abs(v-reversed[i][k])<1e-8)));
    cable.ends.reverse();
  }
});

test('pinned bundles follow the rack face, survive export, and report a removed manager',()=>{
  const {racks,room,left}=bundleRoom();
  assert.deepEqual(readRoom(roomFile(room,racks),racks).cables,room.cables);
  const link=()=>roomRoutes(room,racks)[0];
  const closed=link();
  assert.ok(closed.points.some(([x,y,z])=>x>3900 && x<4200 && z>1000 && z<1120 && y<2100));
  assert.match(closed.via,/rear service loop/);
  const panel=closed.ports[1],rear=panel.frame.local(panel.rearEntry.eye);
  const bottom=closed.points.map(panel.frame.local).filter(([x,,z])=>x<-245 && z<rear[2]-30);
  assert.ok(bottom.some(([,y])=>y<panel.frame.local(panel.boot)[1]-250));
  assert.ok(closed.points.every(p=>p[1]>0));
  assert.ok(closed.points.some(p=>p.every((v,i)=>v===panel.rearEntry.eye[i])));
  const group=cableMeshes([closed]);
  const straps=group.children.find(m=>m.isGroup && m.userData.link===closed);
  assert.ok(straps);
  filterCables(group,new Set(['Power']));
  assert.equal(straps.visible,false);
  disposeCables(group);
  left.doorOpen=true;
  assert.deepEqual(link().points,closed.points);
  const cable=room.cables[0];
  cable.ends.reverse();
  assert.equal(link().used,closed.used);
  cable.ends.reverse();
  cable.length=closed.used-100;
  const shorter=link();
  assert.ok(shorter.spare>=0);
  assert.ok(shorter.used<closed.used);
  cable.length=closed.used-500;
  assert.equal(link().strap,undefined);
  cable.length=10000;
  room.cables[0].managerSide='right';
  assert.ok(link().points.some(([x,y,z])=>x>3900 && x<4200 && z>1620 && z<1820 && y<2100));
  room.places.pop();
  assert.match(link().error,/No right manager/);
  room.cables[0].managerSide='other';
  assert.throws(()=>readCables(room.cables,id=>id),/manager/);
});

test('LISA sockets run along the inward edge with duplex centres between simplex ends',()=>{
  for (const [type,sign,slots] of [['lisaLeft',1,12],['lisaRight',-1,12],['lisaRight7',-1,15]]) {
    const bay={...newBay('Bay',odf),items:[item(type,1,{cassettes:['pairedApc',...Array(slots-1).fill(null)]})]};
    const ports=connectionPorts(bay);
    for (const name of ['Tray A','Tray B']) {
      const tray=ports.filter(p=>p.label.includes(name));
      assert.equal(tray.find(p=>p.type==='bundle').sign,-sign);
      const fibres=tray.filter(p=>p.type==='fibre');
      for (const [i,p] of fibres.entries()) {
        assert.equal(p.sign,sign);
        assert.equal(p.point[0],sign*155);
        if (i) assert.ok(p.point[2]<fibres[i-1].point[2]);
        const pair=forMode(p,'duplex');
        if (!(i%2)) assert.equal(pair.point[2],(p.point[2]+fibres[i+1].point[2])/2);
      }
    }
  }
});

test('IEC inventory matches the numbered outlets and fitted AC supplies',()=>{
  const power=(type,extras)=>connectionPorts(rackWith(item(type,1,extras))).filter(p=>p.type==='power');
  for (const [type,bank,count] of [['pduC13','C13',12],['pduC19','C19',8]]) {
    const [feed,...ports]=power(type,{side:'rear'});
    assert.equal(feed.end.bank,'C20');
    assert.equal(feed.sign,type==='pduC13'?1:-1);
    assert.equal(!!feed.captive,type==='pduC13');
    assert.deepEqual(ports.map(p=>p.end.port),Array.from({length:count},(_,i)=>i+1));
    assert.ok(ports.every(p=>p.end.bank===bank && p.sign===-1));
  }
  for (const type of ['rb3011','battery','copperSwitch','blank']) assert.deepEqual(power(type),[]);
  assert.equal(power('olt').length,1);
  assert.equal(power('olt',{secondPsu:true}).length,2);
  assert.deepEqual(power('ups').map(p=>p.end.bank),['C20',...Array(8).fill('C13'),'C19']);
  assert.ok(power('rs822rp').every(p=>p.vertical));
});

test('rear IEC leads stay attached when rotated, retain their jacket and report spare length',()=>{
  const rack=rackWith(item('pduC13',9,{side:'rear'}),item('pduC19',8,{side:'rear'}),item('router',5),item('ups',1));
  const ports=connectionPorts(rack);
  const end=(id,bank,n=1)=>ports.find(p=>p.end.device===id && p.end.bank===bank && p.end.port===n).end;
  const small={type:'power',length:3000,diameter:8,jacket:'#3275cd',ends:[end('pduC13','C13',12),end('router','C14',2)]};
  const large={...small,jacket:'#23262c',length:410,ends:[end('pduC19','C19',8),end('ups','C20')]};
  rack.cables=[small,large];
  assert.deepEqual(readLayout({version:1,rack}),rack);
  assert.throws(()=>readCables([small,small]),/one cable/);
  assert.throws(()=>readCables([{...large,jacket:small.jacket}]),/black/);
  assert.throws(()=>readCables([{...large,ends:[large.ends[0],small.ends[1]]}]),/compatible IEC/);
  assert.throws(()=>readCables([{...small,ends:[...small.ends].reverse()}]),/compatible IEC/);
  const racks=new Map([['id',rack]]),links=rackRoutes('id',racks,[]);
  assert.ok(links[0].spare>0 && links[1].spare<0);
  for (const link of links) {
    assert.equal(link.via,'rear of rack');
    assert.deepEqual(link.points[0],link.ports[0].boot);
    assert.deepEqual(link.points.at(-1),link.ports[1].boot);
    assert.ok(link.points.every(p=>p.every(Number.isFinite)));
    assert.equal(link.spare,link.cable.length-link.used);
  }
  const group=cableMeshes(links);
  assert.equal(group.children.length,6);
  disposeCables(group);
  const room={...newRoom('Lab'),places:[{id:'id',turn:1,x:300,z:800}]};
  const rotated=roomRoutes(room,racks);
  assert.deepEqual(rotated.map(r=>r.used),links.map(r=>r.used));
  assert.deepEqual(rotated[0].ports[0].normal[0],-1);
});

test('power between racks bypasses the fibre runway and occupies both sockets',()=>{
  const a=rackWith(item('pduC13',3,{side:'rear'})),b=rackWith(item('olt'));
  const racks=new Map([['a',a],['b',b]]);
  const ends=[{rack:'a',device:'pduC13',bank:'C13',port:4},{rack:'b',device:'olt',bank:'C14',port:1}];
  const lead={type:'power',ends,jacket:'#23262c',diameter:8,length:3000};
  const room={...newRoom('Lab'),places:[{id:'a',turn:0,x:300,z:500},{id:'b',turn:0,x:1200,z:500}],cables:[lead]};
  checkRoom(room,racks);
  const [link]=roomRoutes(room,racks);
  assert.equal(link.via,'direct overhead');
  assert.ok(link.used>0);
  assert.equal(rackRoutes('a',racks,[room])[0].plugs.length,1);
  a.items.push(item('router',6));
  a.cables=[{...lead,ends:[{device:'pduC13',bank:'C13',port:4},{device:'router',bank:'C14',port:2}]}];
  assert.throws(()=>checkRoom(room,racks),/already has a cable/);
});

test('filtering groups trunks with fibre, Ethernet with copper and fixed leads with power',()=>{
  const links=['fibre','bundle','ethernet','power'].map((type,i)=>({
    cable:{type,diameter:4,jacket:'#445566'},ports:[],points:[[0,0,i],[100,0,i]]
  }));
  assert.deepEqual(links.map(cableFamily),['Fibre','Fibre','Copper','Power']);
  assert.equal(cableFamily({battery:{}}),'Power');
  const group=cableMeshes(links),lead={visible:true};
  filterCables(group,new Set(['Fibre','Copper']),[lead]);
  assert.equal(lead.visible,false);
  assert.deepEqual(group.children.map(m=>m.visible),[true,true,true,true,false]);
  filterCables(group,new Set(['Power']),[lead]);
  assert.equal(lead.visible,true);
  assert.deepEqual(group.children.map(m=>m.visible),[false,false,false,false,true]);
  filterCables(group,new Set(),[lead]);
  assert.equal(group.visible,false);
  assert.equal(group.userData.links.length,4);
  disposeCables(group);
});

test('10G copper modules occupy their SFP cages and leave the other optics available',()=>{
  const ends=[{device:'ccr2004Fibre',bank:'SFP28',port:1},{device:'crs518',bank:'SFP28',port:1}];
  const cable=ethernet(ends);
  const rack=rackWith(item('ccr2004Fibre',25),item('crs518',30));
  rack.cables=readCables([cable]);
  const racks=new Map([['x',rack]]);
  const [link]=rackRoutes('x',racks,[]);
  assert.equal(link.error,undefined);
  assert.ok(link.ports.every(p=>p.copperModule && p.bootLength===65 && p.type==='ethernet'));
  assert.throws(()=>readCables([cable,fibre(ends.map(e=>({...e,termination:'LC/UPC'})))]),/one cable/);
  assert.throws(()=>readCables([ethernet(ends.map(e=>({...e,bank:'PON'})))]),/same cable type/);
});

test('rear copper crosses the shared manager to an adjacent rack in either direction',()=>{
  const panel=item('coupler',40,{externalPeers:{1:'Lab'}}),lan=item('ccr2004',39);
  const a=rackWith(panel,lan),b=rackWith(item('router',30),item('ups',8,{managementCard:true}));
  const racks=new Map([['a',a],['b',b]]);
  const end=(device,bank,port=1,rack)=>({device,bank,port,...(rack?{rack}:{})});
  a.cables=[1,2].map(n=>ethernet([end('ccr2004','RJ45',n),end('coupler','front',n)]));
  const room={...newRoom(),places:[
    {id:'a',x:0,z:0,turn:0},{id:'b',x:800,z:0,turn:0},
    {manager:true,width:200,depth:300,height:2134,x:600,z:250,turn:0}
  ],cables:['router','ups'].map((type,i)=>ethernet([end('coupler','rear',i+1,'a'),end(type,'MGMT',1,'b')]))};
  for (const rack of racks.values()) assert.deepEqual(readLayout({version:1,rack}),rack);
  const [jumper,second,remote,ups]=roomRoutes(room,racks);
  assert.match(jumper.through,/MGMT/);
  assert.match(second.through,/Rear MGMT/);
  assert.match(remote.through,/RJ45 1/);
  for (const links of [[jumper,second,remote,ups],rackRoutes('a',racks,[room])]) {
    const group=cableMeshes(links);
    for (const i of [0,2]) {
      highlightCable(group,links[i]);
      const {strands,trace}=group.userData;
      assert.deepEqual(links.map(l=>strands.get(l.cable)[0].material===trace),[true,false,true,false]);
    }
    highlightCable(group,null);
    assert.equal(group.userData.highlighted.length,0);
    disposeCables(group);
  }
  assert.equal(remote.via,'Shared manager · rear opening');
  assert.equal(ups.via,'Between racks · rear');
  for (const link of [remote,ups]) {
    for (const i of [0,1]) assert.ok(link.points.at(-i).every((n,k)=>Math.abs(n-link.ports[i].boot[k])<1e-8));
    assert.ok(link.points.every(p=>p.every(Number.isFinite) && p[1]<link.ports[0].frame.top));
    link.cable.ends.reverse();
  }
  const reversed=roomRoutes(room,racks);
  assert.deepEqual(reversed[2].points,remote.points.slice().reverse());
  assert.deepEqual(reversed[3].points,ups.points.slice().reverse());
  assert.equal(rackRoutes('a',racks,[room])[0].through,jumper.through);
  b.items.push(item('brush',31));
  const routed=roomRoutes(room,racks);
  assert.equal(routed[2].via,'U31 passthrough');
  assert.equal(routed[3].via,ups.via);
  assert.equal(rackRoutes('b',racks,[room])[0].via,routed[2].via);
  remote.cable.ends.reverse();
  assert.deepEqual(roomRoutes(room,racks)[2].points,routed[2].points.slice().reverse());
  room.cables=[];
  assert.equal(roomRoutes(room,racks)[0].through,'Lab');
  assert.equal(roomRoutes(room,racks)[0].copperPath,undefined);
  assert.equal(roomRoutes(room,racks)[1].through,undefined);
  assert.ok(!connectionPorts(rackWith(item('ups'))).some(p=>p.end.bank==='MGMT'));
  panel.externalPeers={25:'Outside'};
  assert.throws(()=>readLayout({version:1,rack:a}),/coupler/);
});

test('managed RJ45 leads turn vertically into the front brush above MGMT, in either direction',()=>{
  const rack=rackWith(item('coupler',40),item('switch',28),item('brush',29),item('ccr2004',39));
  const racks=new Map([['a',rack]]);
  const room={...newRoom(),places:[{id:'a',x:0,z:0,turn:0},
    {manager:true,width:200,depth:300,height:2134,x:600,z:250,turn:0}]};
  for (const [device,bank] of [['coupler','rear'],['ccr2004','RJ45']]) {
    const ends=[{device,bank,port:1},{device:'switch',bank:'MGMT',port:1}];
    const cable={...ethernet(ends),managerSide:'right'};
    rack.cables=[cable];
    const [link]=roomRoutes(room,racks);
    assert.match(link.via,/U29 passthrough/);
    const {frame,boot}=link.ports[1];
    const points=link.points.map(frame.local);
    assert.ok(points.some(([x,y,z])=>Math.abs(x-frame.local(boot)[0])<.01 &&
      Math.abs(y-28.5*44.45)<.01 && Math.abs(z-rack.depth/2+rack.inset)<.01));
    assert.deepEqual(points.at(-1),frame.local(boot));
    cable.ends.reverse();
    assert.deepEqual(roomRoutes(room,racks)[0].points,link.points.slice().reverse());
    rack.items[2].type='blank';
    assert.match(roomRoutes(room,racks)[0].via,/^Right manager/);
    rack.items[2].type='brush';
  }
});

test('a custom brush inherits the route and keeps the jacket inside its end plates',t=>{
  const geometry={kind:'brush',endPlate:200};
  const panel={...devices.brush,geometry,depth:25};
  devices.narrowBrush=checkDevice('narrowBrush',panel);
  t.after(()=>delete devices.narrowBrush);
  const rack=rackWith(item('coupler',40),item('switch',28),item('narrowBrush',29));
  rack.cables=[{...ethernet([{device:'coupler',bank:'rear',port:1},{device:'switch',bank:'MGMT',port:1}]),managerSide:'right'}];
  const [route]=rackRoutes('a',new Map([['a',rack]]),[]);
  assert.equal(route.via,'U29 passthrough');
  const edge=panel.width/2-geometry.endPlate;
  const face=rack.depth/2-rack.inset;
  const entry=route.points.filter(([,y,z])=>Math.abs(y-28.5*44.45)<.01 && z===face);
  assert.equal(entry.length,1);
  assert.ok(Math.abs(entry[0][0])+route.cable.diameter/2<edge);
  assert.throws(()=>checkDevice('invalid',{...panel,width:390}),/brush opening/);
});

test('a copper jumper continues through two couplers and stops when the bridge is removed',()=>{
  const rack=rackWith(item('coupler',45),item('coupler',42,{deviceId:'panel2'}),item('ccr2004',40),item('olt',20));
  const jack=(device,bank,port=1)=>({device,bank,port});
  rack.cables=[
    ethernet([jack('ccr2004','RJ45'),jack('coupler','front')]),
    ethernet([jack('panel2','rear'),jack('olt','MGMT')]),
    ethernet([jack('coupler','rear'),jack('panel2','front')])
  ];
  const routes=()=>rackRoutes('x',new Map([['x',rack]]),[]);
  for (const link of routes()) assert.deepEqual(new Set(link.copperPath),new Set(rack.cables));
  rack.cables.pop();
  assert.ok(routes().every(l=>!l.copperPath));
});
