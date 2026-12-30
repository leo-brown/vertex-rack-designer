// Each project owns its edits. A cable deleted from the other editor also
// gives that view a shortcut to the same entry, never a second copy to replay.
export function rackHistory(limit=50) {
  const histories=new Map();
  // Allocate independent undo and redo stacks on first use.
  function stack(id) {
    if (!histories.has(id)) histories.set(id,{undo:[],redo:[],group:null});
    return histories.get(id);
  }

  // Limit retained snapshots even when switching between room and rack views.
  function push(id,action,entry) {
    const h=stack(id);
    h.group=null;
    h[action].push(entry);
    if (h[action].length>limit) h[action].shift();
  }

  // Coalesce repeated typing and invalidate the old redo branch.
  function record(id,snapshot,group=null,origin=id) {
    const h=stack(id);
    if (!group || h.group!==group) {
      const entry={id,origin,snapshot:structuredClone(snapshot)};
      push(id,'undo',entry);
      if (origin!==id) {
        push(origin,'undo',entry);
        stack(origin).redo.length=0;
      }
    }
    h.group=group;
    h.redo.length=0;
  }

  // A shortcut expires if its owner has moved on to another edit.
  function top(id,action) {
    const list=stack(id)[action];
    while (list.length) {
      const entry=list.at(-1);
      if (entry.id===id || stack(entry.id)[action].at(-1)===entry) return entry;
      list.pop();
    }
  }

  // Validate before popping so a failed restore leaves both stacks intact.
  function step(id,action,current,check) {
    const entry=top(id,action);
    if (!entry) return;
    const {id:owner,origin,snapshot}=entry;
    check(snapshot.rack,snapshot);
    const inverse={id:owner,origin,snapshot:structuredClone(current)};
    for (const key of new Set([owner,origin])) {
      const list=stack(key)[action];
      if (list.at(-1)!==entry) continue;
      list.pop();
      push(key,action==='undo'?'redo':'undo',inverse);
    }
    return snapshot;
  }
  return {
    record,step,
    can:(id,action)=>!!top(id,action),
    owner:(id,action)=>top(id,action)?.id
  };
}

// Preserve native editing shortcuts inside fields and during composition.
export function rackShortcut(event) {
  if (event.defaultPrevented || event.isComposing || event.altKey ||
      event.target.isContentEditable || event.target.closest('input,textarea,select,[role="textbox"]')) return;
  if (event.ctrlKey || event.metaKey) {
    if (event.key.toLowerCase()==='z') return event.shiftKey?'redo':'undo';
    if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase()==='y') return 'redo';
  } else if (!event.shiftKey && (event.key==='Backspace' || event.key==='Delete')) return 'remove';
}
