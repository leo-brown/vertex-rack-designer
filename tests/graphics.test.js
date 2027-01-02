import test from 'node:test';
import assert from 'node:assert/strict';
import {sceneDetail,intersecting,FixedInstances} from '../public/js/render/detail.js';
import {Scene,BoxGeometry,Raycaster,Mesh,MeshBasicMaterial,CanvasTexture,Matrix4,Group,PerspectiveCamera,OrthographicCamera,Vector3,Ray} from '../public/vendor/three.module.js';
import {newRack,mountingPlane,centreY} from '../public/js/core/rack.js';
import {equipment,cableManager,routerNameplate,disposeEquipmentPart} from '../public/js/render/models.js';
import {roomEquipment,bindRoomPicking,placementTarget,showSelection} from '../public/js/render/room-view.js';
import {callouts} from '../public/js/render/callouts.js';
import {lightScene,nightTint} from '../public/js/render/lighting.js';
import {roomSurfaces} from '../public/js/render/room-surfaces.js';
import {scheduleRender} from '../public/js/render/graphics.js';

test('multiple changes draw the latest state once per animation frame',t=>{
  const frames=[],seen=[];
  const previous=globalThis.requestAnimationFrame;
  // Capture frame requests so the test controls when drawing runs.
  globalThis.requestAnimationFrame=fn=>frames.push(fn);
  t.after(()=>{
    if (previous) globalThis.requestAnimationFrame=previous;
    else delete globalThis.requestAnimationFrame;
  });
  let current=0;
  const render=scheduleRender(()=>seen.push(current));
  render();
  current++;
  render();
  render();
  assert.equal(frames.length,1);
  frames.shift()();
  current++;
  render();
  frames.shift()();
  assert.deepEqual(seen,[1,2]);
});

test('room batches keep every device transform without modifying the shared model',()=>{
  const items=[1,8,12].map(u=>({type:'blank',u}));
  const rack={...newRack(),items};
  const source=equipment('blank');
  const original=source.children.filter(m=>m.isInstancedMesh);
  const buffers=original.map(m=>m.instanceMatrix.array.slice());
  const batched=roomEquipment(rack);
  const meshes=batched.children.filter(m=>m.isInstancedMesh);
  assert.ok(meshes.length>0 && meshes.length<=original.length);
  for (const mesh of meshes) {
    const ref=original.find(m=>m.geometry===mesh.geometry && m.material===mesh.material);
    assert.equal(mesh.count,ref.count*items.length);
    for (const [index,item] of items.entries()) {
      const offset=new Matrix4().makeTranslation(0,centreY(item),mountingPlane(rack));
      for (let i=0;i<ref.count;i++) {
        const actual=new Matrix4(), expected=new Matrix4();
        ref.getMatrixAt(i,expected);
        mesh.getMatrixAt(index*ref.count+i,actual);
        assert.deepEqual(actual.elements,expected.premultiply(offset).elements.map(Math.fround));
      }
    }
    mesh.dispose();
  }
  original.forEach((m,i)=>assert.deepEqual(m.instanceMatrix.array,buffers[i]));
});

test('a double-click must hit the same physical tray twice',()=>{
  const canvas=new EventTarget(),opened=[];
  bindRoomPicking(canvas,e=>e.hit,()=>{},(id,tray)=>opened.push({id,tray}),()=>-1);
  const item={};
  function double(slots) {
    for (const slot of slots) {
      const event={button:0,pointerId:1,isPrimary:true,clientX:0,clientY:0,
        hit:{index:0,id:'bay',tray:{id:'bay',item,slot}}};
      canvas.dispatchEvent(Object.assign(new Event('pointerdown'),event));
      canvas.dispatchEvent(Object.assign(new Event('pointerup'),event));
    }
    canvas.dispatchEvent(new Event('dblclick'));
  }
  double([6,7]);
  assert.deepEqual(opened,[]);
  double([6,6]);
  assert.deepEqual(opened,[{id:'bay',tray:{id:'bay',item,slot:6}}]);
});

