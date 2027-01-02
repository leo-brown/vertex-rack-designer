import test from 'node:test';
import assert from 'node:assert/strict';
import {connectionPorts} from '../public/js/core/ports.js';
import {fibre,readCables} from '../public/js/core/cables.js';
import {distance} from '../public/js/core/cable-path.js';
import {rackRoutes,roomRoutes,pathLength} from '../public/js/core/routes.js';
import {newRack,readLayout,move,frameHeight,baseHeight,removeDevice} from '../public/js/core/rack.js';
import {newRoom,roomFile,readRoom,checkRoom,fitManagers} from '../public/js/core/room.js';
import {Mesh,PerspectiveCamera,Raycaster,Vector3} from '../public/vendor/three.module.js';
import {filterCables,cableMeshes,disposeCables,pickCable,lightCables,highlightCable} from '../public/js/render/connections.js';
import {sceneDetail} from '../public/js/render/detail.js';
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

test('nearby cable picking scales with the viewport and respects a closed lid',()=>{
  const link={points:[[0,-25,0],[0,25,0]]};
  const group={visible:true,children:[],userData:{entries:[],links:[link]}};
  const camera=new PerspectiveCamera(45,1,5,10000);
  const pick=(depth,limit)=>pickCable(new Raycaster(new Vector3(20,0,depth),new Vector3(0,0,-1)),
    group,camera,800,6,limit);
  assert.equal(pick(500),undefined);
  assert.equal(pick(4000),link);
  assert.equal(pick(4000,3900),undefined);
  assert.equal(pick(4000,4100),link);
  assert.equal(pick(500),undefined);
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

test('LC plugs have separate raised, pickable clips and clearance on a 9 mm pitch',()=>{
  for (const mode of ['simplex','duplex']) {
    const link={cable:{type:'fibre',mode,ends:[]},points:[[0,0,49],[0,0,100]],
      ports:[{point:[0,0,0],normal:[0,1],end:{bank:'panel'},termination:'LC/APC'}]};
    const group=cableMeshes([link]);
    group.updateMatrixWorld();
    const camera=new PerspectiveCamera();
    for (const x of mode==='simplex'?[0]:[-3.2,3.2]) {
      const pick=(dx,y,z)=>pickCable(new Raycaster(new Vector3(x+dx,y,z),new Vector3(1,0,0)),group,camera,800,0,6);
      // Approach from the side, stopping before reaching a neighbouring plug.
      assert.equal(pick(-3,4.8,13),link);
      assert.equal(pick(-3,3.6,13),undefined);
      assert.equal(pick(-3,5.9,13),undefined);
      assert.equal(pick(-3,-3.1,13),undefined);
      const top=new Raycaster(new Vector3(x+2.6,8,10),new Vector3(0,-1,0));
      assert.equal(pickCable(top,group,camera,800,0),undefined);
    }
    disposeCables(group);
  }
});

test('SC bails mirror on stacked PON cages and leave clearance for the keyed plug',()=>{
  const links=[false,true].map((inverted,i)=>{
    const y=-14*i;
    return {cable:{type:'fibre',mode:'simplex',ends:[]},points:[[0,y,49],[0,y,100]],
      ports:[{point:[0,y,0],normal:[0,1],width:14,inverted,end:{bank:'PON'},termination:'SC/UPC'}]};
  });
  const group=cableMeshes(links);
  group.updateMatrixWorld();
  const camera=new PerspectiveCamera();
  for (const [i,link] of links.entries()) {
    const pick=(x,y,z)=>{
      const point=new Vector3(x,-14*i+(i?-y:y),z);
      return pickCable(new Raycaster(point,new Vector3(0,0,-1)),group,camera,800,0,1.6);
    };
    assert.equal(pick(0,5.15,18),link); // release grip
    assert.equal(pick(6.5,1,18),link); // bent wire
    assert.equal(pick(0,4.1,18),undefined); // free travel above the key
    assert.equal(pick(0,3.75,28.6),link);
    assert.equal(pick(3,3.75,28.6),undefined);
    assert.equal(pick(2.8,2.8,32.5),undefined); // round boot
  }
  disposeCables(group);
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

test('a front to rear patch travels through the side of the small manager below its lid',()=>{
  const rack={...newRack('Office'),style:'two-post',width:500,depth:560,units:45,
    items:[{type:'uswProAggregation',u:35,deviceId:'agg'},{type:'unvr',u:32,deviceId:'recorder'}],
    cables:[{type:'fibre',mode:'duplex',length:1500,diameter:3.2,jacket:'#ffd324',managerSide:'right',
      ends:[{device:'agg',bank:'SFP+',port:22,termination:'LC/UPC'},
        {device:'recorder',bank:'SFP+',port:1,termination:'LC/UPC'}]}]};
  const racks=new Map([['rack',rack]]);
  for (const turn of [0,1,2,3]) {
    const room=fitManagers({...newRoom('Test'),places:[{id:'rack',turn,x:1000,z:600}]},racks,0,
      {start:[200,120,120,200][turn],end:[120,200,200,120][turn],between:200,depth:300,projection:0});
    const [placed]=roomRoutes(room,racks),[local]=rackRoutes('rack',racks,[room]);
    assert.equal(placed.via,'Right manager');
    assert.equal(placed.used,local.used);
    assert.ok(local.spare>0);
    const {frame}=placed.ports[0];
    assert.equal(frame.channels.find(m=>m.x>0).width,120);
    assert.ok(local.points.every((p,i)=>distance(p,frame.local(placed.points[i]))<1e-7));
    for (const z of [-1,1]) assert.ok(local.points.some(([x,,d])=>x>=250 && d*z>80));
    assert.ok(local.points.every(([x,,z])=>x<250 || (x<366 && z>-126 && z<136)));
    assert.ok(local.points.every(([x,,z])=>z>=-287 || x<=240));
    rack.cables[0].ends.reverse();
    assert.deepEqual(rackRoutes('rack',racks,[room])[0].points,[...local.points].reverse());
    rack.cables[0].ends.reverse();
  }
});

test('same-colour cables share finishes but only the traced strands and their splice are highlighted',()=>{
  const {room,racks}=sample();
  const [link]=roomRoutes(room,racks);
  const other={...link,cable:{...link.cable}},trunk={...link,cable:{...link.cable}};
  link.splices=[{cable:trunk.cable},{cable:trunk.cable}];
  const group=cableMeshes([link,other,trunk]);
  const meshes=group.children.filter(m=>m.isMesh);
  const finish=meshes[0].material,day=finish.emissiveIntensity;
  assert.ok(meshes.every(mesh=>mesh.material===finish));
  let disposed=0;
  finish.addEventListener('dispose',()=>disposed++);
  highlightCable(group,link);
  assert.equal(meshes[0].material.color.getHex(),0xff246f);
  lightCables(group,true);
  assert.ok(finish.emissiveIntensity<day);
  for (const mesh of meshes) assert.equal(mesh.material===finish,mesh.userData.link===other);
  highlightCable(group,other);
  for (const mesh of meshes) assert.equal(mesh.material===finish,mesh.userData.link!==other);
  highlightCable(group,null);
  lightCables(group,false);
  assert.ok(meshes.every(mesh=>mesh.material===finish && mesh.material.emissiveIntensity===day));
  highlightCable(group,link);
  disposeCables(group);
  assert.equal(disposed,1);
});

test('distant jackets share route vertices and restore their detailed picking geometry',()=>{
  const {room,racks}=sample();
  const group=cableMeshes(roomRoutes(room,racks));
  const strand=group.children.find(m=>m.isMesh),full=strand.geometry;
  const draw=sceneDetail(group);
  const camera=new PerspectiveCamera(45,1,1,100000);
  camera.position.z=50000;
  let overview;
  draw({domElement:{height:720},render(){overview=strand.geometry;}},group,camera);
  assert.equal(overview.attributes.position,full.attributes.position);
  assert.equal(overview.index.count,full.index.count/2);
  assert.ok(overview.index.array.every(i=>i<full.attributes.position.count));
  assert.equal(strand.geometry,full);
  let released=false;
  overview.addEventListener('dispose',()=>{released=true;});
  disposeCables(group);
  assert.equal(released,true);
});

test('BiDi exits follow the occupied LC slot on both rows through every rack rotation',()=>{
  const rack={...newRack('X'),items:['a','b'].map((deviceId,i)=>({type:'router',deviceId,u:9-i*4}))};
  const racks=new Map([['x',rack]]);
  for (const [mode,termination] of [['simplex','LC/UPC'],['duplex','LC/UPC'],['simplex','SC/UPC']]) {
    const ends=['a','b'].map((device,i)=>({device,port:2-i,bank:'SFP28',termination}));
    rack.cables=[{type:'fibre',mode,ends,length:1500,diameter:2,jacket:'#ffcf10'}];
    for (const turn of [0,1,2,3]) {
      const [link]=roomRoutes({...newRoom('Lab'),places:[{id:'x',turn,x:600,z:600}]},racks);
      assert.equal(link.error,undefined);
      for (const [i,p] of link.ports.entries()) {
        const lateral=(p.boot[0]-p.point[0])*p.normal[1]-(p.boot[2]-p.point[2])*p.normal[0];
        const expected=mode==='simplex' && termination==='LC/UPC'?(i?3.2:-3.2):0;
        assert.ok(Math.abs(lateral-expected)<1e-6);
      }
    }
  }
});

test('jacket picking matches the full triangle test across bends and rack transforms',()=>{
  const {room,racks}=sample();
  const group=cableMeshes(roomRoutes(room,racks));
  group.rotation.y=.6;
  group.position.set(45,89,150);
  group.updateMatrixWorld();
  const mesh=group.children.find(m=>m.isMesh);
  const {geometry:g}=mesh;
  const vertices=g.attributes.position;
  const direction=new Vector3(.4,-1,.3).normalize();
  let hits=0;
  for (let j=0;j<vertices.count;j+=97) {
    const point=new Vector3().fromBufferAttribute(vertices,j).applyMatrix4(mesh.matrixWorld);
    const ray=new Raycaster(point.addScaledVector(direction,-300),direction);
    const expected=[],actual=[];
    const {start,count}=g.drawRange;
    Mesh.prototype.raycast.call(mesh,ray,expected);
    mesh.raycast(ray,actual);
    assert.deepEqual(actual.map(h=>h.faceIndex),expected.map(h=>h.faceIndex));
    assert.deepEqual(g.drawRange,{start,count});
    hits+=actual.length;
  }
  assert.ok(hits>0);
  disposeCables(group);
});

test('OLT uplinks prefer the right open manager without changing the switch end',()=>{
  const {room,racks,cable}=sample();
  const rack=racks.get('alpha');
  rack.items[0].type='olt';
  const ends=cable.ends.map((e,i)=>({...e,port:1,bank:i?'SFP28':'SFP+',termination:'LC/UPC'}));
  Object.assign(cable,{type:'fibre',mode:'duplex',diameter:3.2,jacket:'#ffd324',ends});
  const left={manager:true,x:680,z:600,width:120,height:2134,depth:300,turn:0};
  const right={...left,x:1400,width:200};
  room.places.push(left,right);
  room.runway.crossDrops=[740,1500,3500];
  for (const type of ['olt','olt4']) {
    rack.items[0].type=type;
    for (const order of [ends,[...ends].reverse()]) {
      cable.ends=order;
      const [link]=roomRoutes(room,racks);
      assert.ok(link.points.some(([x,y])=>x===1500 && y===2300));
      assert.ok(link.points.some(([x,y])=>x===3500 && y===2300));
      assert.equal(link.ports.find(p=>p.end.rack==='beta').managerSide,undefined);
    }
  }
  room.places.pop();
  const [fallback]=roomRoutes(room,racks);
  assert.ok(fallback.points.some(([x,y])=>x===740 && y===2300));
  assert.equal(cable.managerSide,undefined);
});

test('a waterfall directly above a manager takes priority over a shorter diagonal',()=>{
  const {room,racks,cable}=sample();
  room.places.push({manager:true,x:1400,z:600,width:200,height:2134,depth:300,turn:0});
  room.runway.crossDrops=[950,1500,3500];
  const [link]=roomRoutes(room,racks);
  assert.equal(link.ports[0].frame.channels.length,1);
  assert.ok(link.points.some(([x,y,z])=>x===1500 && y===2300 && z===850));
  assert.ok(!link.points.some(([x,y,z])=>x===950 && y===2300 && z===850));
  cable.ends.reverse();
  assert.equal(roomRoutes(room,racks)[0].used,link.used);
});

test('an inter-rack fibre can select a waterfall on one end and leave the other automatic',()=>{
  const {room,racks,cable}=sample();
  const ends=cable.ends.map(e=>({...e,termination:'LC/UPC'}));
  Object.assign(cable,{type:'fibre',mode:'duplex',diameter:3.2,jacket:'#ffd324',ends});
  room.places.push({manager:true,x:1400,z:600,width:200,height:2134,depth:300,turn:0});
  room.runway.crossDrops=[950,1500,3500];
  ends[0].managerSide='right';
  for (const order of [ends,[...ends].reverse()]) {
    cable.ends=order;
    const [saved]=readCables([cable],id=>id);
    assert.deepEqual(saved.ends,order);
    const [link]=roomRoutes(room,racks);
    assert.ifError(link.error);
    assert.ok(link.points.some(([x,y])=>x===1500 && y===2300));
    assert.match(link.via,/right manager/);
    assert.equal(link.ports.find(p=>p.end.rack==='beta').managerSide,undefined);
  }
  ends[0].managerSide='left';
  assert.match(roomRoutes(room,racks)[0].error,/No left manager/);
  ends[0].managerSide='bad';
  assert.throws(()=>readCables([cable],id=>id),/manager/);
});

test('rear server optics and copper management resolve independently in a rack',()=>{
  const server={type:'r760',u:8,deviceId:'server',fibreNotes:{'SFP 2':'Second uplink'}};
  const peer={type:'router',u:3,deviceId:'peer',side:'rear'};
  const cables=[1,2].map(port=>({
    type:'fibre',mode:'duplex',length:2000,diameter:2,jacket:'#ffcc00',
    ends:[{device:'server',bank:'SFP',port,termination:'LC/UPC'},
      {device:'peer',bank:'SFP28',port,termination:'LC/UPC'}]
  }));
  cables.push({type:'ethernet',length:2000,diameter:6,jacket:'#239050',
    ends:['server','peer'].map(device=>({device,bank:'MGMT',port:1}))});
  const rack={...newRack(),depth:1100,items:[server,peer],cables};
  readLayout({version:1,rack});
  const links=rackRoutes('test',new Map([['test',rack]]),[]);
  assert.deepEqual(links.map(l=>l.ports[0].label),['Fibre 1','Fibre 2','iDRAC']);
  assert.equal(links[1].ports[0].handoff,'Second uplink');
  for (const link of links) {
    assert.ifError(link.error);
    const [source]=link.ports;
    assert.equal(source.sign,-1);
    assert.ok(source.boot[2]<source.point[2]);
    assert.ok(link.spare>0);
  }
  const wrong={...cables[2],ends:[{device:'server',bank:'SFP',port:1},cables[2].ends[1]]};
  assert.throws(()=>readCables([wrong]),/same cable type/);
});

test('adjacent rear optics share a manager unless a runway drop was requested',()=>{
  const {room,racks}=sample();
  room.places[1].x=1600;
  room.places.push({manager:true,x:1400,z:600,width:200,height:2134,depth:300,turn:0});
  room.runway.crossDrops=[1500,1900];
  racks.get('beta').items=[{type:'r760',u:17,deviceId:'server'}];
  room.cables=[1,2].map(port=>({
    type:'fibre',mode:'duplex',length:2500,diameter:2,jacket:'#ffd324',
    ends:[{rack:'alpha',device:'one',bank:'SFP28',port,termination:'LC/UPC'},
      {rack:'beta',device:'server',bank:'SFP',port,termination:'LC/UPC'}]
  }));
  const links=roomRoutes(room,racks);
  for (const link of links) {
    assert.ifError(link.error);
    assert.equal(link.via,'Shared manager · rear opening');
    assert.ok(link.points.every(([,y])=>y<2134));
    assert.ok(link.spare>0);
  }
  const [first]=room.cables;
  first.ends.reverse();
  assert.deepEqual(roomRoutes(room,racks)[0].points,links[0].points.slice().reverse());
  first.ends[1].managerSide='right';
  assert.match(roomRoutes(room,racks)[0].via,/right manager/);
  delete first.ends[1].managerSide;
  room.places.pop();
  assert.ok(roomRoutes(room,racks)[0].points.some(([,y])=>y===2300));
});

test('overlapping fibre runs keep separate tracks through both runway bends',()=>{
  const {room,racks,cable}=sample();
  room.places=[{id:'alpha',x:0,z:1000,turn:1},{id:'beta',x:4200,z:1000,turn:3}];
  room.runway.crossDrops=[];
  room.runway.sideDrops=[1200];
  room.cables.push({...cable,ends:cable.ends.map(e=>({...e,port:1}))});
  const links=roomRoutes(room,racks);
  const tracks=links.map(l=>l.points.filter(([x,y,z])=>y>2300 && z<950));
  assert.ok(tracks.every(points=>points.length>180));
  for (const point of tracks[0]) assert.ok(tracks[1].every(other=>distance(point,other)>=7));
  for (const c of room.cables) c.ends.reverse();
  assert.deepEqual(roomRoutes(room,racks).map(l=>l.used),links.map(l=>l.used));
});
