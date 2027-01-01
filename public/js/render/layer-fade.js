import {FramebufferTexture,Mesh,PlaneGeometry,ShaderMaterial,OrthographicCamera,
  CustomBlending,ConstantAlphaFactor,OneMinusConstantAlphaFactor} from '../../vendor/three.module.js';
import {layerFadeSeconds} from '../core/demo.js';

// Crossfade two depth-tested views at the SAME camera pose. Fading individual
// materials exposes the insides of racks and affects shared device materials.
// The canvas already contains premultiplied display colours, including shadows.
function compositor(renderer) {
  const camera=new OrthographicCamera();
  const image={value:null};
  const material=new ShaderMaterial({
    uniforms:{image},depthTest:false,depthWrite:false,transparent:true,
    blending:CustomBlending,blendSrc:ConstantAlphaFactor,blendDst:OneMinusConstantAlphaFactor,
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'uniform sampler2D image; void main(){gl_FragColor=texelFetch(image,ivec2(gl_FragCoord.xy),0);}'
  });
  const quad=new Mesh(new PlaneGeometry(2,2),material);
  quad.frustumCulled=false;
  return {
    capture() {
      const {width,height}=renderer.domElement;
      if (image.value?.image.width!==width || image.value.image.height!==height) {
        image.value?.dispose();
        image.value=new FramebufferTexture(width,height);
      }
      renderer.copyFramebufferToTexture(image.value);
    },
    blend(weight) {
      material.blendAlpha=weight;
      const clear=renderer.autoClear;
      renderer.autoClear=false;
      try { renderer.render(quad,camera); }
      finally { renderer.autoClear=clear; }
    },
    release() {
      image.value?.dispose();
      image.value=null;
    }
  };
}

// Snapshot only visibility roots, including fixed leads and cable tags.
// Menu changes in the same animation frame (Show all) form a single fade.
// A film supplies absolute progress so pause, seek and export need no timer.
export function layerFade(renderer,render,objects) {
  let pass,pending,changed,start,progress;
  function reset() {
    pending=changed=progress=undefined;
    pass?.release();
  }
  return {
    reset,
    begin() {
      pending??=objects().filter(Boolean).map(node=>[node,node.visible]);
    },
    sample(value) {
      if (value!=null) progress=value;
      else if (pending || changed) reset();
    },
    draw(paint) {
      if (pending) {
        const delta=pending.filter(([node,visible])=>node.visible!==visible);
        pending=undefined;
        if (delta.length) {
          changed=delta;
          start=performance.now();
        }
      }
      if (!changed) return paint();
      const t=progress??(performance.now()-start)/(1000*layerFadeSeconds);
      if (t>=1) {
        reset();
        return paint();
      }
      if (progress==null) render();
      for (const entry of changed) {
        const [node,visible]=entry;
        entry[2]=node.visible;
        node.visible=visible;
      }
      try { paint(); }
      finally { for (const [node,,current] of changed) node.visible=current; }
      if (t<=0) return;
      pass??=compositor(renderer);
      pass.capture();
      paint();
      pass.blend(1-t*t*(3-2*t));
    }
  };
}