test('3D double-click opens only two matching rack picks and ignores orbit drags',()=>{
  const canvas=new EventTarget(),selected=[],opened=[];
  bindRoomPicking(canvas,e=>e.hit,i=>selected.push(i),id=>opened.push(id),()=>selected.at(-1)??-1);
  // Simulate a pointer gesture with optional travel before release.
  function click(hit,dx=0) {
    const pointer={pointerId:1,button:0,isPrimary:true,clientX:0,clientY:0};
    canvas.dispatchEvent(Object.assign(new Event('pointerdown'),pointer));
    canvas.dispatchEvent(Object.assign(new Event('pointerup'),pointer,{hit,clientX:dx}));
  }
  // Deliver the browser double-click after both pointer gestures.
  const double=()=>canvas.dispatchEvent(new Event('dblclick'));
  const rack={index:0,id:'demo'},other={index:1,id:'second'},space={index:2};
  click(rack);
  assert.deepEqual(selected,[0]);
  assert.deepEqual(opened,[]);
  click(rack);
  assert.deepEqual(selected,[0,-1]);
  double();
  assert.deepEqual(opened,['demo']);
  click(rack); click(other); double();
  click(space); click(space); double();
  click(rack); click(undefined); double();
  click(rack); click(rack,30); double();
  assert.deepEqual(opened,['demo']);
  assert.deepEqual(selected,[0,-1,0,1,2,-1,0,-1]);
});

test('overview rendering preserves full detail for inspection, picking and wireframe',()=>{
  const root=new Group(),model=equipment('blank').clone();
  root.add(model);
  root.position.set(300,0,2000);
  root.rotation.y=Math.PI/2;
  const draw=sceneDetail(root);
  const camera=new PerspectiveCamera(45,1,1,20000);
  const parts=model.children.filter(mesh=>mesh.isInstancedMesh);
  const full=parts.map(mesh=>mesh.geometry);
  const triangles=geometry=>(geometry.index??geometry.attributes.position).count/3;
  const count=()=>parts.reduce((sum,mesh)=>sum+triangles(mesh.geometry)*mesh.count,0);
  const exact=count();
  let rendered;
  const renderer={domElement:{height:1000},render(){rendered=count();}};
  camera.position.set(300,0,10000);
  draw(renderer,root,camera);
  assert.ok(rendered<exact);
  parts.forEach((mesh,i)=>assert.equal(mesh.geometry,full[i]));
  camera.position.z=2500;
  draw(renderer,root,camera);
  assert.equal(rendered,exact);
  const preview=new OrthographicCamera(-2000,2000,2000,-2000,1,10000);
  draw(renderer,root,preview);
  assert.ok(rendered<exact);
  for (const mesh of parts) mesh.material={wireframe:true};
  draw(renderer,root,preview);
  assert.equal(rendered,exact);
  for (const mesh of parts) mesh.material={wireframe:false};
  renderer.render=()=>{throw Error('context lost');};
  assert.throws(()=>draw(renderer,root,preview),/context lost/);
  parts.forEach((mesh,i)=>assert.equal(mesh.geometry,full[i]));
});

test('ray filtering includes hidden equipment and uses new bounds after a move',()=>{
  const first=equipment('blank').clone(),second=first.clone();
  first.visible=false;
  second.position.x=800;
  const ray=new Ray(new Vector3(0,0,500),new Vector3(0,0,-1));
  assert.deepEqual(intersecting([first,second],ray),[first]);
  ray.origin.x=800;
  assert.deepEqual(intersecting([first,second],ray),[second]);
  const moved=second.clone();
  moved.position.x=0;
  assert.equal(intersecting([moved],ray).length,0);
});

test('room and rack lighting is reversible without adding lamps or affecting other views',()=>{
  const scenes=[new Scene(),new Scene()];
  const modes=scenes.map((scene,i)=>lightScene(scene,i?'rack':'room'));
  const snapshot=scene=>scene.children.map(lamp=>[lamp.uuid,lamp.intensity,lamp.color.getHex(),lamp.groundColor?.getHex()]);
  const day=scenes.map(snapshot);
  for (const [i,setDark] of modes.entries()) {
    setDark(true);
    assert.equal(scenes[i].userData.dark,true);
    for (const [n,[id,intensity,colour]] of snapshot(scenes[i]).entries()) {
      assert.equal(id,day[i][n][0]);
      assert.ok(intensity>0 && intensity<day[i][n][1]);
      assert.notEqual(colour,day[i][n][2]);
      assert.equal(colour,nightTint);
    }
    assert.deepEqual(snapshot(scenes[1-i]),day[1-i]);
    setDark(false);
    assert.deepEqual(snapshot(scenes[i]),day[i]);
  }
});

