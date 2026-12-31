import test from 'node:test';
import assert from 'node:assert/strict';
import {connectionPorts} from '../public/js/core/ports.js';
import {fibre,readCables} from '../public/js/core/cables.js';
import {distance} from '../public/js/core/cable-path.js';
import {rackRoutes,roomRoutes,pathLength} from '../public/js/core/routes.js';
import {newRack,readLayout,move,frameHeight,baseHeight,removeDevice} from '../public/js/core/rack.js';
import {newRoom,roomFile,readRoom,checkRoom,fitManagers} from '../public/js/core/room.js';
import {PerspectiveCamera,Raycaster,Vector3} from '../public/vendor/three.module.js';
import {filterCables,cableMeshes,disposeCables,pickCable} from '../public/js/render/connections.js';
import {labelAnchors} from '../public/js/render/callouts.js';

// Two independently named projects with a fibre crossbar and both side arms.
function sample() {
  const racks=new Map(['alpha','beta'].map(id=>[id,{...newRack(id),items:[
    {type:'router',u:9,label:'Core',deviceId:'one'},
    {type:'crs518',u:5,deviceId:'two'}
  ]}]));
  const ends=[...racks.keys()].map(rack=>({rack,device:'one',port:2}));
  const cable={type:fibre.id,length:6000,ends};
  const room={...newRoom('Lab'),places:[{id:'alpha',x:800,z:0,turn:0},{id:'beta',x:3250,z:0,turn:0}],
    runway:{width:240,left:400,right:4600,back:600,end:3600,base:2300,centre:null,
      crossDrops:[950,3500,4000],sideDrops:[1200,2800],supports:false},cables:[cable]};
  checkRoom(room,racks);
  return {room,racks,cable};
}

test('room routes follow the second optic, nearest outlets and updated device identities',()=>{
  const {room,racks}=sample();
  const [r]=roomRoutes(room,racks);
  assert.deepEqual(r.ports.map(p=>p.point[0]),[929,3379]);
  assert.equal(r.points[20][0],950);
  assert.equal(r.points.at(-21)[0],3500);
  assert.equal(r.used,Math.round(pathLength(r.points)+2*fibre.bootLength));
  assert.equal(r.used+r.spare,6000);
  const moved=move(racks.get('alpha'),9,20);
  moved.items[0].label='Renamed';
  racks.set('alpha',moved);
  const [after]=roomRoutes(room,racks);
  assert.match(after.ports[0].title,/Renamed/);
  assert.ok(after.used<r.used);
  assert.equal(labelAnchors(moved).length,1);
  const missing=removeDevice(moved,20);
  missing.items.push({type:'router',u:20});
  racks.set('alpha',missing);
  assert.match(roomRoutes(room,racks)[0].error,/missing/);
});

test('routes bend around both elbows and follow a changed runway in either direction',()=>{
  const {room,racks,cable}=sample();
  room.places=[{id:'alpha',x:0,z:1000,turn:1},{id:'beta',x:4200,z:1000,turn:3}];
  room.runway.crossDrops=[];
  room.runway.sideDrops=[1200];
  const [forward]=roomRoutes(room,racks);
  assert.deepEqual(forward.ports.map(p=>p.normal[0]),[1,-1]);
  assert.ok(forward.points.filter(([x,,z])=>x>405&&x<600&&z>600&&z<810).length>=8);
  assert.ok(forward.points.some(([x,,z])=>x>2100 && x<2900 && z===600));
  cable.ends.reverse();
  assert.equal(roomRoutes(room,racks)[0].used,forward.used);
  room.runway.back-=100;
  assert.equal(roomRoutes(room,racks)[0].used,forward.used+200);
  delete room.runway;
  assert.match(roomRoutes(room,racks)[0].error,/runway/);
});

test('rack cutaways retain just the local plug and stop at the top of each rack',()=>{
  const {room,racks}=sample();
  for (const [id,rack] of racks) {
    const [stub]=rackRoutes(id,racks,[room]);
    assert.equal(stub.plugs.length,1);
    assert.equal(stub.plugs[0].point[0],-171);
    assert.equal(stub.points.at(-1)[1],frameHeight(rack)-baseHeight(rack));
    assert.ok(stub.points.every(([x])=>Math.abs(x)<=rack.width/2));
    const group=cableMeshes([stub]);
    assert.equal(group.children.length,3);
    for (const mesh of group.children.filter(m=>m.isMesh))
      assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    disposeCables(group);
  }
});

