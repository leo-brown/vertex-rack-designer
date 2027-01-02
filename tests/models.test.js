import test from 'node:test';
import assert from 'node:assert/strict';
import {Box3,Matrix4, Raycaster, Vector3} from '../public/vendor/three.module.js';
import {cableManager, frame, equipment, disposeFrame, setStatusLight} from '../public/js/render/models.js';
import {fitManagers,managerSize,newRoom} from '../public/js/core/room.js';
import {networkPorts,networkLayout,connectionPorts} from '../public/js/core/ports.js';
import {managerLayout,rowCentre,loopTies} from '../public/js/core/manager.js';
import {indicatorLayout} from '../public/js/render/indicators.js';
import {devices,checkDevice,deviceFor,frameSpec} from '../public/js/core/catalog.js';
import {newRack,readLayout,insert,position,mountingPlane,pitch,frameHeight,baseHeight} from '../public/js/core/rack.js';

// The rail number texture is incidental to the geometry being tested.
function testFrame(rack) {
  globalThis.document = {createElement:()=>({getContext:()=>({scale(){},fillText(){}})})};
  try { return frame(rack); }
  finally { delete globalThis.document; }
}

// Measure the first visible surface from the selected end of the rack.
function hit(object,x,y,side=1) {
  const ray = new Raycaster(new Vector3(x,y,side*700),new Vector3(0,0,-side));
  return ray.intersectObject(object)[0]?.point.z;
}

for (const style of ['two-post','four-post']) {
  test(style+' mounting holes pass through the flanges on both faces',()=>{
    const rack = {...newRack(),style,units:3};
    const model = testFrame(rack);
    model.updateMatrixWorld(true);
    for (const side of [-1,1]) for (const end of [-1,1]) {
      for (const dy of [-15.875,0,15.875]) {
        const x = side*232.55, y = position(2)+dy;
        assert.equal(hit(model,x,y,end),undefined);
        assert.equal(hit(model,x+2,y+2,end),undefined);
        assert.ok(Math.abs(hit(model,x+3,y+3,end)-end*mountingPlane(rack))<0.01);
      }
    }
    disposeFrame(model);
  });
}

test('mounting washers have equal horizontal and vertical radii',()=>{
  const model = equipment('blank');
  model.updateMatrixWorld(true);
  for (const [dx,dy] of [[5,0],[0,5],[-5,0],[0,-5]]) {
    assert.ok(Math.abs(hit(model,232.55+dx,15.875+dy)-2.6)<0.01);
  }
});

test('OLT rear sockets match the fitted modules and have separate indices',()=>{
  globalThis.document = {createElement:()=>({getContext:()=>({scale(){},translate(){},fillText(){},fillRect(){}})})};
  try {
    for (const secondPsu of [true,false,true]) {
      const item = {type:'olt',secondPsu};
      const model = equipment(item.type,item);
      const sockets = model.children.filter(mesh=>mesh.name==='IEC C14');
      const leds = model.children.filter(mesh=>mesh.name==='AC PSU LED');
      assert.deepEqual(leds.map(mesh=>mesh.userData.socket),secondPsu?[0,1]:[0]);
      assert.ok(sockets.every(mesh=>mesh.position.y===deviceFor(item).socketY));
      assert.deepEqual(sockets.map(mesh=>mesh.position.x),deviceFor(item).sockets);
      assert.deepEqual(sockets.map(mesh=>mesh.userData.socket),secondPsu?[0,1]:[0]);
    }
  } finally { delete globalThis.document; }
});

