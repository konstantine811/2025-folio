import type { Vec3 } from "../level.types";
import { lowerStation } from "./freight-lift";
import { Batch, randomSequence } from "./geometry";
import { DEPTH, SHAFT, STRATA, type Landmark } from "./landmarks";

const [cx, cz] = SHAFT, floor = -DEPTH;
const graphite = "#172d34", jade = "#31585a", copper = "#bf7442", bone = "#a8a28a";
const around = (angle: number, radius: number, y: number): Vec3 => [cx + radius*Math.cos(angle), y, cz + radius*Math.sin(angle)];

/** What the lift passes: each stratum has a lit body and parts that glow on their own. */
export function strata(kind: Landmark) {
  const m = new Batch(), glow = new Batch();
  if (kind === "shaft") {
    for (const sx of [-1,1]) for (const sz of [-1,1]) {
      m.tube(graphite, [cx+sx*3.6,floor,cz+sz*3.6], [cx+sx*3.6,4.2,cz+sz*3.6], .095);
    }
    lowerStation(m,glow,cx,floor,cz);
    // Exposed guide cables replace the close horizontal bracing above the landing.
    for(const s of [-1,1]) {
      for(const x of [-2.9,2.9]) {
        m.tube("#252520",[cx+x,floor+6.45,cz+s*3.13],[cx+x,4.2,cz+s*3.13],.044);
        for(let y=floor+9;y<-8;y+=9) {
          m.box(graphite,cx+x,y,cz+s*3.45,.17,.47,.69);
          m.box("#615039",cx+x,y,cz+s*3.14,.24,.18,.12);
        }
      }
    }
    m.box("#59645f", cx-3.75, floor+9, cz, .3, 2, 7.4);
    // The caisson keeps the lagoon out of the last ten metres. Above the water it is an open frame.
    for (const s of [-1,1]) m.box(jade, cx, -5.2, cz+s*3.8, 8, 10.4, .5);
    for (const s of [-1,1]) m.box(jade, cx+s*3.8, -5.5, cz, .5, 10.4, 7.2);
    for (const s of [-1,1]) m.box(copper, cx, .02, cz+s*3.8, 8.2, .34, .7);
    m.box(copper, cx-3.8, .02, cz, .7, .34, 7.2);
    for (const s of [-1,1]) {
      m.box(graphite, cx, 4.2, cz+s*3.6, 7.6, .26, .26);
      m.box(graphite, cx+s*3.6, 4.2, cz, .26, .26, 7.6);
    }
    glow.box("#fff0c8", cx+3.45, 4.05, cz, .15, .1, 1.2);
  } else if (kind === "fossil") {
    const y = floor + STRATA.fossil;
    let before: Vec3 | undefined;
    // It lies along the south wall of the gorge, ribs towards the car.
    const wall = (i: number, off: number, h: number): Vec3 => [cx - 21 + i*1.75, h, cz + 14.6 - 2.4*Math.sin(i/22*Math.PI) - off];
    for (let i = 0; i <= 22; i++) {
      const spine = wall(i, 0, y - 5 + i*.45);
      m.oval(bone, spine, [.95, .75, .95]);
      if (before) m.tube(bone, before, spine, .34);
      before = spine;
      if (i > 2 && i < 19) {
        // Each rib leaves the spine, arches over the shaft side and thins to a point.
        let from = spine;
        for (let k = 1; k <= 5; k++) {
          const to = wall(i + .16*k, k*1.15, spine[1] + 5.6*Math.sin(k/5*Math.PI*.62));
          m.tube(bone, from, to, .3 - k*.045, .3 - (k+1)*.045);
          from = to;
        }
        if (i % 3 === 0) glow.oval("#86a893", wall(i + .2, 2, spine[1] + 3.1), [.13, .13, .13]);
      }
    }
    const head = wall(23, .8, y + 5.6), at = (x: number, h: number, z: number): Vec3 => [head[0]+x, head[1]+h, head[2]+z];
    m.oval(bone, head, [1.9, 1.35, 1.5], [0, 1, 0]);
    m.tube(bone, at(.6, .1, 0), at(5.6, -1.1, -1.5), 1.12, .42);
    m.tube(bone, at(-.2, -1.1, 0), at(4.9, -3.1, -1.4), .5, .24);
    for (const s of [-1,1]) {
      m.oval("#141512", at(1.5, .5, s*.98 - .3), [.44, .27, .2], [0, 1, 0]);
      const bend = at(-2.4, 2.1, s*1.5);
      m.tube(bone, at(-.4, .8, s*.8), bend, .42, .27);
      m.tube(bone, bend, at(-3.1, 4.3, s*1.9), .27, .04);
      for (let j = 0; j < 7; j++) {
        const x = 1.9 + j*.5, z = -.27*x + s*(.78 - j*.07);
        m.tube(bone, at(x, -.6 - x*.13, z), at(x + .1, -1.35 - x*.13, z), .12, .02);
      }
    }
  } else if (kind === "hull") {
    const y = floor + STRATA.hull;
    // A saucer stuck in the north wall: a third of the disc stands out of the rock.
    const rim = (a: number, r: number, h: number): Vec3 => [cx + r*Math.cos(a), y - 3 + r*Math.cos(a)*.34 + h, cz - 25 + r*Math.sin(a)];
    const tilt: Vec3 = [-.34, 1, 0];
    m.oval("#3c5357", rim(0, 0, .5), [11.4, 2.3, 11.4], tilt);
    m.oval("#4d6468", rim(0, 0, 1.6), [6.4, 3, 6.4], tilt);
    for (let i = 0; i < 24; i++) {
      const a = .3 + i*.108, b = a + .108;
      m.tube(i % 5 === 3 ? copper : "#4d6468", rim(a, 12, 0), rim(b, 12, 0), .62);
      m.tube(graphite, rim(a, 12.35, .5), rim(b, 12.35, .5), .12);
      if (i % 3) m.tube(graphite, rim(a, 11.6, .5), rim(a, 6.2, 2.4), .07);
      if (i % 4 === 1) glow.oval("#ffb347", rim(a, 12.5, .1), [.34, .16, .2]);
      if (i % 4 === 3) glow.oval("#8fe8ff", rim(a, 7.3, 3.1), [.18, .1, .14]);
    }
    const dish = rim(1.2, 8.4, 5.4);
    m.tube(graphite, rim(1.2, 8, 1.6), dish, .16, .05);
    m.oval("#4d6468", dish, [1.5, .3, 1.5]);
    glow.oval("#ff5a3c", [dish[0], dish[1]+.5, dish[2]], [.2, .2, .2]);
  } else if (kind === "crystals") {
    const y = floor + STRATA.crystals, random = randomSequence(88);
    for (let i = 0; i < 11; i++) {
      // Straight out of the rock of the two walls. The length of the gorge stays open.
      const side = i % 2 ? 1 : -1, base: Vec3 = [cx - 15 + i*3, y - 5 + random() * 6, cz + side*(17.6 + random())];
      for (let j = 0; j < 5; j++) {
        const lean = (random() - .5) * 2.2, length = 3.6 + random() * 5;
        const tip: Vec3 = [base[0] + lean, base[1] + length*(.5 + random()*.5), base[2] - side*length*.7 + lean*.3];
        glow.tube(["#5f8583","#74809a","#7d9c8c"][(i + j) % 3], base, tip, .12 + random()*.22, .02);
      }
    }
  } else if (kind === "roots") {
    const y = floor + STRATA.roots, random = randomSequence(641);
    // Roots feel their way down from the garden and fork as they thin.
    const grow = (at: Vec3, a: number, thick: number, left: number) => {
      let from = at, turn = (random() - .5) * .3, swell = thick;
      for (let k = 0; k < left; k++) {
        turn += (random() - .5) * .34 - turn * .22;
        a += turn * .16;
        const r = Math.hypot(from[0] - cx, from[2] - cz) + (random() - .42) * .5;
        const to = around(a, Math.max(5.6, r), from[1] - .5 - random() * .5), next = Math.max(.02, swell - thick / left);
        m.tube(k % 2 ? "#4a3d31" : "#54463a", from, to, swell, next);
        if (thick > .2 && k > 3 && k % 4 === 0) grow(to, a, next * .55, Math.round(left * .45));
        from = to; swell = next;
      }
      if (thick > .2) glow.oval(random() < .5 ? "#a9c07c" : "#8fb58c", from, [.07, .11, .07]);
    };
    for (let i = 0; i < 12; i++) grow(around(i * .53 + .2, 6 + random() * 5, -5), i * .53 + .2, .26 + random() * .26, 15 + Math.floor(random() * 9));
    for (const s of [-1,1]) {
      m.tube(copper, [cx + s*5.2, y - 6, cz - 5], [cx + s*5.2, y + 6, cz - 5], .3);
      m.tube(copper, [cx + s*5.2, y + 2, cz - 5], [cx + s*8.5, y + 2, cz - 5], .3, .28);
    }
  }
  return { solid: m.build(kind === "fossil" || kind === "roots" || kind === "hull"), glow: glow.build() };
}
