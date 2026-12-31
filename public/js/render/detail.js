import {Box3} from '../../vendor/three.module.js';

// Register alternatives by shared geometry so cloned models and merged
// instance batches automatically use the same pair of meshes.
const alternatives=new WeakMap();
export function withOverview(geometry,overview,mmPerPixel=1) {
  alternatives.set(geometry,{overview,mmPerPixel});
  return geometry;
}

// Camera space looks down -Z. Choose the box corner with the greatest
// camera-space Z without projecting all eight corners on every frame.
function nearestDepth({min,max},m) {
  return -m[14]-m[2]*(m[2]>0?max.x:min.x)
    -m[6]*(m[6]>0?max.y:min.y)-m[10]*(m[10]>0?max.z:min.z);
}

// Equipment stays fixed until the layout is rebuilt. Cache world bounds
// once, including the transforms of rotated racks and all their instances.
export function sceneDetail(root) {
  const batches=[];
  root.updateMatrixWorld(true);
  root.traverse(mesh=>{
    const variant=alternatives.get(mesh.geometry);
    if (!mesh.isInstancedMesh || !variant) return;
    if (!mesh.boundingBox) mesh.computeBoundingBox();
    const box=mesh.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    batches.push({mesh,box,full:mesh.geometry,...variant});
  });

  // Compare the nearest corner's camera depth with the detail threshold
  // in physical pixels. A close device keeps the entire batch precise.
  return function draw(renderer,scene,camera) {
    camera.updateMatrixWorld();
    const m=camera.matrixWorldInverse.elements;
    const scale=renderer.domElement.height*camera.projectionMatrix.elements[5]/2;
    try {
      for (const {mesh,box,overview,mmPerPixel} of batches) {
        const depth=camera.isOrthographicCamera?1:nearestDepth(box,m);
        if (depth>scale*mmPerPixel && !mesh.material.wireframe) mesh.geometry=overview;
      }
      renderer.render(scene,camera);
    } finally {
      // Picking, measurements and subsequent builds always see the original.
      for (const {mesh,full} of batches) mesh.geometry=full;
    }
  };
}

// Only fixed groups participate. An edit creates new groups, so the boxes
// expire with their owners. Include hidden parts that can later be revealed.
const bounds=new WeakMap();
export function intersecting(groups,ray) {
  if (!ray) return groups;
  return groups.filter(group=>{
    if (!bounds.has(group)) bounds.set(group,new Box3().setFromObject(group));
    return ray.intersectsBox(bounds.get(group));
  });
}
