// macOS, Node 22.7+ with --experimental-transform-types. All synthesis,
// filtering and room reflections are baked into short mono cuts.
import { particles, signals } from "../src/components/page-partials/pages/experimental/three-scenes/demo-scenes/obrii/audio/interface-cues.ts";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "obrii-sound-"));
const wav = join(dir, "deck.wav");
const sr = 24000, tau = Math.PI * 2;
const { sin, cos, exp, tanh, floor } = Math;
let seed = 7739;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;

function decode(name) {
  execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@" + sr, "-c", "1",
    "outputs/obrii/audio/originals/" + name + ".mp3", wav]);
  const raw = readFileSync(wav), offset = raw.indexOf("data");
  unlinkSync(wav);
  if (offset < 0) throw Error("Missing PCM in " + name);
  return Float32Array.from({ length: raw.readUInt32LE(offset + 4) / 2 },
    (_, i) => raw.readInt16LE(offset + 8 + i * 2) / 32768);
}

function save(name, ...slices) {
  const bytes = slices.reduce((sum, clip) => sum + clip.length * 2, 0);
  const raw = Buffer.alloc(44 + bytes);
  raw.write("RIFF"); raw.writeUInt32LE(bytes + 36, 4); raw.write("WAVEfmt ", 8);
  raw.writeUInt32LE(16, 16); raw.writeUInt16LE(1, 20); raw.writeUInt16LE(1, 22);
  raw.writeUInt32LE(sr, 24); raw.writeUInt32LE(sr * 2, 28); raw.writeUInt16LE(2, 32);
  raw.writeUInt16LE(16, 34); raw.write("data", 36); raw.writeUInt32LE(bytes, 40);
  let at = 44;
  for (const slice of slices) for (const x of slice) {
    raw.writeInt16LE(Math.round(32767 * x), at);
    at += 2;
  }
  writeFileSync(wav, raw);
  execFileSync("afconvert", ["-f", "flac", "-d", "flac", wav, "public/sound/obrii/" + name + ".flac"]);
  unlinkSync(wav);
}

function sample(track, t) {
  const n = t * sr, i = floor(n);
  return i < 0 || i + 1 >= track.length ? 0 : track[i] + (track[i + 1] - track[i]) * (n - i);
}
function render(duration, f) {
  return Float32Array.from({ length: Math.round(duration * sr) }, (_, i) => f(i / sr, i));
}
function band(input, hz, q) {
  const w = tau * hz / sr, a = sin(w) / (2 * q), b = 2 * cos(w);
  let y = 0, last = 0;
  return input.map((x, i) => {
    const v = (a * (x - (input[i - 2] || 0)) + b * y - (1 - a) * last) / (1 + a);
    last = y; y = v;
    return v;
  });
}
function master(input, rms, tail = .025) {
  const clip = input.map((x, i) => x * Math.min(1, i / 60, (input.length - 1 - i) / (tail * sr)));
  const gain = rms / Math.sqrt(clip.reduce((s, x) => s + x * x, 0) / clip.length);
  return clip.map(x => .79 * tanh(x * gain / .79));
}

// Normalise individual layers before balancing them. The little scuffs between
// heel contacts in the recording are much quieter than the initial impact.
function level(clip, rms) {
  const gain = rms / Math.max(1e-7, Math.sqrt(clip.reduce((s, x) => s + x*x, 0) / clip.length));
  return clip.map(x => x * gain);
}

function lowpass(input, hz) {
  const w = tau * hz / sr, a = sin(w) / Math.SQRT2, b = cos(w);
  let y = 0, last = 0;
  return input.map((x, i) => {
    const avg = x + 2 * (input[i-1] || 0) + (input[i-2] || 0);
    const v = ((1-b) * avg * .5 + 2*b*y - (1-a)*last) / (1+a);
    last = y; y = v;
    return v;
  });
}

