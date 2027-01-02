import test from 'node:test';
import assert from 'node:assert/strict';
import {traceLighting} from '../public/js/editor/connection-editor.js';
import {pressed,setPressed,watchToggle} from '../public/js/ui.js';

test('only a fibre trace that switched off the lights can restore them',t=>{
  const buttons=[new EventTarget(),new EventTarget()];
  for (const button of buttons) {
    button.setAttribute=(_,value)=>{button.state=value;};
    button.getAttribute=()=>button.state;
    setPressed(button,true);
  }
  const previous=globalThis.document;
  t.after(()=>{if (previous) globalThis.document=previous; else delete globalThis.document;});
  globalThis.document={querySelectorAll:()=>buttons};
  const update=traceLighting({querySelector:()=>buttons[0]});
  const states=[];
  watchToggle('lights',on=>states.push(on));
  const cable=type=>({cable:{type}});
  update(cable('power'));
  update(cable('dac'));
  update(cable('fibre'));
  update(cable('bundle'));
  assert.ok(buttons.every(b=>!pressed(b)));
  update(cable('ethernet'));
  assert.ok(buttons.every(pressed));
  update({input:{}});
  update(null);
  assert.deepEqual(states,[true,false,true,false,true]);

  function manual(on) {
    for (const b of buttons) setPressed(b,on);
    buttons[0].dispatchEvent(new Event('click'));
  }
  manual(false);
  update(cable('fibre'));
  update(null);
  assert.ok(buttons.every(b=>!pressed(b)));
  manual(true);
  update(cable('aoc'));
  assert.ok(buttons.every(b=>!pressed(b)));
  manual(true);
  manual(false);
  update(null);
  assert.ok(buttons.every(b=>!pressed(b)));
});