test('OLT has a separate status light, eight PON LEDs, two SFP+ LEDs and a management LED',()=>{
  const ctx = {scale(){},translate(){},fillRect(){},fillText(){}};
  globalThis.document = {createElement:()=>({getContext:()=>ctx})};
  try {
    const model = equipment('olt');
    const copy = model.clone();
    const led = setStatusLight(copy,'off');
    assert.ok(led.position.x < -200);
    assert.notEqual(led.material,model.getObjectByName('OLT status LED').material);
    assert.equal(setStatusLight(copy,'white').material.color.getHex(),0xffffff);
    assert.equal(setStatusLight(copy,'flashing').material,setStatusLight(model,'blue').material);
    const lights = [];
    const matrix = new Matrix4();
    for (const mesh of model.children) {
      if (!mesh.isInstancedMesh || mesh.geometry.type!=='CylinderGeometry') continue;
      for (let i=0;i<mesh.count;i++) {
        mesh.getMatrixAt(i,matrix);
        const point = new Vector3().setFromMatrixPosition(matrix);
        if (point.z>0 && Math.abs(point.x)<221 && point.x!==led.position.x) lights.push(point);
      }
    }
    assert.equal(lights.length,11);
    assert.ok(lights.some(p=>p.x===-28));
    assert.equal(lights.filter(p=>p.x<-70).length,8);
    assert.ok(lights.every(p=>p.y===0));
  } finally { delete globalThis.document; }
});

test('two-post feet span the centre and both sides, forward and back',()=>{
  const model = testFrame({...newRack(),style:'two-post',units:3});
  model.updateMatrixWorld(true);
  for (const z of [-365,365]) for (const x of [-225,0,225]) {
    const ray = new Raycaster(new Vector3(x,10,z),new Vector3(0,-1,0));
    assert.ok(Math.abs(ray.intersectObject(model)[0]?.point.y+2*44.45-8)<0.001);
  }
  disposeFrame(model);
});

test('two-post bases have an open centre down to the floor and retain both cross rails',()=>{
  for (const [width,depth,rearFoot] of [[500,560],[600,750,450],[500,400,38]]) {
    const rack={...newRack(),style:'two-post',units:3,width,depth,rearFoot};
    const model=testFrame(rack);
    model.updateMatrixWorld(true);
    const plane=mountingPlane(rack);
    for (const x of [-220,0,220]) {
      for (const z of [-plane+6,0,plane-6]) {
        const ray=new Raycaster(new Vector3(x,10,z),new Vector3(0,-1,0));
        assert.equal(ray.intersectObject(model).length,0);
      }
      for (const side of [-1,1]) assert.equal(hit(model,x,-pitch,side),side*plane);
    }
    disposeFrame(model);
  }
});

test('two-post top ears span the rack and extend 75 mm beyond each post face',()=>{
  for (const [units,width,depth] of [[3,500,350],[45,600,560],[48,800,1000]]) {
    const rack={...newRack(),style:'two-post',units,width,depth};
    const model=testFrame(rack);
    model.updateMatrixWorld(true);
    const top=frameHeight(rack)-baseHeight(rack);
    const edge=mountingPlane(rack)+75;
    // Cast a ray through the plate to distinguish a hole from painted detail.
    const through=(x,y,z,direction)=>new Raycaster(
      new Vector3(x,y,z),new Vector3(0,direction,0)
    ).intersectObject(model)[0]?.point.y;
    for (const side of [-1,1]) {
      for (const x of [1-width/2,0,width/2-1]) {
        const z=side*(edge-25);
        assert.ok(Math.abs(through(x,top+10,z,-1)-top)<0.001);
        assert.ok(Math.abs(through(x,units*pitch,z,1)-(top-4))<0.001);
      }
      assert.ok(Math.abs(through(0,top+10,side*(edge-0.1),-1)-top)<0.001);
      assert.ok(through(0,top+10,side*(edge+0.1),-1)<0);
    }
    disposeFrame(model);
  }
});

test('CCR2004 has two independent rear inlets and two banks of eight copper ports',()=>{
  const marks=[];
  const ctx={scale(){},translate(){},fillText(text){marks.push(text);}};
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  try {
    const model=equipment('ccr2004');
    const device=deviceFor({type:'ccr2004'});
    const sockets=model.children.filter(mesh=>mesh.name==='IEC C14');
    assert.deepEqual(sockets.map(m=>[m.userData.socket,m.position.x,m.position.y,m.position.z]),
      device.sockets.map((x,i)=>[i,x,-2,-215.5]));
    assert.equal(sockets.length,2);
    for(let i=1;i<=16;i++) assert.ok(marks.includes(i===15?'15/BOOT':String(i)));
    for(const mark of ['SFP+ 1','SFP+ 2','CONSOLE','USB']) assert.ok(marks.includes(mark));
  } finally {delete globalThis.document;}
});