// Reflections from the floor and the nearest bulkheads, baked once.
function room(dry, depth) {
  const wet = dry.slice();
  for (const [ms, gain] of [[9,.18], [15,-.15], [24,.13], [37,.095], [51,-.078], [64,.058], [88,-.044], [117,.027]]) {
    const delay = Math.round(ms * sr / 1000);
    for (let i = delay; i < dry.length; i++) wet[i] += depth * gain * dry[i - delay];
  }
  return wet;
}

function footsteps() {
  const take = decode("steps");
  const contacts = [.0923,.6705,1.2033,1.7471,2.2723,2.8112,3.3521,3.871,4.3684,4.9577];
  const samples = contacts.map((start, i) => {
    // Keep the weight of the heel. Open the midrange only as the sole
    // flattens, so the loud skin snap at the front never reaches the mix.
    const length = .36;
    const roll = .05 + random() * .025;
    const speed = .78 + .20 * random();
    const raw = render(length, t => sample(take, start - .008 + t * speed));
    const heel = level(lowpass(band(raw, 138, .64), 325).map((x, j) =>
      x * (1 - exp(-j / (sr * .014))) * exp(-j / (sr * .136))), .04);
    const sole = level(band(raw, 622, .64).map((x, j) => {
      const t = j / sr;
      return x * (1 - exp(-t / .029)) ** 2 * exp(-t / .073);
    }), .012);
    const next = contacts[(i+3) % contacts.length];
    const pad = level(lowpass(band(render(length, t => t < roll ? 0 :
      sample(take, next + .012 + .84 * (t - roll)) *
        (1 - exp(-(t-roll) / .016)) ** 2 * exp(-(t-roll)/.095)), 247, .78), 418), .013);
    // A separate, very light shuffle. Vary its placement as the toes release.
    const scuff = level(band(render(length, t =>
      sample(take, start + .292 + t * .58) * exp(-(((t-roll-.012)/.032)**2))), 2150, .61), .0025);
    const touch = level(band(raw, 1240, .73).map((x,j) =>
      x * (1 - exp(-j/(.019*sr))) * exp(-j/(.041*sr))), .003);
    const toe = level(band(render(length, t =>
      sample(take, start + .214 + .72 * t) * exp(-(((t-.139-.82*roll)/.041)**2))), 1590, .51), .00085);
    const contact = lowpass(heel.map((x,j) => x + pad[j] + sole[j] + scuff[j] + touch[j] + toe[j]), 4210);
    return master(room(contact, 1.15), .044 + .014 * random(), .088);
  });
  save("steps", ...samples);
}

// Each gesture is rendered once here. In the browser the visible particle
// fronts choose which cuts to play, where to pan them and when to stop them.
function bank(spans, voices) {
  save(Object.values(spans)[0].bank, ...Object.entries(spans).map(([key, { length }]) => {
    const [level, draw] = voices[key];
    const clip = render(length, () => 0);
    function add(start, seconds, f) {
      const at = Math.round(start * sr);
      for (let i = 0; i < seconds * sr && at + i < clip.length; i++) {
        clip[at + i] += f(i / sr, i / (sr * seconds), i);
      }
    }
    // Exponential pitch bend into a resonator. The high partials die first.
    function tone(at, hz, seconds, gain, bend = 0, glide = .007, fm = 0) {
      add(at, seconds, (t, u) => {
        const p = tau * (hz * t + bend * glide * (1 - exp(-t / glide)));
        const env = gain * (1 - exp(-t * 2200)) * exp(-5.2 * u) * (1 - u);
        return env * (sin(p + fm * exp(-10 * u) * sin(p * 1.49))
          + .17 * exp(-7 * u) * sin(p * 2.006));
      });
    }
    function click(at, hz, level, seconds = .022) {
      tone(at, hz, seconds, level, hz * .18, .0014);
      tone(at, hz * .73, seconds * .46, level * .7, -hz * .15, .001);
      add(at, seconds * .4, (_, u) => level * (random() - .5) * exp(-7 * u));
    }
    // Diffuse the tails a few ms into the room without softening the attacks.
    draw({ add, tone, click });
    for (const [delay, amount] of [[.011, .13], [.027, -.084], [.041, .06]]) {
      const n = Math.round(delay * sr);
      for (let i = clip.length - 1; i >= n; i--) clip[i] += amount * clip[i - n];
    }
    return master(clip, level, Math.min(length * .17, .042));
  }));
}

