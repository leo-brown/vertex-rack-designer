import test from 'node:test';
import {demoLibrary} from '../public/js/demo/library.js';
import assert from 'node:assert/strict';
import {checkDemo,duration,playbackShots,preparePlayback,sample,shot} from '../public/js/core/demo.js';

function tour() {
  const a=shot({position:[1,0,-10],target:[0,0,0]},0);
  const b=shot({position:[3,2,-10],target:[4,2,0]},4);
  b.pan=2;
  return {title:'Tour',shots:[a,b],hold:1};
}

test('Hold until the pan starts, follow the short arc across north and land exactly',()=>{
  const {shots}=checkDemo(tour());
  assert.equal(sample(shots,2),shots[0]);
  const middle=sample(shots,3);
  assert.deepEqual(middle.target,[2,1,0]);
  assert.ok(Math.abs(middle.position[0]-2)<1e-8);
  assert.ok(middle.position[2]<-10);
  assert.equal(sample(shots,4),shots[1]);
  assert.equal(sample(shots,5),shots[1]);
});

test('A zero-second pan cuts on arrival and narration can extend the final hold',()=>{
  const demo=tour();
  demo.shots[1].pan=0;
  assert.equal(sample(demo.shots,3.99),demo.shots[0]);
  assert.equal(sample(demo.shots,4),demo.shots[1]);
  assert.equal(duration(demo),5);
  assert.equal(duration({...demo,voice:'YQ==',seconds:7}),7);
  assert.equal(duration({...demo,voice:'YQ==',seconds:2}),5);
});

test('Reject overlapping or unordered pans, invalid coordinates and excessive duration',()=>{
  for (const change of [{at:0},{pan:5},{pan:-1},{position:[4,2,0]},{target:[NaN,2,3]},{at:600}]) {
    const demo=tour();
    Object.assign(demo.shots[1],change);
    assert.throws(()=>checkDemo(demo));
  }
});

test('Only shared traces persist during a pan, with endpoint text on arrival',()=>{
  const demo=tour();
  const a={id:'a',label:'First',end:0};
  demo.shots[0].highlights=[a,{...a,id:'b'}];
  demo.shots[1].highlights=[{...a,label:'Last',end:1}];
  checkDemo(demo);
  assert.deepEqual(sample(demo.shots,3).highlights,[{...a,label:''}]);
  assert.equal(sample(demo.shots,4).highlights[0].label,'Last');
  demo.shots[0].highlights[0].end=2;
  assert.throws(()=>checkDemo(demo));
});

test('a fibre trace and lighting follow shot arrivals when panning and seeking back',()=>{
  const demo=tour();
  Object.assign(demo.shots[0],{dark:true,trace:'pon'});
  demo.shots[0].powerOff=false;
  Object.assign(demo.shots[1],{dark:false,powerOff:true});
  const {shots}=checkDemo(demo);
  for (const t of [0,3,3.99,4,5,2.5]) {
    const frame=sample(shots,t);
    assert.equal(frame.dark,t<4);
    assert.equal(frame.powerOff,t>=4);
    assert.equal(frame.trace,t<4?'pon':undefined);
  }
  for (const field of [{trace:1},{trace:''},{trace:'a'.repeat(1025)},{dark:'true'},{powerOff:1}]) {
    assert.throws(()=>checkDemo({...demo,shots:[{...shots[0],...field}]}));
  }
});

test('the room demo list ignores slow responses and does not load drafts to list titles',async()=>{
  const calls=[],lists=[];
  const server=data=>new Promise(resolve=>calls.push({data,resolve}));
  const room={};
  const request=demoLibrary(server,0,room,demos=>lists.push(demos));
  await request({action:'demoList'});
  assert.equal(calls.length,0);
  room.guid='room-a';
  const old=request({action:'demoList'}),next=request({action:'demoList'});
  const demos=[{guid:'tour',title:'Walkthrough'}];
  calls[1].resolve({demos});
  await next;
  calls[0].resolve({demos:[]});
  await old;
  assert.deepEqual(lists,[[],demos]);
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0].data,{room:'room-a',action:'demoList'});
});

