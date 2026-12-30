import test from 'node:test';
import assert from 'node:assert/strict';
import {rackHistory,rackShortcut} from '../public/js/editor/edit-history.js';
import {newRack,insert,validate} from '../public/js/core/rack.js';

test('undo and redo restore a whole multi-U device with selection and slot metadata',()=>{
  const edits=rackHistory();
  const rack=insert(newRack(),'lisaRight7',12);
  rack.items[0].cassettes[4]='green';
  rack.items[0].label='Splice';
  const before={rack,selected:12,mode:'face',socket:null};
  const after={rack:newRack(),selected:null,mode:'iso',socket:null};
  edits.record('a',before);
  assert.equal(edits.can('b','undo'),false);
  const restored=edits.step('a','undo',after,validate);
  assert.deepEqual(restored,before);
  assert.notEqual(restored.rack.items[0].cassettes,rack.items[0].cassettes);
  assert.deepEqual(edits.step('a','redo',restored,validate),after);
  edits.step('a','undo',after,validate);
  edits.record('a',before);
  assert.equal(edits.can('a','redo'),false);
});

test('coalesce typing, bound history and keep a blocked undo available',()=>{
  const h=rackHistory(2);
  // Distinguish undo states by rack name.
  const snapshot=name=>({rack:newRack(name)});
  const typing=Symbol();
  h.record('a',snapshot('older'));
  h.record('a',snapshot('before'),typing);
  h.record('a',snapshot('typed'),typing);
  h.record('a',snapshot('after'));
  assert.throws(()=>h.step('a','undo',snapshot('final'),()=>{throw Error('overlap');}),/overlap/);
  assert.deepEqual(h.step('a','undo',snapshot('final'),validate),snapshot('after'));
  assert.deepEqual(h.step('a','undo',snapshot('after'),validate),snapshot('before'));
  assert.equal(h.can('a','undo'),false);
});

test('shortcuts respect text editing, controls and modified keys',()=>{
  // Simulate a shortcut outside editable controls unless the test supplies a target.
  const key=(key,opts={})=>rackShortcut({key,target:{closest:()=>null},...opts});
  for(const code of ['Backspace','Delete']){
    assert.equal(key(code),'remove');
    assert.equal(key(code,{metaKey:true}),undefined);
    assert.equal(key(code,{target:{closest:()=>true}}),undefined);
    assert.equal(key(code,{target:{isContentEditable:true}}),undefined);
    assert.equal(key(code,{isComposing:true}),undefined);
  }
  assert.equal(key('z',{metaKey:true}),'undo');
  assert.equal(key('Z',{ctrlKey:true,shiftKey:true}),'redo');
  assert.equal(key('y',{ctrlKey:true}),'redo');
  assert.equal(key('z',{ctrlKey:true,target:{closest:()=>true}}),undefined);
});
