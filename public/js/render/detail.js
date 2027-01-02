import {Box3,Color,InstancedMesh,Matrix4,Mesh,Ray} from '../../vendor/three.module.js';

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
  const batches=[],prints=new Map();
  const ink=new Color(0x778dab);
  root.updateMatrixWorld(true);
  root.traverse(mesh=>{
    // Faceplate lettering and paper inserts are unlit canvas textures.
    // Keep their original ink for shared models used by daytime previews.
    const mat=mesh.material;
    if (mat?.isMeshBasicMaterial && mat.map?.isCanvasTexture && !prints.has(mat)) {
      prints.set(mat,{day:mat.color,night:mat.color.clone().multiply(ink)});
    }
    const variant=alternatives.get(mesh.geometry);
    if (!variant) return;
    const bounds=mesh.isInstancedMesh?mesh:mesh.geometry;
    if (!bounds.boundingBox) bounds.computeBoundingBox();
    const box=bounds.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    batches.push({mesh,box,full:mesh.geometry,...variant});
  });

  // Compare the nearest corner's camera depth with the detail threshold
  // in physical pixels. A close device keeps the entire batch precise.
  return function draw(renderer,scene,camera) {
    camera.updateMatrixWorld();
    const m=camera.matrixWorldInverse.elements;
    const dark=scene.userData.dark;
    const scale=renderer.domElement.height*camera.projectionMatrix.elements[5]/2;
    try {
      for (const {mesh,box,overview,mmPerPixel} of batches) {
        const depth=camera.isOrthographicCamera?1:nearestDepth(box,m);
        if (depth>scale*mmPerPixel && !mesh.material.wireframe) mesh.geometry=overview;
      }
      if (dark) for (const [mat,colours] of prints) mat.color=colours.night;
      renderer.render(scene,camera);
    } finally {
      if (dark) for (const [mat,colours] of prints) mat.color=colours.day;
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

// Fixed instance batches can span the entire room. Reject distant parts
// in batch space before paying for individual world transforms and triangle
// tests. The parent can still move or rotate without rebuilding the index.
export class FixedInstances extends InstancedMesh {
  #bounds;
  #part;
  #matrix=new Matrix4();
  #ray=new Ray();

  raycast(caster,hits) {
    if (this.count<32) return super.raycast(caster,hits);
    if (!this.#bounds) {
      if (!this.geometry.boundingBox) this.geometry.computeBoundingBox();
      this.#part=new Mesh(this.geometry,this.material);
      this.#bounds=Array.from({length:this.count},(_,i)=>{
        this.getMatrixAt(i,this.#matrix);
        return this.geometry.boundingBox.clone().applyMatrix4(this.#matrix);
      });
    }
    const ray=this.#ray.copy(caster.ray).applyMatrix4(this.#matrix.copy(this.matrixWorld).invert());
    const part=this.#part;
    part.material=this.material;
    for (let i=0;i<this.count;i++) {
      if (!ray.intersectsBox(this.#bounds[i])) continue;
      this.getMatrixAt(i,this.#matrix);
      part.matrixWorld.multiplyMatrices(this.matrixWorld,this.#matrix);
      const start=hits.length;
      part.raycast(caster,hits);
      for (let j=start;j<hits.length;j++) {
        hits[j].object=this;
        hits[j].instanceId=i;
      }
    }
  }
}