// A breath of filtered air with a gathering cloud of soft, overlapping
// harmonics. The transients in the original swarm are deliberately recessed.
function projections(air, grains) {
  const bell = u => sin(Math.PI * u) ** 2;
  const noise = seconds => render(seconds, () => random() * 2 - 1);
  const wind = (seconds, hz) => level(lowpass(band(noise(seconds), hz, .65), 5400), 1);
  function wash(centre) {
    return [.042, ({ add }) => {
      const top = wind(.88, 3100), body = wind(.88, 580);
      const motes = level(lowpass(render(.88, t => sample(grains, .26 + .49*t)), 3500), 1);
      add(0, .88, (t, u, i) => {
        const weight = sin(tau * (146*t - 9*t*exp(-8*t))) + .29 * sin(tau * 219*t);
        const env = bell(u**1.6);
        return bell(u**.69)*(.48 * weight + .034 * body[i]) +
          env * (.035 * top[i] + .004 * motes[i] + .017 * body[i]);
      });
      // Long, faint high partials bloom in succession.
      for (const [j,freq] of [centre, centre*1.5, centre*2, centre*3].entries()) {
        const at = .018 + j*.128;
        add(at, .88-at, (t,u) => .021 * .82**j * bell(u**1.27) *
          sin(tau * freq * t + .19 * sin(t*20)));
      }
    }];
  }
  function cluster(start, hz) {
    return [.009, ({ add }) => {
      const scatter = render(.175, t => sample(grains, start + t * .46));
      const sparkle = level(lowpass(scatter, 3900), 1);
      add(0, .175, (_,u,i) => bell(u) * sparkle[i] * .013);
      add(0, .175, (t,u) => {
        const envelope = (1 - exp(-68*t))**2 * (1-u)**1.42;
        const ring = sin(tau * hz * t) + .31 * sin(tau * hz * 2.001 * t + .71);
        return envelope * (.14 * ring + .067 * sin(tau * hz * t * 1.009));
      });
    }];
  }
  return {
    drift: wash(879),
    haze: cluster(.34, 1318.5), sparks: cluster(.76, 2637),
    mist: cluster(1.07, 1661), glints: cluster(1.34, 1975),
    halo: [.028, ({ add }) => {
      const glint = level(render(.68, t => sample(air, .21 + t * .43)), 1);
      const wisp = wind(.68, 1600);
      add(0, .68, (t,u,i) => {
        const env = (1 - exp(-t*14)) * (1-u)**2;
        return env * (.043 * wisp[i] + .003 * glint[i] + .45 * sin(tau * t * (145 + 8 * exp(-11*t))));
      });
      for (const [j,f] of [1109, 1318.5, 1661, 1975].entries()) {
        add(0, .68, (t,u) => (.02 * .88**j) * (1-exp(-t*18)) * (1-u)**1.21 *
          sin(tau * f * t + .19 * sin(t * 12)));
      }
    }],
  };
}

