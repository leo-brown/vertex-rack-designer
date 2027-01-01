import {trafficSamples} from '../core/device-state.js';
import {annotations} from './annotations.js';
import {checkDemo,duration,playbackShots,preparePlayback,sample} from '../core/demo.js';

// A short filtered rush settles into a glassy impact. Both the preview
// and the recording use the same synthesised effect and audio clock.
function reveal(ctx,bus,at,span) {
  const length=Math.min(span,.42),start=at-length;
  if (length>.03) {
    const noise=ctx.createBuffer(1,Math.ceil(length*ctx.sampleRate),ctx.sampleRate);
    const samples=noise.getChannelData(0);
    for (let i=0;i<samples.length;i++) samples[i]=Math.random()*2-1;
    const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
    source.buffer=noise;
    filter.type='bandpass';
    filter.frequency.setValueAtTime(260,start);
    filter.frequency.exponentialRampToValueAtTime(2700,at);
    gain.gain.setValueAtTime(0,start);
    gain.gain.linearRampToValueAtTime(.19,at-.03);
    gain.gain.linearRampToValueAtTime(0,at);
    source.connect(filter).connect(gain).connect(bus);
    source.start(start);
  }
  for (const hz of [870,2110,3460]) {
    const ring=ctx.createOscillator(),amp=ctx.createGain();
    ring.frequency.value=hz;
    amp.gain.setValueAtTime(0,at);
    amp.gain.linearRampToValueAtTime(66/hz,at+.008);
    amp.gain.exponentialRampToValueAtTime(.0001,at+.72);
    ring.connect(amp).connect(bus);
    ring.start(at);
    ring.stop(at+.74);
  }
}

// decodeAudioData detaches its input, so give it a copy of cached bytes.
async function decode(ctx,track,name='voiceover') {
  const bytes=typeof track==='function' ? (await track()).slice(0) :
    (Uint8Array.fromBase64?Uint8Array.fromBase64(track):Uint8Array.from(atob(track),c=>c.charCodeAt(0))).buffer;
  try { return await ctx.decodeAudioData(bytes); }
  catch { throw Error('Cannot play this '+name+'. Try an MP3 or WAV file.'); }
}

export async function readVoice(file) {
  if (!file.size || file.size>4194304) throw Error('Choose a voiceover up to 4 MB.');
  const voice=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
  const ctx=new AudioContext();
  try {
    const {duration}=await decode(ctx,voice);
    if (duration>600) throw Error('Voiceovers can be up to 10 minutes long.');
    return {voice,seconds:Math.ceil(duration*10)/10};
  } finally { await ctx.close(); }
}

// Capture only the 16:9 picture and its caption, never editor controls.
function recording(ctx,bus,caption,title,failed) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream)
    throw Error('Video recording is unavailable in this browser. Try Chrome.');
  const mimeType=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/mp4','video/webm']
    .find(type=>MediaRecorder.isTypeSupported(type));
  if (!mimeType) throw Error('No video encoder available in this browser.');
  const audio=ctx.createMediaStreamDestination();
  bus.connect(audio);
  const out=document.createElement('canvas');
  out.width=1280;out.height=720;
  const paint=out.getContext('2d',{alpha:false});
  const stream=out.captureStream(30);
  stream.addTrack(audio.stream.getAudioTracks()[0]);
  const chunks=[];
  let recorder,download=false;
  const release=()=>stream.getTracks().forEach(track=>track.stop());
  try {
    recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:5500000});
    recorder.ondataavailable=e=>{if (e.data.size) chunks.push(e.data);};
    recorder.onerror=()=>{release();failed('Recording failed. Try a different browser.');};
    recorder.onstop=()=>{
      release();
      if (!download) return;
      if (!chunks.length) return failed('The browser returned an empty video.');
      const link=document.createElement('a');
      link.download=title.replace(/[^a-z0-9 _-]/gi,'_')+(mimeType.includes('mp4')?'.mp4':'.webm');
      link.href=URL.createObjectURL(new Blob(chunks,{type:mimeType}));
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    };
    recorder.start(1000);
  } catch (error) { release();throw error; }
  return {
    copy(canvas) {
      paint.fillStyle='#e8eff8';
      paint.fillRect(0,0,out.width,out.height);
      paint.drawImage(canvas,0,0);
      paint.drawImage(caption,0,0);
    },
    stop(save) {
      download=save;
      if (recorder.state!=='inactive') recorder.stop();
    }
  };
}

