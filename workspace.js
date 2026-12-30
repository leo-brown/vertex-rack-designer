import {newRack,readLayout} from './rack.js';
import {readRoom} from './room.js';

const $=id=>document.getElementById(id);
const legacyKey='vertex-rack-designer-v1';
const formatId=id=>id.match(/.{4}/g).join('-');

export function validateWorkspace(source) {
  if (!Array.isArray(source?.racks) || !source.racks.length) throw Error('Missing rack projects.');
  const racks=source.racks.map(rack=>readLayout({version:1,rack}));
  const rackIds=source.rackIds;
  if (!Array.isArray(rackIds) || rackIds.length!==racks.length ||
      rackIds.some(id=>typeof id!=='string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) ||
      new Set(rackIds).size!==racks.length) throw Error('Invalid rack IDs.');
  const map=new Map(racks.map((rack,i)=>[rackIds[i],rack]));
  const rooms=source.rooms.map(room=>readRoom({version:1,room},map,true));
  return {racks,rackIds,rooms};
}

function localWorkspace() {
  const saved=JSON.parse(localStorage.getItem(legacyKey));
  if (!saved) return null;
  saved.rackIds??=saved.racks.map(()=>crypto.randomUUID());
  saved.rooms??=[];
  validateWorkspace(saved);
  return {racks:saved.racks,rackIds:saved.rackIds,rooms:saved.rooms};
}

async function api(data,revisionOnly=false) {
  const response=await fetch(revisionOnly?'workspace.php?revision':'workspace.php',{
    method:data?'POST':'GET',cache:'no-store',credentials:'same-origin',
    headers:{'X-Vertex-Workspace':'1','Content-Type':'application/json'},
    body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(15000)
  });
  if (!response.ok) throw Object.assign(Error('Server request failed.'),{status:response.status});
  return response.json();
}

// Serialize writes. A failed request retains the most recent in-memory edit.
// An acknowledged revision always refers to the exact document that was sent.
export function saveQueue(revision,initial,send,report) {
  let saved=JSON.stringify(initial), wanted=saved, sending=false, paused=false;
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
    save(data){ wanted=JSON.stringify(data); return flush(); },
    retry(){ paused=false; return flush(); },
    get dirty(){return sending || paused || wanted!==saved;},
    get snapshot(){return wanted;},
    get revision(){return revision;}
  };
}

function gate(message,label,action) {
  $('connect-message').textContent=message;
  $('connect-action').hidden=!label;
  $('connect-action').textContent=label||'';
  $('connect-action').onclick=async()=>{
    $('connect-action').disabled=true;
    try { await action(); }
    catch { gate('Could not connect to the server. Your browser copy is unchanged.','Try again',()=>location.reload()); }
    finally { $('connect-action').disabled=false; }
  };
}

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

function download(snapshot,filename) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([snapshot],{type:'application/json'}));
  a.download=filename+'.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

function setupAccess(id,queue) {
  $('server-backup').onclick=()=>download(queue.snapshot,'vertex-workspace');
  const dialog=$('access');
  $('sync').hidden=false;
  $('sync').onclick=()=>{
    $('this-browser').textContent='This browser · '+formatId(id);
    $('access-result').textContent='';
    $('approval-id').value='';
    dialog.showModal();
  };
  $('access-close').onclick=()=>dialog.close();
  $('approve-browser').onsubmit=async event=>{
    event.preventDefault();
    try {
      await api({action:'approve',id:$('approval-id').value});
      $('access-result').textContent='Browser approved.';
      $('approval-id').value='';
    } catch { $('access-result').textContent='Could not approve. Check the ID and expiry.'; }
  };
  $('disconnect').onclick=async()=>{
    if (queue.dirty) { $('access-result').textContent='Save your changes before signing out.'; return; }
    try { await api({action:'logout'}); location.reload(); }
    catch { $('access-result').textContent='Sign out failed. Please retry.'; }
  };
}

function report(state) {
  const failed=state==='failed' || state==='conflict';
  $('sync').textContent=failed?'Unsaved':state==='saving'?'Saving…':'Saved';
  $('save-warning').hidden=!failed;
  $('retry').hidden=state==='conflict';
  $('save-warning').querySelector('span').textContent=state==='conflict'
    ? 'Another browser saved changes. Download your edits before reloading the server copy.'
    : 'Server save failed. Keep this tab open and retry, or download your edits.';
}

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
  const busy=()=>queue.dirty || document.hidden || document.querySelector('dialog[open]') ||
    document.activeElement?.matches('input,textarea,select') || document.querySelector('canvas:active');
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
  return {workspace,save:queue.save};
}

export async function openWorkspace() {
  try {
    if (document.documentElement.dataset.storage==='local') {
      return {workspace:localWorkspace(),save:data=>localStorage.setItem(legacyKey,JSON.stringify(data))};
    }
    const session=await api();
    if (session.pending) { requestAccess(session.pending); return null; }
    if (session.revision===0 && session.workspace===null) {
      // No implicit upload. A populated server never even reads the old local key.
      const local=localWorkspace();
      const workspace=local || {racks:[newRack()],rackIds:[crypto.randomUUID()],rooms:[]};
      if (local) {
        $('local-backup').hidden=false;
        $('local-backup').onclick=()=>download(JSON.stringify(workspace),'vertex-browser-backup');
      }
      const summary=workspace.racks.map(r=>r.name).join(', ');
      gate(local?'Empty server workspace. This browser has '+workspace.racks.length+' racks and '+
        workspace.rooms.length+(workspace.rooms.length===1?' room. ':' rooms. ')+summary+'. Your browser copy will be kept.':'The server workspace is empty.',
        local?'Save this browser’s designs to server':'Start new workspace',async()=>{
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