function interfaces() {
  const swarm = decode("swarm"), bloom = decode("bloom");
  const dust = band(swarm, 4200, .85);
  const air = band(bloom, 1050, .64);
  bank(particles, {
    ...projections(bloom, swarm),
    // Keep the portal and UI takes reproducible across changes to projections.
    spectrum: [.071, ({ add, tone, click }) => {
      seed = 1117180497;
      click(0, 8102, .24);
      tone(.006, 1228, .135, .19, 320, .003, .85);
      tone(.041, 816, .157, .14, -91);
      tone(.065, 115, .36, .3, 155, .004);
      add(.012, .806, (t, u) => {
        const spin = tau * (11 * t + 13 * t*t);
        const p = tau * (128 * t + 25 * t*t);
        const wind = sample(air, .27 + t * .9) + .55 * sample(dust, .1 + t);
        return sin(Math.PI * u) * (.21 * sin(p) + .088 * sin(2.503 * p)
          + (.54 + .39 * sin(spin)) * (wind + .056 * sin(7 * p + sin(2 * p))));
      });
      for (let j = 0; j < 25; j++) {
        const t = .09 + .04 * j - .00053 * j*j;
        click(t, 7210 + 58 * j, .19 + .095 * random(), .032);
        tone(t, 2540 + 350 * sin(j * .43), .052, .065, 136, .002, .7);
      }
    }],
    glass: [.037, ({ tone, click }) => {
      seed = 1985723614;
      for (let i = 0; i < 9; i++) {
        const t = random() * .068;
        click(t, 7050 + 870 * random(), .19, .021);
        tone(t, 2820 + 1800 * random(), .042, .08, -450);
      }
    }],
    sweep: [.044, ({ add, tone, click }) => {
      seed = 1138030934;
      for (let k = 0; k < 7; k++) {
        click(.012 * k, 8240 - 402 * k, .35, .016);
        tone(.012 * k, 3560 - 230 * k, .023, .15, 364, .003, 2);
      }
      add(.005, .1, (t, u) => sin(Math.PI * u) ** 2 * 2.5 * sample(dust, .311 + t));
    }],
    seal: [.087, ({ add, tone, click }) => {
      seed = 1998595257;
      tone(.001, 78, .47, .65, 270, .004, .77);
      tone(.006, 162, .27, .32, 68, .006);
      tone(.003, 1810, .091, .25, 211, .003, .4);
      tone(.045, 905, .33, .14, -26, .003);
      tone(.045, 1359, .42, .061, 38, .002);
      click(.002, 6950, .39);
      click(.027, 4790, .3);
      for (let i = 0; i < 12; i++) click(.034 + .018 * i, 6720 + 125 * i, .29 * exp(-.25 * i));
      add(.011, .378, (t, u) => sin(Math.PI * u) * (1 - u) * sample(dust, 1.04 + t) * 1.03);
    }],
  });
  bank(signals, {
    tick: [.058, ({ click, tone }) => {
      seed = 1228508581;
      click(0, 6420, .4);
      tone(.002, 1650, .062, .25, 952, .002);
    }],
    ping: [.074, ({ tone, click }) => {
      click(.001, 4930, .2);
      tone(.003, 562, .117, .26, 166, .002, .51);
      tone(.021, 1405, .086, .15, -118, .003);
    }],
    close: [.065, ({ add, tone, click }) => {
      tone(.002, 102, .235, .28, 86, .003, .35);
      add(.004, .197, (t, u) => sin(Math.PI * u) * (1.47 * sample(dust, .91 - t) + 1.36 * sample(air, .81 - t)));
      for (let i = 0; i < 11; i++) {
        const at = .004 + .006 * i + .00115 * i*i;
        click(at, 8210 + sin(i * 5.6) * 892, .32 - .015 * i);
        tone(at, i % 2 ? 5520 : 4690, .028, .049, 186, .0017, .73);
      }
    }],
    confirm: [.077, ({ tone, click }) => {
      tone(0, 495, .19, .26, 275, .003, .66);
      click(.021, 5620, .15);
      tone(.074, 742, .22, .26, -52, .004);
      tone(.074, 1484, .17, .083, -69, .004);
    }],
    power: [.094, ({ add, tone, click }) => {
      tone(.002, 65, .555, .67, 361, .004, .5);
      tone(.003, 221, .18, .23, 92, .003, 1.83);
      add(.003, .561, (t, u) => {
        const p = tau * (91 * t + 36 * t*t);
        const shimmer = sin(19 * p + 1.6 * sin(3.21 * p));
        const field = .31 * sin(p + .49 * sin(p * 1.504)) + .22 * sin(p * 1.515);
        const gate = .81 + .19 * sin(tau * t * (62 - 61 * t));
        return sin(Math.PI * u) ** .67 * gate * (field + .053 * shimmer
          + .97 * sample(air, .97 - t) + .54 * sample(dust, .4 + t));
      });
      for (let i = 0; i < 29; i++) {
        const at = .028 + i * .009 + .00032 * i*i;
        click(at, 2990 + i * 174, .3 * (1 - i/33));
        tone(at, 978 + (i % 3) * 710, .024, .1, 320, .002);
      }
    }],
  });
}