test('room lighting and ceiling edits reuse surfaces and only a footprint change replaces the grid',()=>{
  const {group,grid,layout,lighting}=roomSurfaces();
  const room={width:6000,height:3000,depth:4000};
  layout(room);
  lighting(false);
  const [floor,...walls]=group.children.filter(m=>m.isMesh);
  const day=walls[0].material;
  const initial=grid.geometry;
  let released=0;
  initial.addEventListener('dispose',()=>released++);
  lighting(true);
  layout({...room,height:3300});
  assert.equal(grid.geometry,initial);
  assert.equal(floor.material.uniforms.dark.value,true);
  assert.ok(walls.every(w=>w.material!==day && w.scale.y===3300));
  for (const surface of [floor,...walls])
    assert.equal(surface.material.uniforms.nightTint.value.getHex(),nightTint);
  assert.equal(released,0);
  lighting(false);
  layout({...room,width:5500});
  assert.equal(floor.material.uniforms.dark.value,false);
  assert.deepEqual(floor.scale.toArray(),[5500,4,4000]);
  assert.ok(walls.every(w=>w.material===day));
  assert.equal(released,1);
  assert.notEqual(grid.geometry,initial);
});

test('night ink is confined to printed panels and is restored even after a failed draw',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera();
  const ink=new MeshBasicMaterial({map:new CanvasTexture({})});
  const lamp=new MeshBasicMaterial({color:0x009dff});
  scene.add(new Mesh(undefined,ink),new Mesh(undefined,ink),new Mesh(undefined,lamp));
  const original=ink.color;
  const draw=sceneDetail(scene);
  scene.userData.dark=true;
  const renderer={domElement:{height:500},render(){
    assert.ok(ink.color.r<original.r);
    assert.equal(lamp.color.getHex(),0x009dff);
    throw Error('interrupted');
  }};
  assert.throws(()=>draw(renderer,scene,camera),/interrupted/);
  assert.equal(ink.color,original);
});

test('overlapping bay names get distinct hit boxes that clear when labels are hidden',t=>{
  const camera=new PerspectiveCamera(45,1,1,1000);
  camera.position.z=100;
  camera.updateMatrixWorld();
  const drawn=new Map();
  const ctx={
    setTransform(){},clearRect(){},beginPath(){},roundRect(){},fill(){},stroke(){},moveTo(){},lineTo(){},
    measureText(text){return {width:text.length*7};},
    fillText(text,x,y){drawn.set(text,[x,y]);}
  };
  const layer={setAttribute(){},getContext:()=>ctx};
  const canvas={clientWidth:360,clientHeight:400,after(){},parentElement:{querySelector:()=>null}};
  for (const [key,value] of Object.entries({document:{createElement:()=>layer},devicePixelRatio:2})) {
    const prior=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if (prior) Object.defineProperty(globalThis,key,prior); else delete globalThis[key];});
  }
  const {draw,pick}=callouts(canvas,camera);
  const tags=['Incoming','Outgoing'].map((text,id)=>({id,index:0,text,position:new Vector3()}));
  draw([],true,0,tags,true);
  assert.equal(drawn.size,2);
  for (const tag of tags) assert.equal(pick(...drawn.get(tag.text)),tag);
  assert.equal(pick(125,200),undefined);
  draw([],false,0,tags);
  assert.equal(pick(...drawn.get('Outgoing')),undefined);
});

test('clicking a preselected rack clears it while cable picks preserve selection',()=>{
  const canvas=new EventTarget();
  let selected=3;
  bindRoomPicking(canvas,e=>e.hit,index=>{selected=index;},()=>{},()=>selected);
  function click(index,traced=false) {
    const event={pointerId:1,button:0,isPrimary:true,clientX:0,clientY:0,hit:{index,traced}};
    for (const type of ['pointerdown','pointerup']) canvas.dispatchEvent(Object.assign(new Event(type),event));
  }
  click(3,true);
  assert.equal(selected,3);
  click(3);
  assert.equal(selected,-1);
  click(0);
  assert.equal(selected,0);
  click(2);
  assert.equal(selected,2);
  click(2);
  assert.equal(selected,-1);
});

