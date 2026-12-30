import {$} from '../ui.js';

// A project is private until an editor explicitly creates its link.
// Keep the capability in the fragment, away from access logs and referrers.
export function shareDialog(project,room,request) {
  const dialog=$('sharing'),status=$('sharing-status'),address=$('sharing-url');
  const create=$('sharing-create'),copy=$('sharing-copy'),stop=$('sharing-stop');
  const name=room?'room':'rack';
  let link=null,confirming=false;
  $('sharing-title').textContent='Share '+project.name;
  $('sharing-description').textContent='Anyone with this link can view the latest saved '+name+
    (room?', including its racks, ODF bays and connections.':', including its devices and local cables.')+
    ' They cannot edit it or browse other projects.';
  // Return to the appropriate controls after a request or an error.
  function show(value,message) {
    link=value;
    confirming=false;
    stop.textContent='Revoke link';
    create.hidden=value!==null;
    copy.hidden=stop.hidden=$('sharing-address').hidden=!value;
    address.value=value?new URL('?view#'+value,location.href).href:'';
    status.textContent=message;
  }
  // Ignore stale responses if the editor closes and reopens the dialog.
  const controller=new AbortController();
  dialog.onclose=()=>controller.abort();
  async function update(action) {
    const previous=link;
    show(undefined,'Checking link…');
    try {
      const result=await request(action,project.guid,previous);
      if (controller.signal.aborted) return;
      if (!Object.hasOwn(result,'link')) throw Error();
      show(result.link,result.link?'Link active':action==='revokeLink'?'Link revoked.':'No active link.');
    } catch (error) {
      if (controller.signal.aborted) return;
      show(undefined,error.status===409?'The saved design or link has changed. Reload before sharing.':
        'Unable to check the link. Check your connection and saved changes, then reopen Share.');
    }
  }
  $('sharing-close').onclick=()=>dialog.close();
  create.onclick=()=>update('createLink');
  stop.onclick=()=>{
    if (confirming) return update('revokeLink');
    confirming=true;
    stop.textContent='Confirm revoke';
    status.textContent='The old link will stop working for everyone on their next load.';
  };
  address.onclick=()=>address.select();
  copy.onclick=async()=>{
    address.select();
    try { await navigator.clipboard.writeText(address.value); status.textContent='Link copied.'; }
    catch { status.textContent='Select and copy the link above.'; }
  };
  dialog.showModal();
  update('linkStatus');
}
