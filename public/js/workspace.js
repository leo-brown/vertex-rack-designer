import {$,download} from './ui.js';
import {labelSettings} from './core/label-settings.js';
import {newRack,readLayout} from './core/rack.js';
import {readRoom} from './core/room.js';

const localKey='vertex-rack-designer-v1';
// Group the browser approval code into readable blocks.
const formatId=id=>id.match(/.{4}/g).join('-');

// Resolve rooms only after establishing a unique ID for every rack.
export function validateWorkspace(source,viewer=false) {
  if (!Array.isArray(source?.racks) || (!source.racks.length && !(viewer && source.rooms?.length===1))) throw Error('Missing rack projects.');
  const racks=source.racks.map(rack=>readLayout({version:1,rack}));
  const rackIds=source.rackIds;
  if (!Array.isArray(rackIds) || rackIds.length!==racks.length ||
      rackIds.some(id=>typeof id!=='string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) ||
      new Set(rackIds).size!==racks.length) throw Error('Invalid rack IDs.');
  const map=new Map(racks.map((rack,i)=>[rackIds[i],rack]));
  const rooms=source.rooms.map(room=>readRoom({version:1,room},map,true));
  const workspace={racks,rackIds,rooms};
  if (source.labelSettings && !viewer) workspace.labelSettings=labelSettings(source.labelSettings);
  // Importers deliberately discard server identities. Reattach them only
  // when restoring the same validated document, never when copying a layout.
  const original=records(source);
  records(workspace).forEach((object,i)=>{
    if (original[i]?.guid) object.guid=original[i].guid;
  });
  return workspace;
}

// Enumerate saved design entities in a stable order, excluding value fields.
function records({racks,rooms}) {
  return [...racks,...rooms].flatMap(p=>[
    p,...(p.items??[]),...(p.places??[]),...(p.cables??[]),...(p.runway?[p.runway]:[])
  ]);
}

// Assign IDs before serialising so rapid, queued edits retain the same IDs.
export function identifyWorkspace(workspace) {
  for (const object of records(workspace)) object.guid??=crypto.randomUUID();
  return workspace;
}

// Check the browser copy before opening a standalone workspace.
function localWorkspace() {
  const saved=JSON.parse(localStorage.getItem(localKey));
  if (!saved) return null;
  saved.rackIds??=saved.racks.map(()=>crypto.randomUUID());
  saved.rooms??=[];
  validateWorkspace(saved);
  return {racks:saved.racks,rackIds:saved.rackIds,rooms:saved.rooms,labelSettings:labelSettings(saved.labelSettings)};
}

// Use the same authenticated endpoint for full documents and revision checks.
async function api(data,revisionOnly=false) {
  const audio=data?.action==='demoAudio';
  const response=await fetch(revisionOnly?'workspace.php?revision':'workspace.php',{
    method:data?'POST':'GET',cache:'no-store',credentials:'same-origin',
    headers:{'X-Vertex-Workspace':'1','Content-Type':'application/json'},
    body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(audio?60000:15000)
  });
  if (!response.ok) throw Object.assign(Error('Server request failed.'),{status:response.status});
  if (audio) {
    if (response.headers.get('Content-Type')!=='application/octet-stream') throw Error('Audio unavailable.');
    return response.arrayBuffer();
  }
  return response.json();
}

// Serialize writes. A failed request retains the most recent in-memory edit.
// An acknowledged revision always refers to the exact document that was sent.
export function saveQueue(revision,initial,send,report) {
  let saved=JSON.stringify(initial), wanted=saved, sending=false, paused=false;
  // Send queued edits in order and pause on an error or stale revision.
  async function flush() {
    if (sending || paused || wanted===saved) return;
    sending=true;
    report('saving');
    try {
      while (wanted!==saved) {
        const snapshot=wanted;
        const result=await send({action:'save',revision,workspace:JSON.parse(snapshot)});
        if (result.revision!==revision+1) throw Error('Save not confirmed.');
        revision=result.revision;
        saved=snapshot;
      }
      report('saved');
    } catch (error) {
      paused=true;
      report(error.status===409?'conflict':'failed');
    } finally {
      sending=false;
    }
  }
  return {
    // Retain the latest requested document while a previous write is pending.
    save(data){ wanted=JSON.stringify(data); return flush(); },
    // Resume delivery from the last acknowledged revision.
    retry(){ paused=false; return flush(); },
    // Guard unsaved edits against an automatic reload.
    get dirty(){return sending || paused || wanted!==saved;},
    // Expose the newest local document for recovery even if saving failed.
    get snapshot(){return wanted;},
    // Expose the server revision corresponding to the last accepted document.
    get revision(){return revision;}
  };
}

// Offer the next connection action before enabling the editors.
function gate(message,label,action) {
  $('connect-message').textContent=message;
  $('connect-action').hidden=!label;
  $('connect-action').textContent=label||'';
  // Guard against repeated connection attempts while a request is pending.
  $('connect-action').onclick=async()=>{
    $('connect-action').disabled=true;
    try { await action(); }
    catch { gate('Could not connect to the server.','Try again',()=>location.reload()); }
    finally { $('connect-action').disabled=false; }
  };
}

// Request browser approval and poll for its completion.
function requestAccess(id) {
  if (!id) {
    gate('This workspace is private. Request a browser ID to connect this device.',
      'Connect browser',async()=>{await api({action:'request'}); location.reload();});
    return;
  }
  $('browser-id').textContent=formatId(id);
  gate('On a connected device, choose Saved → Approve browser and enter this ID. For the first device, ask the server administrator. This request expires in 10 minutes.');
  const timer=setInterval(async()=>{
    try {
      if (!(await api(null,true)).pending) location.reload();
    } catch (error) {
      if (error.status===401) {
        clearInterval(timer);
        $('browser-id').textContent='';
        requestAccess();
      }
    }
  },4000);
}

// Bind backup, approval and disconnection controls to this browser session.
function setupAccess(id,queue) {
  $('server-backup').onclick=()=>download(queue.snapshot,'vertex-workspace');
  const dialog=$('access');
  $('sync').hidden=false;
  // Show this browser ID and clear any previous approval result.
  $('sync').onclick=()=>{
    $('this-browser').textContent='This browser · '+formatId(id);
    $('access-result').textContent='';
    $('approval-id').value='';
    dialog.showModal();
  };
  $('access-close').onclick=()=>dialog.close();
  // Send the pending browser code from an already approved session.
  $('approve-browser').onsubmit=async event=>{
    event.preventDefault();
    try {
      await api({action:'approve',id:$('approval-id').value});
      $('access-result').textContent='Browser approved.';
      $('approval-id').value='';
    } catch { $('access-result').textContent='Could not approve. Check the ID and expiry.'; }
  };
  // End access for this browser while retaining the shared workspace.
  $('disconnect').onclick=async()=>{
    if (queue.dirty) { $('access-result').textContent='Save your changes before signing out.'; return; }
    try { await api({action:'logout'}); location.reload(); }
    catch { $('access-result').textContent='Sign out failed. Please retry.'; }
  };
}

// Reflect save progress or a conflict in the workspace toolbar.
function report(state) {
  const failed=state==='failed' || state==='conflict';
  $('sync').textContent=failed?'Unsaved':state==='saving'?'Saving…':'Saved';
  $('save-warning').hidden=!failed;
  $('retry').hidden=state==='conflict';
  $('save-warning').querySelector('span').textContent=state==='conflict'
    ? 'Another browser saved changes. Download your edits before reloading the server copy.'
    : 'Server save failed. Keep this tab open and retry, or download your edits.';
}

// Coordinate queued saves and background checks for edits from other browsers.
function syncServer(session,workspace) {
  const queue=saveQueue(session.revision,workspace,api,report);
  setupAccess(session.browser,queue);
  $('retry').onclick=queue.retry;
  $('refresh').onclick=()=>location.reload();
  $('rescue').onclick=()=>download(queue.snapshot,'workspace-recovery');
  window.addEventListener('beforeunload',event=>{
    if (queue.dirty) { event.preventDefault(); event.returnValue=true; }
  });
  let checking=false;
  // Defer automatic refresh while editing or interacting with the scene.
  const busy=()=>queue.dirty || document.hidden || document.querySelector('dialog[open],#room-sheet:not([hidden]) #table-save:enabled') ||
    document.activeElement?.matches('input,textarea,select') || document.querySelector('canvas:active');
  // Fetch the revision first and recheck for local edits before reloading.
  async function check() {
    if (checking || busy()) return;
    checking=true;
    try {
      const result=await api(null,true);
      if (!queue.dirty) $('sync').textContent='Saved';
      if (!busy() && (result.pending || result.revision>queue.revision)) location.reload();
    } catch (error) {
      if (error.status===401 && !queue.dirty) location.reload();
      else if (!queue.dirty) $('sync').textContent='Offline';
    } finally { checking=false; }
  }
  document.addEventListener('visibilitychange',check);
  window.addEventListener('focus',check);
  setInterval(check,15000);
  return {
    workspace,
    save:data=>queue.save(identifyWorkspace(data)),
    // Do not publish a different room revision from the one being previewed.
    demo(data) {
      if (queue.dirty && data.action==='demoPublish') throw Error('Wait for the room to finish saving.');
      return api({...data,revision:queue.revision});
    },
    // Resolve sharing against the exact saved revision visible in this tab.
    share(action,project,link) {
      if (queue.dirty) throw Error('Wait for the workspace to finish saving.');
      return api({action,project,link,revision:queue.revision});
    }
  };
}

// Select the configured storage mode and open only a validated workspace.
export async function openWorkspace() {
  try {
    if (document.documentElement.dataset.storage==='local') {
      return {
        workspace:localWorkspace(),
        // The standalone editor stores its workspace only in this browser.
        save:data=>localStorage.setItem(localKey,JSON.stringify(data))
      };
    }
    const session=await api();
    if (session.pending) { requestAccess(session.pending); return null; }
    if (session.revision===0 && session.workspace===null) {
      const workspace={racks:[newRack()],rackIds:[crypto.randomUUID()],rooms:[]};
      gate('The server workspace is empty.','Start new workspace',async()=>{
        const result=await api({action:'save',revision:0,workspace});
        if (result.revision!==1) throw Error('Save not confirmed.');
        location.reload();
      });
      return null;
    }
    return syncServer(session,validateWorkspace(session.workspace));
  } catch (error) {
    if (error.status===401) requestAccess();
    else gate('Unable to open the workspace. No designs have been replaced.','Retry',()=>location.reload());
    return null;
  }
}