test('the room list and studio share existing browser drafts scoped to one room',async t=>{
  const storage={'vertex-demo:1:a':JSON.stringify(tour()),'vertex-demo:2:b':JSON.stringify(tour())};
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    ...storage,getItem(key){return this[key];},removeItem(key){delete this[key];}
  }});
  t.after(()=>{
    if (previous) Object.defineProperty(globalThis,'localStorage',previous);
    else delete globalThis.localStorage;
  });
  let rows;
  const request=demoLibrary(null,1,{},demos=>rows=demos);
  await request({action:'demoList'});
  assert.deepEqual(rows,[{guid:'a',title:'Tour'}]);
  assert.deepEqual((await request({action:'demoLoad',id:'a'})).demo,tour());
  await request({action:'demoDelete',id:'a'});
  await request({action:'demoList'});
  assert.deepEqual(rows,[]);
  await assert.rejects(request({action:'demoLoad',id:'b'}),/no longer available/);
});

test('empty room and successive layers change on arrival, including cuts and reverse seeks',()=>{
  const demo=tour();
  demo.shots[0].layers=[];
  const layers=['racks','managers','runway','devices','Power','Copper','Fibre'];
  for (let i=1;i<=layers.length;i++) {
    demo.shots[i]={...demo.shots[1],at:4*i,pan:i%2?2:0,layers:layers.slice(0,i)};
  }
  const {target,position}=demo.shots[0];
  demo.shots.push(shot({target,position},32));
  const {shots}=checkDemo(demo);
  for (const t of [0,3.9,4,8,12,16,20,24,28,31,14,7.99,0]) {
    assert.deepEqual(sample(shots,t).layers,layers.slice(0,Math.floor(t/4)));
  }
  assert.equal(sample(shots,32).layers,undefined);
  for (const invalid of [null,'devices',['racks','racks'],['unknown'],[1]]) {
    shots[0].layers=invalid;
    assert.throws(()=>checkDemo(demo),/layers/);
  }
});

test('backing is independent of narration and cannot extend the camera timeline',()=>{
  const demo={...tour(),backing:'YQ==',backingDb:-27};
  assert.equal(duration(checkDemo(demo)),5);
  assert.equal(duration(checkDemo({...demo,voice:'Yg==',seconds:9})),9);
  for (const backingDb of [1,-61,'0',undefined,NaN])
    assert.throws(()=>checkDemo({...demo,backingDb}),/backing/);
  for (const backing of [5,'','a'.repeat(5592409)])
    assert.throws(()=>checkDemo({...demo,backing}),/backing/);
});

test('private timelines defer audio, share downloads and retain only unmodified tracks',async()=>{
  const requests=[];
  let digest='v1';
  const send=async data=>{
    requests.push(data);
    if (data.action==='demoLoad') return {id:data.id,version:1,tracks:{voice:digest,backing:'b1'},
      demo:{...tour(),seconds:10,backingDb:-25}};
    if (data.action==='demoAudio') return new ArrayBuffer(4);
  };
  const load=demoLibrary(send,0,{guid:'room'},()=>{});
  const open=async()=>(await load({action:'demoLoad',id:'draft'})).demo;
  const demo=checkDemo(await open());
  assert.equal(duration(demo),10);
  assert.equal(requests.length,1);
  assert.equal(requests[0].timelineOnly,true);
  const save=()=>load({action:'demoSave',demo,id:'draft',version:1});
  await save();
  assert.equal(requests.at(-1).keepVoice,true);
  assert.equal(requests.at(-1).keepBacking,true);
  assert.equal(requests.at(-1).demo.voice,undefined);
  assert.equal(requests.at(-1).demo.backing,undefined);
  const [a,b]=await Promise.all([demo.voice(),demo.voice()]);
  assert.equal(a,b);
  assert.equal(await (await open()).voice(),a);
  assert.deepEqual(requests.filter(r=>r.action==='demoAudio'),[
    {action:'demoAudio',id:'draft',room:'room',track:'voice',digest:'v1'}
  ]);
  digest='v2';
  assert.notEqual(await (await open()).voice(),a);
  demo.voice='YQ==';
  await save();
  assert.equal(requests.at(-1).keepVoice,undefined);
  assert.equal(requests.at(-1).demo.voice,'YQ==');
  delete demo.voice;
  await save();
  assert.equal(requests.at(-1).keepVoice,undefined);
  assert.equal(requests.at(-1).demo.voice,undefined);
});