test('local patching works without a runway and occupies its ports in room view',()=>{
  const {room,racks}=sample();
  const rack=racks.get('alpha');
  const ends=['one','two'].map(device=>({device,port:1}));
  rack.cables=[{type:fibre.id,length:100,ends}];
  assert.equal(connectionPorts(rack).filter(p=>p.type==='fibre').length,32);
  const [patch]=rackRoutes('alpha',racks,[]);
  assert.ok(patch.spare<0);
  assert.deepEqual(readLayout({version:1,rack}),rack);
  assert.equal(roomRoutes(room,racks).length,2);
  ends[0].port=2;
  assert.throws(()=>checkRoom(room,racks),/already/);
});

test('portable links resolve project names, reject duplicate ports and protect linked racks',()=>{
  const {room,racks,cable}=sample();
  const portable=roomFile(room,racks);
  const renamed=new Map([['a',racks.get('alpha')],['b',racks.get('beta')]]);
  const restored=readRoom(portable,renamed);
  assert.deepEqual(restored.cables[0].ends.map(e=>e.rack),['a','b']);
  assert.equal(roomRoutes(restored,renamed)[0].used,roomRoutes(room,racks)[0].used);
  assert.throws(()=>readCables([cable,cable],id=>id),/one cable/);
  assert.throws(()=>readCables([{...cable,length:0}],id=>id),/duplex/);
  room.places.pop();
  assert.throws(()=>checkRoom(room,racks),/removing/);
});

test('pick a strand, its connector or nearby pixels and ignore hidden or blocked fibres',()=>{
  const {room,racks}=sample();
  const [link]=roomRoutes(room,racks);
  const group=cableMeshes([link]);
  group.updateMatrixWorld();
  const camera=new PerspectiveCamera(45,1,1,10000);
  const [x,y,z]=link.ports[0].point;
  const pick=dx=>new Raycaster(new Vector3(x+dx,y,z+1000),new Vector3(0,0,-1));
  assert.equal(pickCable(pick(3),group,camera,800,0),link);
  const [a,b,c]=link.points[14];
  const near=new Raycaster(new Vector3(a+5,b,c+1000),new Vector3(0,0,-1));
  assert.equal(pickCable(near,group,camera,800,7),link);
  assert.equal(pickCable(near,group,camera,800,7,100),undefined);
  assert.equal(pickCable(pick(-100),group,camera,800,7),undefined);
  filterCables(group,new Set(['Copper','Power']));
  assert.equal(group.visible,true);
  assert.equal(group.children.some(m=>m.visible),false);
  assert.equal(pickCable(pick(3),group,camera,800,0),undefined);
  assert.equal(pickCable(near,group,camera,800,7),undefined);
  filterCables(group,new Set(['Fibre']));
  assert.equal(pickCable(near,group,camera,800,7),link);
  group.visible=false;
  assert.equal(pickCable(pick(3),group,camera,800,7),undefined);
  disposeCables(group);
});

test('extending a foot behind a stationary post leaves the fibre in place',()=>{
  const {room,racks}=sample();
  const rack=racks.get('alpha');
  rack.style='two-post';
  const [p]=room.places;
  p.z=100;
  const [before]=roomRoutes(room,racks);
  rack.depth+=100;
  rack.rearFoot=500;
  p.z-=100;
  const [after]=roomRoutes(room,racks);
  assert.ok(!before.error && !after.error);
  assert.deepEqual(after.points,before.points);
});

test('flipping a connected router keeps its cable on the same optic in both views',()=>{
  const {room,racks,cable}=sample();
  const [before]=roomRoutes(room,racks);
  const rack=move({...racks.get('alpha'),openRear:true},9,9,'front','rear');
  racks.set('alpha',rack);
  const [after]=roomRoutes(room,racks);
  assert.equal(after.error,undefined);
  assert.equal(after.cable,cable);
  assert.deepEqual(after.ports[1].point,before.ports[1].point);
  assert.equal(after.ports[0].normal[1],-before.ports[0].normal[1]);
  assert.equal(after.ports[0].point[0],1271);
  assert.notEqual(after.used,before.used);
  const [stub]=rackRoutes('alpha',racks,[room]);
  assert.equal(stub.plugs[0].point[0],171);
  assert.equal(stub.used,after.used);
});