function jump() {
  const push = decode("spring"), land = decode("landing");
  const air = band(render(.48, () => random() * 2 - 1), 750, .55);
  const lift = render(.48, (t, i) => {
    const skin = sample(push, t + .103);
    const swish = sample(push, t * .77 + .575);
    return skin + 2.75 * swish * sin(t * Math.PI / .48) + .115 * air[i] * t * 28 * exp(-11 * t);
  });
  const impact = render(.68, t => {
    const skin = sample(land, .301 + t);
    const flex = sin(tau * 76 * t) + .28 * sin(tau * 154 * t) + .16 * sin(tau * 263 * t);
    const deck = .132 * flex * (1 - exp(-58 * t)) * exp(-12 * t);
    return skin + deck + .31 * sample(land, .26 + .96 * t) - .115 * sample(land, .218 + t);
  });
  save("jump", master(lift, .063, .052), master(impact, .093, .08));
}

// A spring-loaded double contact in a hollow metal rail. Each half has
// a different jaw spacing, shell resonance and pressure release.
function unplug() {
  const jaws = [1, .84].map((pitch, index) => {
    const duration = index ? .42 : .24;
    const noise = render(duration, () => random() * 2 - 1);
    const teeth = band(noise, 2850 * pitch, 1.9);
    const valve = band(noise, 1860 * pitch, .83);
    const body = band(noise, 325 * pitch, 1.4);
    const air = lowpass(noise, 710);
    const dry = render(duration, (t, i) => {
      let value = 0;
      for (const [at, weight] of [[.005, .76], [.021 + .009 * index, 1], [.062, .26], [.104, .1]]) {
        const u = t - at;
        if (u < 0) continue;
        const p = tau * u * pitch;
        const shell = .19 * sin(419*p) + .14 * sin(673*p) + .21 * sin(1257*p) + .17 * sin(2466*p);
        value += weight * (1 - exp(-2600*u)) * (
          (3.1 * teeth[i] + 1.17 * valve[i]) * exp(-276*u) + shell * exp(-49*u)
          + (index ? 1 : .32) * (2.4 * body[i] + .57 * sin((106 + 67 * exp(-59*u))*p)) * exp(-33*u));
      }
      const u = Math.max(0, t - .022);
      const hiss = (index ? 1.46 : .35) * valve[i] * (1 - exp(-62*u)) * exp(-9*u);
      const whip = (air[i] + .53 * body[i]) * sin(Math.PI * u / duration) ** 1.4 * exp(-3.8*u);
      const spring = sin(tau * (1810 + 1304*exp(-8*u)) * u * pitch) * (1 - exp(-92*u)) * exp(-26*u);
      return value + hiss + .11 * spring + (index ? 2.6 : 1.38) * whip;
    });
    return master(room(dry, .96), index ? .084 : .061, .064);
  });
  save("unplug", ...jaws);
}

try {
  interfaces();
  seed = 1218398116; // Keep the jump foley independent of particle generation.
  jump();
  seed = 298027;
  footsteps();
  seed = 59117;
  unplug();
} finally {
  rmSync(wav, { force: true });
  rmdirSync(dir);
}
