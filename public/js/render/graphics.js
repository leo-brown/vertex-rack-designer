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