test('local fibre runs through the chosen manager in the rack and every room orientation',()=>{
  const rack={...newRack('OLT'),style:'two-post',width:500,depth:560,units:47,
    items:[{type:'olt',u:42,deviceId:'olt'},{type:'ianos',u:30,deviceId:'panel',
      modules:['Y3-1',null,null,null,null,null]}]};
  const cable={type:'fibre',length:2000,diameter:2,jacket:'#ffd324',mode:'simplex',
    ends:[{device:'olt',bank:'PON',port:2,termination:'SC/UPC'},
      {device:'panel',bank:'panel',port:1,termination:'LC/APC'}]};
  rack.cables=[cable];
  const racks=new Map([['r',rack]]);
  const direct=rackRoutes('r',racks,[])[0];
  assert.ok(direct.points.every(p=>Math.abs(p[0])<rack.width/2));
  for (const turn of [0,1,2,3]) {
    const room=fitManagers({...newRoom('Lab'),places:[{id:'r',x:1000,z:600,turn}]},racks,0,
      {start:120,between:200,end:200,depth:300,projection:0});
    for (const side of ['left','right']) {
      cable.managerSide=side;
      const copy=readLayout({version:1,rack});
      assert.equal(copy.cables[0].managerSide,side);
      const [local]=rackRoutes('r',racks,[room]);
      const [placed]=roomRoutes(room,racks);
      assert.equal(local.used,placed.used);
      assert.ok(local.used>direct.used);
      assert.ok(local.points.some(([x])=>(side==='right'?x:-x)>rack.width/2+30));
      const {frame}=placed.ports[0];
      assert.ok(local.points.every((p,i)=>distance(p,frame.local(placed.points[i]))<1e-7));
      const manager=frame.channels.find(m=>side==='right'?m.x>0:m.x<0);
      assert.ok(local.points.some(([x,y,z])=>Math.abs(x-manager.x)<1 && y>1400 && y<1700 &&
        Math.abs(z-manager.z)<manager.depth/2));
      cable.ends.reverse();
      const reverse=rackRoutes('r',racks,[room])[0];
      assert.deepEqual(reverse.points,[...local.points].reverse());
      cable.ends.reverse();
    }
    assert.match(roomRoutes({...room,places:room.places.filter(p=>!p.manager)},racks)[0].error,/No right manager/);
  }
});

test('dense OLT leads stay separate in the manager and keep individually selectable plugs',()=>{
  const rack={...newRack('Access'),style:'two-post',width:500,depth:560,units:45,
    items:[{type:'olt',u:42,deviceId:'top'},{type:'olt',u:41,deviceId:'lower'},
      {type:'ianos',u:30,deviceId:'panel',modules:['Access',null,null,null,null,null]}],
    cables:Array.from({length:16},(_,i)=>({
      type:'fibre',length:2000,diameter:2,jacket:'#ffd324',mode:'simplex',managerSide:'right',
      ends:[{device:i<8?'top':'lower',bank:'PON',port:i%8+1,termination:'SC/UPC'},
        {device:'panel',bank:'panel',port:i+1,termination:'LC/APC'}]
    }))};
  const racks=new Map([['r',rack]]);
  const room=fitManagers({...newRoom('Lab'),places:[{id:'r',x:1000,z:600,turn:0}]},racks,0,
    {start:120,between:200,end:200,depth:300,projection:0});
  const paths=()=>rackRoutes('r',racks,[room]);
  const links=paths();
  assert.deepEqual(paths().map(l=>l.points),links.map(l=>l.points));
  // Cut across the vertical section between the OLTs and their panel.
  const section=[];
  for (const {points} of links) {
    const i=points.findIndex(p=>p[1]<1550);
    const [x,y,z]=points[i-1],[a,b,c]=points[i];
    const t=(1550-y)/(b-y),centre=[x+t*(a-x),1550,z+t*(c-z)];
    assert.ok(centre[0]>rack.width/2);
    assert.ok(section.every(other=>distance(centre,other)>2));
    section.push(centre);
  }
  assert.ok(Math.max(...section.map(p=>p[2]))-Math.min(...section.map(p=>p[2]))>5);

  const group=cableMeshes(links);
  group.updateMatrixWorld();
  const camera=new PerspectiveCamera(45,1,1,10000);
  const last=links.at(-1);
  const [x,y,z]=last.ports[0].point;
  const ray=new Raycaster(new Vector3(x+4,y,z+32),new Vector3(0,0,-1));
  assert.equal(pickCable(ray,group,camera,800,0)===last,true);
  filterCables(group,new Set(['Power']));
  assert.equal(pickCable(ray,group,camera,800,0),undefined);
  disposeCables(group);
});
