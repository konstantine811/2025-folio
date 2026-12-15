// Offline master for the little service robot. Run on macOS with
// node scripts/obrii-pik-motion.mjs. No synthesis runs on the render thread.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const rate = 16000, tau = 2 * Math.PI;
const { exp, sin, cos, tanh, round } = Math;
const dir = mkdtempSync(join(tmpdir(),"pik-motion-"));
const pcm = join(dir,"audio.wav");
const sounds = "public/sound/obrii/";
let seed = 317;
const noise = () => (seed = seed*16807 % 2147483647) / 1073741824 - 1;

function decode(path) {
  execFileSync("afconvert", ["-f","WAVE","-d","LEI16@"+rate,"-c","1",path,pcm]);
  const wav = readFileSync(pcm), data = wav.indexOf("data");
  if (data < 0) throw Error("Missing PCM samples");
  return Float32Array.from({length:wav.readUInt32LE(data+4)/2}, (_,i) => wav.readInt16LE(data+8+i*2)/32768);
}
function save(name, audio) {
  const wav = Buffer.alloc(44+audio.length*2);
  wav.write("RIFF"); wav.writeUInt32LE(wav.length-8,4); wav.write("WAVEfmt ",8);
  wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(rate,24); wav.writeUInt32LE(rate*2,28); wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34); wav.write("data",36); wav.writeUInt32LE(audio.length*2,40);
  audio.forEach((x,i) => wav.writeInt16LE(round(x*32767),44+i*2));
  writeFileSync(pcm,wav);
  execFileSync("afconvert", ["-f","flac","-d","flac",pcm,sounds+name+".flac"]);
}
function normal(samples, level) {
  const rms = Math.sqrt(samples.reduce((s,x) => s+x*x,0)/samples.length);
  return samples.map(x => x*level/rms);
}
function band(samples, hz, q) {
  const w = tau*hz/rate, a = sin(w)/(2*q), c = 2*cos(w);
  let y1=0, y2=0;
  return samples.map((v,i) => {
    const y = (a*(v-(samples[i-2] || 0))+c*y1-(1-a)*y2)/(1+a);
    y2=y1; y1=y;
    return y;
  });
}

// The same deck responds to a much lighter load. Keep just the low, short
// panel vibration from each recording. Add the carbon pad and latch on top.
function feet(deck) {
  const steps = new Float32Array(rate);
  for (const [slot,take] of [0,3,6,7,9].entries()) {
    const n = steps.length/5;
    const cut = Math.round((take*.36+.012)*rate);
    const pad = normal(band(deck.subarray(cut,cut+round(rate*.3)),170,.72),.13);
    const strike = new Float32Array(n);
    const pitch = 1+.094*noise(), click = .021+.009*noise();
    const angle = .86 + noise()*.22;
    for (let i=0;i<n;i++) {
      const t=i/rate;
      const spring = (1-exp(-t*1050))*exp(-t*48);
      const frame = .068*sin(tau*(205*t+.28*(1-exp(-t*85)))) + .038*sin(tau*468*pitch*t);
      strike[i]=spring*frame + .34*pad[Math.floor(i*1.43)]*exp(-t*23);
    }
    // A close pair of impacts and a quieter pawl return. Inharmonic modes
    // decay at different rates so the contact reads as metal through rubber.
    for (const [delay,volume] of [[.001,angle],[click,.42],[click*2.4,.17]]) {
      const start=round(delay*rate), detune=pitch+.024*noise();
      for(let i=start;i<n;i++){
        const t=(i-start)/rate;
        const hit=.24*noise()*exp(-t*391) + (.071*sin(tau*878*detune*t)+.04*sin(tau*1483*t))*exp(-t*166)
          + .036*sin(tau*2337*detune*t)*exp(-t*97) + .053*sin(tau*3970*t)*exp(-t*162);
        strike[i]+=volume*hit*(1-exp(-t*6500));
      }
    }
    const grit=band(Float32Array.from(strike,noise),1950,1.8);
    // The ankle winds out of the plant. The two small pinions lose speed
    // as they take up the slack, well before the next impact.
    const wind=.5 + .21*noise();
    const wet=strike.map((x,i) => {
      const t=i/rate;
      const hiss=.085*grit[i]*(1-exp(-t*141))*exp(-t*32);
      const k=Math.max(0,t-click*.85);
      const gear=tau*(852*k+wind*11*(1-exp(-k*58)))*pitch;
      const retract=(sin(gear+.49*sin(gear/5))+.55*sin(gear*2)+3.6*grit[i])*
        .065*(1-exp(-k*65))*exp(-k*21);
      return Math.min(1,t*1300,(n-1-i)/280)*tanh(3.2*(x+hiss+retract+.17*(strike[i-411]||0)-.1*(strike[i-677]||0)));
    });
    steps.set(normal(wet,.053+.006*noise()),slot*n);
  }
  return steps;
}

function motor(rotor) {
  const extra=rate*.12;
  const bed=rotor.subarray(rate,rate*2+extra);
  const bearings=normal(band(bed,1350,1.9),.064);
  const gears=normal(band(bed,2720,3.2),.041);
  const motor=bed.map((_,i) => {
    const t=i/rate, shaft=tau*53*t+.092*sin(tau*2*t)+.035*sin(tau*7*t);
    const vibration=.024*sin(shaft*4)+.055*sin(shaft*13+.47*sin(shaft))+.05*sin(shaft*22);
    return (bearings[i]+gears[i]+vibration)*(.83+.17*sin(shaft*3))+.021*sin(shaft*7);
  });
  // Crossfade the noisy bearings. Each shaft harmonic completes whole turns.
  const loop=motor.slice(0,rate);
  for(let i=0;i<extra;i++) {
    const blend=.5+.5*cos(Math.PI*i/extra);
    loop[i]+=blend*(motor[i+rate]-loop[i]);
  }
  return normal(loop,.064);
}

try {
  save("pik-steps",feet(decode(sounds+"steps.flac")));
  save("pik-servo",motor(decode("outputs/obrii/audio/originals/rotor.mp3")));
} finally {
  rmSync(dir,{recursive:true,force:true});
}
