// A short synthesized wooden tap, with a lower note for captures.
export function makeWoodClick(rate,capture=false){
  const wave=new Float32Array(Math.round(rate*(capture ? .103 : .078)));
  let seed=17867,lo=0;
  for(let i=0;i<wave.length;i++){
    const t=i/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const noise=seed/2147483648-1;lo+=.36*(noise-lo);
    const mode=(hz,decay)=>Math.sin(2*Math.PI*hz*t)*Math.exp(-decay*t);
    const strike=(noise-lo)*Math.exp(-430*t)*.32;
    const body=.56*mode(capture?470:590,71)+.26*mode(986,116)+.11*mode(1860,160);
    wave[i]=(body+strike)*Math.min(1,i/(rate*.00065),(wave.length-i)/(rate*.006));
  }
  return wave;
}
export function createMoveSound(initiallyOn,Audio=globalThis.AudioContext||globalThis.webkitAudioContext){
  let enabled=Boolean(initiallyOn),ctx,output,samples,unlockPending=false;
  const unlock=()=>{
    if(!enabled||!Audio)return;
    try{
      if(!ctx){
        ctx=new Audio();output=ctx.createGain();output.gain.value=.26;output.connect(ctx.destination);
        samples=[false,true].map(hit=>{const wave=makeWoodClick(ctx.sampleRate,hit);const buffer=ctx.createBuffer(1,wave.length,ctx.sampleRate);buffer.getChannelData(0).set(wave);return buffer;});
      }
      if(ctx.state==='suspended'&&!unlockPending){
        unlockPending=true;Promise.resolve(ctx.resume()).catch(()=>{}).finally(()=>{unlockPending=false;});
      }
    }catch{}
  };
  return {get enabled(){return enabled;},unlock,setEnabled(value){
    enabled=Boolean(value);
    if(output)output.gain.value=enabled ? .26 : 0;
    if(enabled)unlock();
  },play({capture=false,own=true,delay=0}={}){
    if(!enabled||!samples||ctx.state==='closed')return;
    try{
      const source=ctx.createBufferSource(),gain=ctx.createGain();
      source.buffer=samples[capture?1:0];gain.gain.value=own?1:.69;
      source.connect(gain);gain.connect(output);source.onended=()=>{source.disconnect();gain.disconnect();};
      source.start(ctx.currentTime+delay);
    }catch{}
  }};
}