// Seek, preview and export all sample the same absolute timeline. A slow
// frame skips ahead to the audio clock instead of accumulating drift.
export function player(view,caption,update,message) {
  const overlay=annotations(caption,view);
  // Resuming playback should only need a new clock. Release the larger
  // PCM buffers when the scene closes or a different track replaces them.
  const decoded=new Map();
  function bind(links) {
    decoded.clear();
    overlay.bind(links);
  }
  function buffer(ctx,track,name) {
    if (!track) {decoded.delete(name);return null;}
    const cached=decoded.get(name);
    if (cached?.track===track) return cached.audio;
    const audio=decode(ctx,track,name).catch(error=>{
      if (decoded.get(name)?.audio===audio) decoded.delete(name);
      throw error;
    });
    decoded.set(name,{track,audio});
    return audio;
  }
  let current;
  function seek(demo,time,copy) {
    const frame=current?current.frameAt(time):sample(playbackShots(demo),time);
    // Hold still shots cheaply, but keep a traced fibre pulsing on the
    // audio clock. Seeking and replay must land on the same pulse phase.
    if (current && !copy && frame===current.frame) {
      const rate=view.animatedLights?trafficSamples:frame.trace?15:0;
      // Compare absolute ticks to avoid losing beats on a 60 Hz display.
      if (Math.floor(time*rate)===Math.floor(current.painted*rate)) return;
    }
    if (current) {current.painted=time;current.frame=frame;}
    overlay.write(frame,time);
    view.showPose(frame,copy);
  }
  function stop(save=false) {
    if (!current) return;
    const {raf,ctx,video}=current;
    current=null;
    cancelAnimationFrame(raf);
    video?.stop(save);
    ctx.close();
    view.film(false);
    update(null,false);
  }
  async function play(demo,from,exporting=false) {
    checkDemo(demo);
    stop();
    const ctx=new AudioContext(),session={ctx,frameAt:preparePlayback(demo)};
    current=session;
    view.film(true,exporting);
    update(from,true,exporting);
    try {
      const ready=ctx.resume();
      const musicTrack=demo.backingDb> -60 && demo.backing;
      if (demo.voice || musicTrack) message('Preparing audio…');
      // Show the opening frame while the audio is in flight. This also
      // warms the renderer before the first beat starts the shared clock.
      const audio=Promise.all([buffer(ctx,demo.voice,'voiceover'),buffer(ctx,musicTrack,'backing track'),ready]);
      seek(demo,from);
      // Decode before starting the shared clock. Music follows the camera
      // timeline without extending the final hold or changing voice levels.
      const [voice,music]=await audio;
      if (current!==session) return;
      message(exporting?'Recording in real time. Keep this tab visible.':'');
      const bus=ctx.createGain();
      bus.gain.value=.85;
      bus.connect(ctx.destination);
      if (exporting) session.video=recording(ctx,bus,caption,demo.title,error=>{stop();message(error);});
      const start=ctx.currentTime+.06,end=duration(demo);
      function track(buffer,output) {
        if (!buffer || from>=buffer.duration) return;
        const source=ctx.createBufferSource();
        source.buffer=buffer;
        source.connect(output);
        source.start(start,from);
      }
      track(voice,bus);
      if (music) {
        const level=ctx.createGain(),gain=10**(demo.backingDb/20);
        level.gain.setValueAtTime(gain,start);
        // A shorter recut may finish before the music's own fade.
        if (end<music.duration) {
          const stop=start+end-from;
          level.gain.setValueAtTime(gain,Math.max(start,stop-1));
          level.gain.linearRampToValueAtTime(0,stop);
        }
        level.connect(bus);
        track(music,level);
      }
      for (const shot of demo.shots.slice(1)) {
        if (shot.sound && shot.at>from) reveal(ctx,bus,start+shot.at-from,Math.min(shot.pan,shot.at-from));
      }
      function tick() {
        if (current!==session) return;
        const time=Math.min(end,from+Math.max(0,ctx.currentTime-start));
        seek(demo,time,session.video?.copy);
        update(time,true,exporting);
        if (time>=end) stop(true);
        else session.raf=requestAnimationFrame(tick);
      }
      tick();
    } catch (error) {
      if (current===session) { stop();message(error.message); }
    }
  }
  return {play,seek,stop,write:overlay.write,bind,get active(){return !!current;}};
}
