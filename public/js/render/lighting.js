import {DirectionalLight,HemisphereLight} from '../../vendor/three.module.js';
import {watchToggle} from '../ui.js';

// Keep the light count and positions stable. Switching off the main lights
// changes only uniforms, so it needs no scene rebuild or shader recompilation.
const layouts={
  room:{ground:0xbfcde2,ambient:2.2,lamps:[[-4,6,3,2.1],[4,3,-2,1.6]]},
  rack:{ground:0xd4e0f2,ambient:2.15,lamps:[[-4,7,5,2.1],[3,4,-5,2.4],[5,2,3,.8]]}
};
// Vary brightness across the room without tinting either aisle differently.
// The wall glow and reflected light use this same cool white.
export const nightTint=0xc4c9ce;
const nightIntensity=[.52,.42,.16];

export function lightScene(scene,kind) {
  const {ground,ambient,lamps}=layouts[kind];
  const sky=new HemisphereLight(0xffffff,ground,ambient);
  scene.add(sky);
  const beams=lamps.map(([x,y,z,intensity])=>{
    const lamp=new DirectionalLight(0xffffff,intensity);
    lamp.position.set(x,y,z);
    scene.add(lamp);
    return lamp;
  });
  return dark=>{
    scene.userData.dark=dark;
    sky.color.setHex(dark?nightTint:0xffffff);
    if (dark) sky.groundColor.copy(sky.color).multiplyScalar(.42);
    else sky.groundColor.setHex(ground);
    sky.intensity=dark ? .28 : ambient;
    beams.forEach((lamp,i)=>{
      lamp.color.setHex(dark?nightTint:0xffffff);
      lamp.intensity=dark?nightIntensity[i]:lamps[i][3];
    });
  };
}

// The gallery uses the same rig without subscribing its short-lived previews.
export function viewLighting(scene,kind,render,update) {
  const change=lightScene(scene,kind);
  let preferred,override;
  function apply() {
    const dark=override??preferred;
    if (scene.userData.dark===dark) return;
    change(dark);
    update(dark);
    render();
  }
  watchToggle('lights',on=>{preferred=!on;apply();});
  // A demo has its own scene. Never change the room's saved preference.
  return dark=>{override=dark;apply();};
}
