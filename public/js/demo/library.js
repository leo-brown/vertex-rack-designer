import {$,button} from '../ui.js';

// Static installations keep the same per-room keys as the demo editor.
function localDrafts(index) {
  const key='vertex-demo:'+index+':';
  return async ({action,id,demo})=>{
    if (action==='demoList') return {demos:Object.keys(localStorage).filter(k=>k.startsWith(key))
      .map(k=>({guid:k.slice(key.length),title:JSON.parse(localStorage[k]).title}))};
    if (action==='demoLoad') {
      const saved=localStorage.getItem(key+id);
      if (!saved) throw Error('This demo is no longer available.');
      return {id,demo:JSON.parse(saved)};
    }
    if (action==='demoDelete') return localStorage.removeItem(key+id);
    id??=crypto.randomUUID();
    localStorage.setItem(key+id,JSON.stringify(demo));
    return {id};
  };
}

// The sidebar and editor share a room-scoped request. Only fetch the
// timeline and narration when someone opens a specific saved demo.
export function demoLibrary(server,index,room,onList) {
  const send=server || localDrafts(index);
  let latest=0;
  return async data=>{
    const payload={...data,room:room.guid};
    if (data.action!=='demoList') return send(payload);
    const generation=++latest;
    // A brand new room receives its GUID on its first workspace save.
    const result=server && !room.guid?{demos:[]}:await send(payload);
    if (latest===generation) onList(result.demos);
    return result;
  };
}

// Keep the saved titles visible in the room without loading the 3D studio.
export function setupRoomDemos(server,launch) {
  const summary=$('demo-summary'),list=$('demo-rows');
  let request;

  function show(demos) {
    summary.textContent=demos.length>1?demos.length+' saved · '+demos[0].title:
      demos[0]?.title??'No saved demos';
    list.replaceChildren(...demos.map(({guid,title})=>{
      const row=document.createElement('div'),name=document.createElement('strong');
      name.textContent=title;
      const play=button('Play',()=>launch(request,guid,true));
      const edit=button('Edit',()=>launch(request,guid,false));
      play.setAttribute('aria-label','Play '+title);
      edit.setAttribute('aria-label','Edit '+title);
      edit.className='link';
      row.append(name,play,edit);
      return row;
    }));
  }

  // Ignore responses from a room the user has since left.
  async function open(index,room) {
    const source=demoLibrary(server,index,room,demos=>{if (request===source) show(demos);});
    request=source;
    summary.textContent='Loading demos…';
    list.replaceChildren();
    try { await source({action:'demoList'}); }
    catch {
      if (request!==source) return;
      summary.textContent='Could not load demos';
      list.replaceChildren(button('Retry',()=>open(index,room)));
    }
  }
  $('room-demo').onclick=$('demo-new').onclick=()=>launch(request);
  return {open,close(){request=null;},current:source=>source===request};
}
