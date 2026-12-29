import * as THREE from './vendor/three.module.js';
import {OrbitControls} from './vendor/OrbitControls.js';
import {frame, equipment} from './models.js';
import {devices, pitch, position} from './rack.js';

function light(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff,0xd4e0f2,2.15));
  for (const [x,y,z,intensity] of [[-4,7,5,2.1],[3,4,-5,2.4],[5,2,3,0.8]]) {
    const lamp = new THREE.DirectionalLight(0xffffff,intensity);
    lamp.position.set(x,y,z);
    scene.add(lamp);
  }
}

export function previews() {
  const renderer = new THREE.WebGLRenderer({alpha:true, antialias:true});
  renderer.setSize(310,130);
  const scene = new THREE.Scene();
  light(scene);
  const camera = new THREE.OrthographicCamera(-300,300,126,-126,1,3000);
  camera.position.set(470,340,1500);
  for (const [type, device] of Object.entries(devices)) {
    const model = equipment(type);
    camera.lookAt(0,0,-device.depth/2);
    scene.add(model);
    renderer.render(scene,camera);
    document.querySelector('[data-device="'+type+'"] img').src = renderer.domElement.toDataURL();
    scene.remove(model);
  }
  renderer.dispose();
  renderer.forceContextLoss();
}

export function createView(canvas, select) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias:true, alpha:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
  const scene = new THREE.Scene();
  light(scene);
  const camera = new THREE.PerspectiveCamera(34,1,1,40000);
  const orbit = new OrbitControls(camera,canvas);
  orbit.minDistance = 90;
  orbit.maxDistance = 18000;
  orbit.maxPolarAngle = Math.PI*0.55;
  orbit.screenSpacePanning = true;
  const grid = new THREE.GridHelper(10000,100,0xb4c6d9,0xcbd9e8);
  grid.position.y = -37;
  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  scene.add(grid);
  const active = new THREE.Mesh(new THREE.BoxGeometry(1,1,1),
    new THREE.MeshBasicMaterial({color:0x2579f4,transparent:true,opacity:.18,depthWrite:false}));
  scene.add(active);
  const marker = new THREE.Mesh(new THREE.RingGeometry(21,22,64),
    new THREE.MeshBasicMaterial({color:0x1475ff,side:THREE.DoubleSide}));
  scene.add(marker);
  let rack, structure, objects = [], cameraMode = 'iso', selected, selectedSocket;
  const render = ()=>renderer.render(scene,camera);
  orbit.addEventListener('change',render);
  orbit.addEventListener('start',()=>{
    cameraMode='free';
    for (const el of document.querySelectorAll('[data-view]')) el.setAttribute('aria-pressed','false');
  });
  function orient(mode, item, socket) {
    cameraMode = mode;
    const inspecting = mode==='detail' || mode==='face';
    structure.visible = grid.visible = !inspecting;
    active.visible = !inspecting && !!item;
    for (const object of objects) object.visible = !inspecting || object.userData.u === item?.u;
    const h = rack.units*pitch;
    const direction = new THREE.Vector3(...({
      iso:[0.85,0.48,1.65],front:[0,0,1],rear:[0,0,-1],detail:[0,0,-1],face:[0,0,1]
    }[mode])).normalize();
    let width = mode==='iso' ? rack.width+0.6*rack.depth : rack.width;
    let height = h+80+(mode==='iso'?rack.depth*.32:0);
    orbit.target.set(0,h/2,0);
    if (inspecting && item) {
      const model = devices[item.type];
      orbit.target.set(0,position(item.u),rack.depth/2-rack.inset-(mode==='face'?0:model.depth));
      width = 540;
      height = 130;
      if (socket != null) {
        orbit.target.x = model.sockets[socket];
        width = 120;
        height = 80;
      }
    }
    const distance = Math.max(height,width/camera.aspect)*(canvas.clientHeight<600 ? .70 : .58)/Math.tan(camera.fov*Math.PI/360);
    camera.position.copy(orbit.target).addScaledVector(direction,distance);
    orbit.update();
    render();
  }
  function resize() {
    const {clientWidth:w, clientHeight:h} = canvas;
    if (!w || !h) return;
    renderer.setSize(w,h,false);
    camera.aspect = w/h;
    camera.updateProjectionMatrix();
    if (rack && cameraMode !== 'free') orient(cameraMode,selected,selectedSocket);
    else render();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  function update(next, u, socket) {
    const changed = !rack || ['units','width','depth','inset'].some(k=>rack[k]!==next[k]);
    rack = next;
    if (changed) {
      if (structure) {
        scene.remove(structure);
        structure.children.forEach(mesh=>mesh.dispose());
      }
      structure = frame(rack);
      scene.add(structure);
    }
    for (const object of objects) {
      scene.remove(object);
      object.children.forEach(mesh=>{if (mesh.isInstancedMesh) mesh.dispose();});
    }
    const front = rack.depth/2-rack.inset;
    objects = rack.items.map(item=>{
      const mesh = equipment(item.type).clone();
      mesh.position.set(0,position(item.u),front);
      mesh.userData.u = item.u;
      scene.add(mesh);
      return mesh;
    });
    const item = rack.items.find(i=>i.u===u);
    selected = item;
    selectedSocket = socket;
    active.visible = !!item;
    marker.visible = !!item && socket != null;
    if (item) {
      const device = devices[item.type];
      active.scale.set(485,pitch,device.depth+8);
      active.position.set(0,position(u),front-device.depth/2);
      if (marker.visible) marker.position.set(device.sockets[socket],position(u),front-device.depth-13);
    }
    if (changed || (!item && !structure.visible)) {
      orient('iso',item);
      document.querySelector('[data-view="iso"]').setAttribute('aria-pressed','true');
    }
    else if (!structure.visible) orient(cameraMode==='face'?'face':'detail',item,socket);
    else render();
  }

  let start;
  canvas.addEventListener('pointerdown',event=>{start = [event.clientX,event.clientY];});
  canvas.addEventListener('pointerup',event=>{
    if (!start || event.button!==0 || Math.hypot(event.clientX-start[0],event.clientY-start[1])>5) return;
    const rect = canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(
      2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height), camera);
    const hit = ray.intersectObjects(objects.filter(obj=>obj.visible),true)[0];
    if (hit) select(hit.object.parent.userData.u);
  });
  return {update,orient};
}