test('a failed audio request can be retried without reloading the timeline',async()=>{
  let attempts=0;
  const request=demoLibrary(async data=>{
    if (data.action==='demoLoad') return {demo:tour(),tracks:{voice:'v1'}};
    if (++attempts===1) throw Object.assign(Error('Conflict'),{status:409});
    return new ArrayBuffer(8);
  },0,{guid:'room'},()=>{});
  const {demo}=await request({action:'demoLoad',id:'demo'});
  await assert.rejects(demo.voice(),/audio changed/);
  assert.equal((await demo.voice()).byteLength,8);
});

test('caption timing spans quick moves and leaves short isolated cues out of playback',()=>{
  const shots=['Start','Skip','Next','','Too brief'].map((caption,i)=>({
    ...shot({position:[i,0,10],target:[i,0,0]},2*i),caption,pan:i?2:0
  }));
  const frames=playbackShots({shots,hold:1});
  assert.deepEqual(frames.map(f=>f.caption),['Start','Start','','','']);
  assert.equal(sample(frames,3.8).caption,'Start');
  assert.equal(shots[1].caption,'Skip');
  assert.equal(playbackShots({shots,hold:4}).at(-1).caption,'Too brief');
});

test('contiguous pans carry speed across an intermediate waypoint',()=>{
  const shots=[0,2,4].map(at=>({...shot({position:[at,0,10],target:[at,0,0]},at),pan:at?2:0}));
  const x=t=>sample(shots,t).target[0];
  assert.ok(Math.abs(x(2.001)-x(1.999)-.002)<.00001);
});

test('precomputed moves match seeking before and after a cut in either direction',()=>{
  const shots=[0,2,4,7,9].map((at,i)=>({
    ...shot({position:[i-2,5,i%2?-4:-2],target:[0,0,0]},at),caption:'Track',pan:i===3?0:i?2:0
  }));
  const demo={shots,hold:4},frameAt=preparePlayback(demo),cues=playbackShots(demo);
  for (const time of [0,1,1.75,2.1,3.9,7,7.1,9,6,3,0]) {
    assert.deepEqual(frameAt(time),sample(cues,time));
  }
});

test('layer fades follow the playback clock through a pan, repeated cue and reverse seek',()=>{
  const demo=tour();
  const [a,b]=demo.shots;
  a.layers=[];
  b.layers=['racks','devices'];
  demo.shots.push({...b,at:4.25,pan:.25,layers:['devices','racks'],target:[5,2,0]},
    {...b,at:6,pan:0,layers:[]});
  const frame=preparePlayback(checkDemo(demo));
  assert.equal(frame(0).fade,undefined);
  assert.equal(frame(3.99).fade,undefined);
  assert.deepEqual(frame(4).fade,{from:[],progress:0});
  assert.equal(frame(4.125).fade.progress,.25);
  assert.equal(frame(4.25).fade.progress,.5);
  assert.equal(frame(4.5).fade,undefined);
  assert.deepEqual(frame(6.25).fade,{from:['devices','racks'],progress:.5});
  assert.equal(frame(6.5).fade,undefined);
  assert.deepEqual(frame(4.25),sample(playbackShots(demo),4.25));
  assert.ok(!demo.shots.some(s=>'fade' in s));
});