test('RB3011 has a shallow 1U case, a rear DC jack and ten labelled Ethernet ports',()=>{
  const marks=[];
  const ctx={scale(){},translate(){},fillRect(){},fillText(text){marks.push(text);}};
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  try {
    const model=equipment('rb3011'),device=deviceFor({type:'rb3011'});
    assert.deepEqual([device.units,device.width,device.depth,device.height],[1,443,92,44]);
    model.updateMatrixWorld(true);
    assert.ok(Math.abs(hit(model,device.sockets[0],device.socketY,-1)+97)<0.001);
    for (let i=1;i<=10;i++) assert.ok(marks.includes('ETH'+i));
    for (const mark of ['SFP','USB','CONSOLE','DC IN']) assert.ok(marks.includes(mark));
  } finally {delete globalThis.document;}
});

test('CRS518 has 16 SFP28 and two QSFP28 cages and a pair of indexed AC inlets',()=>{
  globalThis.document={createElement:()=>({getContext:()=>({scale(){},translate(){},fillText(){}})})};
  try {
    const model=equipment('crs518');
    const device=deviceFor({type:'crs518'});
    const sockets=model.children.filter(mesh=>mesh.name==='IEC C14');
    assert.deepEqual(sockets.map(m=>[m.userData.socket,m.position.x,m.position.z]),[[0,172,-273.5],[1,109,-273.5]]);
    assert.deepEqual([device.width,device.depth,device.height],[443,268,44]);
    const widths=[];
    const matrix=new Matrix4();
    for(const mesh of model.children) {
      if(!mesh.isInstancedMesh || mesh.geometry.type!=='BoxGeometry') continue;
      for(let i=0;i<mesh.count;i++) {
        mesh.getMatrixAt(i,matrix);
        const scale=new Vector3().setFromMatrixScale(matrix);
        if(matrix.elements[14]===3 && Math.abs(scale.y-9.8)<0.001) widths.push(scale.x);
      }
    }
    assert.equal(widths.filter(w=>w===14).length,16);
    assert.equal(widths.filter(w=>w===19).length,2);
  } finally {delete globalThis.document;}
});

test('RS822RP+ uses the chassis depth, four tray locks and separate vertical AC inlets',()=>{
  globalThis.document={createElement:()=>({getContext:()=>({scale(){},translate(){},fillText(){}})})};
  try {
    const model=equipment('rs822rp');
    model.updateMatrixWorld(true);
    const nas=deviceFor({type:'rs822rp'});
    assert.deepEqual([nas.width,nas.depth,nas.height],[430.5,483.6,44]);
    const sockets=model.children.filter(m=>m.name==='IEC C14');
    assert.deepEqual(sockets.map(m=>[m.userData.socket,m.position.x,m.position.z]),[[0,194,-489.1],[1,109,-489.1]]);
    for (const mesh of sockets) assert.ok(Math.abs(mesh.rotation.z)>1);
    for(let i=0;i<4;i++) assert.ok(hit(model,(i-1.5)*107+1,-7)>7);
  } finally { delete globalThis.document; }
});


test('both vertical managers are open through the top with the front fitted or removed',()=>{
  for (const width of [120,200]) for (const doorOpen of [false,true]) {
    const channel=cableManager({width,height:1950,depth:300,doorOpen});
    channel.updateMatrixWorld(true);
    for (const x of [-width/2+10,0,width/2-10]) {
      const ray=new Raycaster(new Vector3(x,2000,0),new Vector3(0,-1,0));
      assert.ok(Math.abs(ray.intersectObject(channel)[0]?.point.y-16)<1e-6);
    }
    channel.children.forEach(mesh=>mesh.dispose());
  }
});

test('small manager has through slots on the rear and both returns',()=>{
  const channel=cableManager({width:120,height:1950,depth:300,doorOpen:true});
  channel.updateMatrixWorld(true);
  const rear=(x,y)=>new Raycaster(new Vector3(x,y,-250),new Vector3(0,0,1),0,108).intersectObject(channel);
  const side=(sign,y)=>new Raycaster(new Vector3(sign*100,y,-138),new Vector3(-sign,0,0),0,50).intersectObject(channel);
  for (const sign of [-1,1]) {
    assert.equal(rear(sign*30,975).length,0);
    assert.equal(side(sign,975).length,0);
    assert.ok(rear(sign*30,1030).length);
    assert.ok(side(sign,1030).length);
  }
  assert.ok(rear(0,975).length);
  channel.children.forEach(mesh=>mesh.dispose());
});