test('manager inspection exposes cable picks and restores only fitted lids',()=>{
  const placements=[{width:120},{width:200},{width:120,doorOpen:true}];
  const channels=placements.map(p=>cableManager({height:1950,depth:300,...p}));
  const groups=channels.map(({lid})=>({lid,highlight:{}}));
  const [small,medium,removed]=groups.map(g=>g.lid);
  assert.ok(small.length>1); // Including the handle and trim.
  assert.equal(medium.length,1);
  assert.equal(removed.length,0);
  const floor={},blockers=[];
  function inspect(index,managers=true) {
    showSelection(groups,index,{floor:true,managers},blockers,floor);
    assert.deepEqual(groups.map(g=>g.highlight.visible),groups.map((_,i)=>i===index && managers));
  }
  inspect(0);
  assert.ok(small.every(m=>!m.visible));
  assert.deepEqual(blockers,[floor,...medium]);
  inspect(1);
  assert.ok(small.every(m=>m.visible));
  assert.ok(medium.every(m=>!m.visible));
  assert.deepEqual(blockers,[floor,...small]);
  inspect(-1,false);
  assert.deepEqual(blockers,[floor]);
  inspect(-1);
  assert.deepEqual(blockers,[floor,...small,...medium]);
  assert.ok([...small,...medium].every(m=>m.visible));
  for (const channel of channels) channel.children.forEach(mesh=>mesh.dispose());
});

test('router tape belongs to the named chassis and respects each clear faceplate span',t=>{
  const previous=globalThis.document;
  t.after(()=>{ if (previous) globalThis.document=previous; else delete globalThis.document; });
  globalThis.document={createElement:()=>{
    const lines=[];
    const fills=[];
    return {lines,fills,getContext:()=>({measureText:text=>({width:text.length*40}),
      fillRect(...args){fills.push([this.fillStyle,...args]);},
      fillText:text=>lines.push(text)})};
  }};
  const group=new Group();
  routerNameplate(group,{type:'router'});
  routerNameplate(group,{type:'olt',label:'  '});
  routerNameplate(group,{type:'olt4'});
  assert.equal(group.children.length,0);
  for (const [type,label,left,right] of [
    ['router','border-X',27,159],['router','bng-X1',27,159],['ccr2004','mgmt-Y',45,178],
    ['ccr2004Fibre','core1-kemptown',98,170],['rb3011','routerboard',66,147],
    ['switch','switch-Y1-2',73,152],['crs518','switch-X2',89,176],
    ['udmPro','Brighton Fibre Office',-181,-77]
  ]) {
    routerNameplate(group,{type,label});
    const plate=group.children.at(-1);
    const image=plate.material.map.image;
    assert.deepEqual(image.fills,[['#ffda48',0,0,image.width,image.height]]);
    assert.equal(plate.material.transparent,false);
    assert.equal(plate.position.x,(left+right)/2);
    assert.equal(plate.geometry.parameters.width,(right-left)*.4);
    assert.equal(plate.material.map.image.lines.join('').replaceAll(' ',''),label.replaceAll(' ',''));
  }
  assert.equal(group.children.length,8);
  for (const [type,x] of [['olt',-169],['olt4',-105]]) {
    routerNameplate(group,{type,label:'OLT Y3-16'});
    const plate=group.children.at(-1);
    assert.equal(plate.position.x,x);
    assert.ok(plate.position.z>.25);
    assert.equal(plate.geometry.parameters.width,46);
    assert.deepEqual(plate.material.map.image.lines,['OLT Y3-16']);
  }
  assert.deepEqual(group.children[0].material.map.image.lines,['border-X']);
  let released=0;
  const first=group.children[0];
  for (const part of [first.geometry,first.material,first.material.map])
    part.addEventListener('dispose',()=>released++);
  group.traverse(disposeEquipmentPart);
  assert.equal(released,3);
});

