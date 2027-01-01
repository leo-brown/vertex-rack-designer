import * as T from '../../vendor/three.module.js';
import {watchToggle} from '../ui.js';

// Screen-space contact shadows. Read the depth already drawn for the visible
// surfaces, so even a full ODF needs no second pass through the equipment.
const fragmentShader=`
  uniform sampler2D colour, depths;
  uniform vec2 pixel;
  uniform float nearPlane, farPlane, focalPixels, night;
  varying vec2 coord;

  float distanceAt(vec2 uv) {
    float d=texture2D(depths,uv).x;
    return nearPlane / (1.0-d*(1.0-nearPlane/farPlane));
  }

  // Compare in millimetres. A very distant foreground cable shouldn't
  // cast a dark outline onto a wall on the other side of the room.
  float slope(float dz,float span,float reach) {
    return dz*inversesqrt(span*span+dz*dz)*(1.0-smoothstep(reach*.35,reach,abs(dz)));
  }

  float contact(float z) {
    float mm=z/focalPixels;
    float radius=clamp(16.0/mm,3.0,20.0);
    float reach=clamp(radius*mm*3.0,5.0,85.0);
    float sum=0.0;
    vec2 dir=vec2(1.,0.);
    // Opposite samples cancel on a sloping plane. Use a fixed spiral to
    // avoid temporal noise while orbiting and during demo playback.
    for (int i=0;i<8;i++) {
      vec2 offset=round(dir*(1.0+(radius-1.0)*float(i)/7.0));
      float span=length(offset)*mm;
      vec2 stepUV=offset*pixel;
      float a=slope(z-distanceAt(coord+stepUV),span,reach);
      float b=slope(z-distanceAt(coord-stepUV),span,reach);
      sum+=max(0.0,a+b-.055);
      dir=mat2(.36236,.93204,-.93204,.36236)*dir;
    }
    return 1.0-min(.42,sum*.075);
  }

  void main() {
    vec4 base=texture2D(colour,coord);
    float z=distanceAt(coord);
    float shade=z<farPlane*.99 ? contact(z) : 1.0;
    // Dark rooms need less contact shading. Fade it out over self-lit LEDs.
    float bright=max(base.r,max(base.g,base.b));
    shade=mix(shade,1.,night*(.65+.35*smoothstep(.25,.85,bright)));
    // Convert resolved edges back to premultiplied canvas colour.
    gl_FragColor=vec4(base.rgb*shade/max(base.a,.0001),base.a);
    #include <colorspace_fragment>
    gl_FragColor.rgb*=base.a;
  }
`;

function createPass(renderer) {
  const target=new T.WebGLRenderTarget(1,1,{
    depthTexture:new T.DepthTexture(1,1),colorSpace:T.SRGBColorSpace,
    samples:Math.min(4,renderer.capabilities.maxSamples)
  });
  const uniforms={
    colour:{value:target.texture},depths:{value:target.depthTexture},
    night:{value:0},pixel:{value:new T.Vector2()},nearPlane:{value:0},farPlane:{value:0},focalPixels:{value:0}
  };
  const material=new T.ShaderMaterial({
    uniforms,fragmentShader,depthTest:false,depthWrite:false,blending:T.NoBlending,
    vertexShader:`
      varying vec2 coord;
      void main() {
        coord=uv;
        gl_Position=vec4(position.xy,0.,1.);
      }
    `
  });
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),material);
  quad.frustumCulled=false;
  const screen=new T.OrthographicCamera();
  return {
    draw(drawScene,scene,camera) {
      const {width,height}=renderer.domElement;
      target.setSize(width,height);
      uniforms.night.value=scene.userData.dark?1:0;
      uniforms.pixel.value.set(1/width,1/height);
      uniforms.nearPlane.value=camera.near;
      uniforms.farPlane.value=camera.far;
      uniforms.focalPixels.value=height*camera.projectionMatrix.elements[5]/2;
      renderer.setRenderTarget(target);
      try {
        drawScene(renderer,scene,camera);
      } finally {
        renderer.setRenderTarget(null);
      }
      renderer.render(quad,screen);
    },
    dispose() {
      target.dispose();
      quad.geometry.dispose();
      material.dispose();
    }
  };
}

// The room and rack renderers are long-lived. Keep one target per active
// canvas, and release it when the browser preference is switched off.
export function contactShadows(renderer,render) {
  let pass,shadows;
  watchToggle('shadows',on=>{
    shadows=on;
    if (!on) {
      pass?.dispose();
      pass=null;
    }
    render();
  });
  return (drawScene,scene,camera,enabled=true)=>{
    if (!enabled || !shadows) return drawScene(renderer,scene,camera);
    pass??=createPass(renderer);
    pass.draw(drawScene,scene,camera);
  };
}