test('shared ties fit stretched slots and cover the deepest cable once per row',()=>{
  const manager={width:120,height:2100,depth:300};
  const layout=managerLayout(manager);
  const {step}=layout;
  assert.equal(rowCentre(layout,-1),step/2);
  assert.equal(rowCentre(layout,2200),manager.height-step/2);
  const link=depth=>({strap:{manager,from:step,to:3*step,depth}});
  const groups=loopTies([link(40),link(52),{...link(90),remote:true}]);
  const {bands}=groups.get(manager);
  assert.deepEqual([...bands.values()],[{y:step*1.5,depth:52},{y:step*2.5,depth:52}]);
  const channel=cableManager({...manager,doorOpen:true});
  channel.updateMatrixWorld(true);
  for (const {y} of bands.values()) for (const x of layout.panel.centres) {
    const ray=new Raycaster(new Vector3(x,y,-250),new Vector3(0,0,1),0,108);
    assert.equal(ray.intersectObject(channel).length,0);
  }
  channel.children.forEach(mesh=>mesh.dispose());
});

test('the medium clip-on cover masks both perforated columns until selected',()=>{
  const medium=cableManager({width:200,height:1950,depth:300});
  medium.updateMatrixWorld(true);
  const lid=medium.getObjectByName('Manager cover');
  assert.ok(lid.visible);
  assert.equal(medium.getObjectByName('Manager door'),undefined);
  // Removing the cover must expose the two through holes and the web
  // between them without changing the frame or the top cable entrance.
  const ray=new Raycaster(new Vector3(),new Vector3(0,0,-1));
  function surface(x,y) {
    ray.ray.origin.set(x,y,700);
    return ray.intersectObject(medium).find(hit=>hit.object.visible)?.point.z;
  }
  for (const x of [-48,0,48]) assert.ok(Math.abs(surface(x,65)-150)<1e-6);
  assert.ok(surface(0,1910)<0);
  lid.visible=false;
  for (const x of [-48,48]) assert.equal(surface(x,65),undefined);
  assert.ok(surface(0,65)<0);
  medium.children.forEach(mesh=>mesh.dispose());
});

// Record the same printing commands that go into the faceplate texture.
function faceplate(type) {
  const marks=[],rules=[];
  let angle=0;
  const ctx={
    scale(){},translate(){},save(){},restore(){angle=0;},rotate(a){angle=a;},
    fillText(name,x,y){marks.push({name,x,y,angle});},
    fillRect(...rule){rules.push(rule);}
  };
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  try { return {model:equipment(type),marks,rules}; }
  finally { delete globalThis.document; }
}

test('a new copper layout shares numbering and pitch across printing, picking and LED positions',t=>{
  const model=structuredClone(devices.ccr2004);
  const block=model.geometry.ports.find(b=>b.kind==='copper-bank');
  Object.assign(block,{x:[-120,-40],first:21,columns:3,pitch:18,boot:24});
  devices.testCopper=checkDevice('testCopper',model);
  t.after(()=>{delete devices.testCopper;});
  const {marks}=faceplate('testCopper');
  const sockets=[];
  networkPorts(model.geometry,(bank,n,title,x,y)=>{
    if (bank==='RJ45') sockets.push({n,x,y});
  });
  assert.equal(sockets.length,12);
  assert.deepEqual(sockets.filter(p=>p.y<0).map(p=>p.x),[-120,-102,-84,-40,-22,-4]);
  const lenses=indicatorLayout(model.geometry);
  for (const [i,{n,x,y}] of sockets.entries()) {
    assert.equal(n,21+i);
    const name=n===24?'24/BOOT':String(n);
    assert.ok(marks.some(m=>m.name===name && m.x===x && m.y*y<0));
    const led=lenses.find(l=>l.bank==='RJ45' && l.port===n && l.kind==='link');
    assert.equal(led.x,x+block.linkLight.dx);
    assert.equal(Math.sign(led.y),Math.sign(y));
  }
  assert.equal(networkLayout(model.geometry),networkLayout(model.geometry));
});