test('yellow OLT tape replaces only the named chassis wordmark',t=>{
  const previous=globalThis.document;
  t.after(()=>{if (previous) globalThis.document=previous;else delete globalThis.document;});
  globalThis.document={createElement:()=>{
    const lines=[];
    return {lines,getContext:()=>({scale(){},translate(){},fillRect(){},fillText:text=>lines.push(text)})};
  }};
  const branded=model=>model.children.some(m=>m.material.map?.image.lines?.includes('UFiber'));
  for (const type of ['olt','olt4']) {
    const original=equipment(type);
    const named=equipment(type,{label:'OLT Y3-1'});
    assert.ok(branded(original));
    assert.ok(!branded(named));
    assert.equal(equipment(type,{label:'OLT Y3-2'}),named);
    assert.equal(equipment(type,{label:'   '}),original);
  }
});

test('room picking works without drawing a box over the rack faces',()=>{
  const unit=new BoxGeometry();
  const target=placementTarget(unit,{x:500,z:300,width:600,height:2100,depth:350},3);
  assert.equal(target.parent,null);
  const ray=new Raycaster(new Vector3(800,1050,1200),new Vector3(0,0,-1));
  const [hit]=ray.intersectObject(target);
  assert.equal(hit.object.userData.index,3);
  assert.equal(hit.point.z,650);
  ray.ray.origin.x=1101;
  assert.equal(ray.intersectObject(target).length,0);
  unit.dispose();
});

test('tile shading survives grid and lighting changes and resets on switching rooms',()=>{
  const {group,layout,floor,grid,lighting,setFinish,skirting}=roomSurfaces();
  const room={width:4000,height:2700,depth:3000};
  const holes=[{x:1500,z:1500,radius:75}];
  const finishes={tileSize:500,tiles:'#252629',walls:'#38393b'};
  layout({...room,finishes},holes);
  const wall=group.children.find(m=>m.isMesh && m!==floor);
  const geometry=floor.geometry;
  const {tileColour,tileSize}=floor.material.uniforms;
  assert.equal(wall.material.color.getHex(),0x38393b);
  assert.equal(tileColour.value.getHex(),0x252629);
  grid.visible=false;
  lighting(true);
  assert.equal(tileSize.value,500);
  floor.updateMatrixWorld();
  const hits=x=>new Raycaster(new Vector3(x,100,1500),new Vector3(0,-1,0)).intersectObject(floor).length;
  assert.equal(hits(1500),0);
  assert.ok(hits(1600)>0);
  setFinish({...finishes,tiles:'#7a8188',walls:'#8d9196'});
  assert.equal(floor.geometry,geometry);
  assert.equal(tileColour.value.getHex(),0x7a8188);
  assert.equal(wall.material.uniforms.wallColour.value.getHex(),0x8d9196);
  assert.equal(skirting.color.getHex(),0x8d9196);
  assert.equal(tileSize.value,500);
  lighting(false);
  assert.equal(wall.material.color.getHex(),0x8d9196);
  layout(room,holes);
  assert.equal(tileColour.value.getHex(),0xcedce6);
  lighting(false);
  assert.equal(floor.geometry,geometry);
  assert.equal(tileSize.value,0);
  assert.equal(wall.material.color.getHex(),0xe2e8f0);
});

test('fixed batches keep exact part IDs, range limits and hits as the parent moves',()=>{
  const parent=new Group();
  const batch=new FixedInstances(new BoxGeometry(),new MeshBasicMaterial(),64);
  parent.add(batch);
  for (let i=0;i<batch.count;i++)
    batch.setMatrixAt(i,new Matrix4().makeScale(2,3,4).setPosition(i*8,0,0));
  for (const turn of [0,1,2,3]) {
    parent.rotation.y=turn*Math.PI/2;
    parent.position.set(100*turn,70,300);
    parent.updateMatrixWorld();
    for (const i of [0,31,63]) {
      const origin=new Vector3(i*8,0,20).applyMatrix4(batch.matrixWorld);
      const direction=new Vector3(0,0,-1).transformDirection(batch.matrixWorld);
      const ray=new Raycaster(origin,direction);
      const [hit]=ray.intersectObject(batch);
      assert.equal(hit.object,batch);
      assert.equal(hit.instanceId,i);
      assert.ok(Math.abs(hit.distance-18)<1e-6);
      ray.far=17;
      assert.equal(ray.intersectObject(batch).length,0);
    }
  }
  batch.dispose();
  batch.geometry.dispose();
  batch.material.dispose();
});
