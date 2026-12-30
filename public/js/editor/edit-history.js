// Local undo affects one rack only. Always validate the candidate against the
// current rooms before moving it between stacks, even after changing projects.
export function rackHistory(limit=50) {
  const histories=new Map();
  // Allocate independent undo and redo stacks on first use of each rack.
  function stack(id) {
    if (!histories.has(id)) histories.set(id,{undo:[],redo:[],group:null});
    return histories.get(id);
  }

  // Keep one snapshot per edit group and invalidate the old redo branch.
  function record(id,snapshot,group=null) {
    const h=stack(id);
    if (!group || h.group!==group) {
      h.undo.push(structuredClone(snapshot));
      if (h.undo.length>limit) h.undo.shift();
    }
    h.group=group;
    h.redo.length=0;
  }

  // Validate before popping so a failed restore leaves both stacks intact.
  function step(id,action,current,check) {
    const h=stack(id);
    const source=h[action],target=action==='undo'?h.redo:h.undo;
    const next=source.at(-1);
    if (!next) return;
    check(next.rack);
    target.push(structuredClone(current));
    h.group=null;
    return source.pop();
  }
  return {
    record,step,
    // Check button availability without consuming a history entry.
    can:(id,action)=>!!stack(id)[action].length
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