test('fibre CCR2004 has twelve labelled SFP+ ports, a 25G pair and separate reset and boot legends',()=>{
  const {model,marks}=faceplate('ccr2004Fibre');
  const labels=marks.map(mark=>mark.name);
  for (const pattern of [/^SFP\+ /,/^ACT$/,/^10G$/]) {
    assert.equal(labels.filter(text=>pattern.test(text)).length,12);
  }
  for (const label of ['1▼','2▲','25G SFP28','◀ CONSOLE','MGMT/BOOT','RESET']) assert.ok(labels.includes(label));
  const sockets=model.children.filter(mesh=>mesh.name==='IEC C14');
  assert.deepEqual(sockets.map(mesh=>mesh.position.x),[190,110]);
});

test('CCR2216 prints port pairs below the cages, vertical jack legends and a reset leader',()=>{
  const {marks,rules}=faceplate('router');
  assert.ok(!marks.some(m=>/^(▲|▼|25G|ACT)$/.test(m.name)), 'no standalone arrow key beside the cages');
  const labels=marks.filter(m=>/^(▲\d+|\d+▼)$/.test(m.name));
  assert.equal(labels.length,12);
  const bank=deviceFor({type:'router'}).geometry.ports.find(p=>p.kind==='stack');
  for (const [i,x] of bank.x.entries()) {
    const [lower,upper]=labels.slice(i*2,i*2+2);
    assert.equal(lower.name,(i*2+1)+'▼');
    assert.equal(upper.name,'▲'+(i*2+2));
    assert.ok(lower.x<x && upper.x>x && (lower.x+upper.x)/2===x);
    // Canvas Y increases downwards.
    assert.ok(lower.y>bank.y+6 && lower.y===upper.y);
  }
  for (const name of ['100G QSFP28','25G SFP28']) assert.ok(marks.some(m=>m.name===name && m.y>labels[0].y));

  const legend=name=>marks.find(mark=>mark.name===name);
  assert.deepEqual(marks.filter(m=>m.angle===-Math.PI/2).map(m=>m.name),['CONSOLE','ETH / BOOT']);
  assert.equal(legend('MGMT').x,-9);
  assert.ok(legend('MGMT').y>14);
  assert.ok(legend('RESET').y>legend('PWR 1').y);
  assert.equal(legend('RESET').angle,0);
  assert.ok(rules.some(([x,y,w,h])=>x===5 && w>h && Math.abs(y-legend('RESET').y)<.5));
});

test('a catalogue entry defines a new cable manager for layout and rendering',t=>{
  const {sizes}=frameSpec.managers;
  sizes.push({width:260,name:'Wide',covered:false});
  t.after(()=>sizes.pop());
  const room={...newRoom('Room'),places:[{id:'a',turn:0,x:0,z:0}]};
  const racks=new Map([['a',newRack('Frame')]]);
  const next=fitManagers(room,racks,0,{start:260,between:0,end:0,depth:300});
  const [rack,manager]=next.places;
  assert.equal(rack.x,260);
  assert.equal(managerSize(manager.width),'Wide');
  const bounds=new Box3().setFromObject(cableManager(manager));
  assert.equal(bounds.getSize(new Vector3()).x,260);
});

test('open small manager removes the lid without projecting into the aisle',()=>{
  const spec={height:1950,depth:300,width:120};
  const closed=cableManager(spec),open=cableManager({...spec,doorOpen:true});
  const medium=cableManager({...spec,width:200});
  const bounds=object=>new Box3().setFromObject(object);
  assert.equal(closed.getObjectByName('Manager cover'),undefined);
  closed.updateMatrixWorld(true);
  assert.ok(hit(closed,0,975)>140);
  assert.equal(bounds(closed).max.z,bounds(medium).max.z);
  assert.equal(bounds(open).max.z,bounds(closed).max.z);
  assert.ok(hit(open,0,975)<0);
  assert.equal(open.getObjectByName('Manager door'),undefined);
  for (const channel of [closed,open,medium]) channel.children.forEach(mesh=>mesh.dispose());
});

