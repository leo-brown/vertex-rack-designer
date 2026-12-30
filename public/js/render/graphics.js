// Start the shared dependencies together, avoiding the chain from a view
// to models to three.module to three.core on a cold connection.
let shared;
// Load only the requested view on top of the shared graphics modules.
export async function graphics(kind) {
  shared??=Promise.all([
    import('../../vendor/three.core.js'),import('../../vendor/three.module.js'),
    import('../../vendor/OrbitControls.js'),import('./models.js')
  ]);
  const view=kind==='room'?import('./room-view.js'):import('./view.js');
  const [,module]=await Promise.all([shared,view]);
  return module;
}

// Camera, selection, resize and style changes often land in the same frame.
export function scheduleRender(draw) {
  let pending=false;
  return ()=>{
    if (pending) return;
    pending=true;
    requestAnimationFrame(()=>{
      pending=false;
      draw();
    });
  };
}

// OrbitControls already scales pan and dolly travel with camera distance.
// Ease that slowdown over the last two metres without changing the fit,
// zoom limits or the saved pose. Mouse and touch share these multipliers.
export function tuneNavigation(orbit) {
  orbit.minDistance=90;
  orbit.screenSpacePanning=true;
  function adjustSpeed() {
    const t=Math.max(0,Math.min(1,(2000-orbit.getDistance())/(2000-orbit.minDistance)));
    const close=t*t*(3-2*t);
    orbit.panSpeed=1+.45*close;
    orbit.zoomSpeed=1+.2*close;
  }
  orbit.addEventListener('change',adjustSpeed);
  adjustSpeed();
}