test('independent foot lengths keep the posts and header on the mounting origin',()=>{
  const model=testFrame({...newRack(),style:'two-post',units:3,depth:750,rearFoot:450});
  model.updateMatrixWorld(true);
  const hits=z=>new Raycaster(new Vector3(0,10,z),new Vector3(0,-1,0)).intersectObject(model).length>0;
  assert.deepEqual([-451,-449,299,301].map(hits),[false,true,true,false]);
  disposeFrame(model);
});

test('PDU sockets are visible on the correct face, including the end of the captive cord',t=>{
  globalThis.document={createElement:()=>({getContext:()=>({scale(){},translate(){},fillText(){}})})};
  t.after(()=>{delete globalThis.document;});
  for (const type of ['pduC13','pduC19']) {
    const d=deviceFor({type}),model=equipment(type);
    model.updateMatrixWorld(true);
    // Ignore the transparent print layer when measuring plastic faces.
    const body=model.clone();
    body.children=body.children.filter(m=>!m.material.map);
    for (const x of d.geometry.outlets.x) assert.ok(hit(body,x,0)>4);
    if (d.geometry.lead) {
      const depth=d.depth+d.geometry.lead.projection;
      assert.ok(Math.abs(hit(body,d.sockets[0],-3.5,-1)+depth)<.1);
      assert.equal(equipment(type,{},true).getObjectByName('Captive lead'),undefined);
      assert.equal(equipment(type),model);
      const tail=body.getObjectByName('Captive lead').geometry.parameters.path;
      assert.equal(tail.getPoint(0).y,0);
      assert.ok(Math.abs(tail.getPoint(1).y)<1e-6);
      assert.ok(tail.getPoint(.5).y<-10);
    } else {
      // The centre is recessed behind the C20 contact and shroud.
      assert.ok(hit(body,d.sockets[0],-3.5)>4);
      assert.ok(hit(body,d.sockets[0],0)<4);
    }
  }
});

test('equal-height frames share their rail strip until the last frame is released',()=>{
  const first=testFrame({...newRack(),units:17});
  const second=testFrame({...newRack(),units:17,style:'two-post'});
  const strip=group=>group.children.find(mesh=>mesh.material.map);
  const {geometry,material}=strip(first);
  assert.equal(strip(second).geometry,geometry);
  assert.equal(strip(second).material,material);
  let releases=0;
  for (const resource of [geometry,material,material.map])
    resource.addEventListener('dispose',()=>releases++);
  disposeFrame(first);
  assert.equal(releases,0);
  disposeFrame(second);
  assert.equal(releases,3);
});

test('R760 occupies two units and measures rear ports from the panel inside the PSU handles',()=>{
  const item={type:'r760',u:44,railExtension:75};
  const rack={...newRack(),units:45,depth:350,inset:0,openRear:true,items:[item]};
  assert.deepEqual(readLayout({version:1,rack}).items,[item]);
  assert.throws(()=>insert(rack,'blank',45),/occupied/);
  assert.throws(()=>insert({...rack,items:[]},'r760',45),/position/);
  assert.throws(()=>readLayout({version:1,rack:{...rack,items:[{...item,railExtension:-10}]}}),/extension/);
  const ports=connectionPorts(rack);
  assert.deepEqual(ports.map(p=>p.label),['iDRAC','Fibre 1','Fibre 2','PSU 1 · C14','PSU 2 · C14']);
  assert.deepEqual(ports.slice(0,3).map(p=>[p.type,p.end.bank,p.end.port,p.point[0]]),[
    ['ethernet','MGMT',1,113],['fibre','SFP',1,-89],['fibre','SFP',2,-107]
  ]);
  assert.ok(ports.slice(1,3).every(p=>p.width===14 && p.defaultEnd==='LC/UPC'));
  for (const p of ports) {
    assert.equal(p.sign,-1);
    const panel=mountingPlane(rack)+75-700.7;
    assert.ok(Math.abs(p.point[2]-panel+(p.type==='power'?5:0))<.001);
  }
});
