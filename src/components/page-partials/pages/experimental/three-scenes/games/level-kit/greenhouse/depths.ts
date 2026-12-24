import type { Vec3 } from "../level.types";
import { Batch, randomSequence } from "./geometry";
import { DEPTH, SHAFT, STRATA, type Landmark } from "./landmarks";

const [cx, cz] = SHAFT, floor = -DEPTH, tau = Math.PI * 2;
const graphite = "#172d34", jade = "#31585a", copper = "#bf7442", bone = "#cfc7ad", rock = ["#2c3434","#353b36","#27302f"];
const around = (angle: number, radius: number, y: number): Vec3 => [cx + radius*Math.cos(angle), y, cz + radius*Math.sin(angle)];

/** What the lift passes: each stratum has a lit body and parts that glow on their own. */
export function strata(kind: Landmark) {
  const m = new Batch(), glow = new Batch();
  if (kind === "shaft") {
    const random = randomSequence(407);
    for (const sx of [-1,1]) for (const sz of [-1,1]) {
      m.tube(graphite, [cx+sx*3.6,floor,cz+sz*3.6], [cx+sx*3.6,4.2,cz+sz*3.6], .22);
    }
    // Close the last two metres behind the cabin at the lower stop.
    m.box(rock[0],cx+3.9,floor+1,cz,.5,2,7.6);
    for (const s of [-1,1]) {
      m.box(graphite,cx+3.55,floor+1.5,cz+s*2.2,.2,3,.32);
      glow.box("#ffd98a",cx+3.43,floor+1.7,cz+s*2.2,.05,1.45,.1);
    }
    for (let y = floor + 4; y < -9; y += 4) {
      for (const s of [-1,1]) {
        m.box(y % 8 ? graphite : copper, cx, y, cz+s*3.6, 7.4, .24, .24);
        m.box(graphite, cx-3.6, y, cz, .24, .24, 7.4);
      }
      // The rock face behind the platform, with a depth lamp every eight metres.
      m.box(rock[Math.abs(y) % 3], cx+3.9, y, cz, .5, 4.02, 7.6);
      if (y % 8 === 0) glow.box("#ffd98a", cx+3.6, y+1.4, cz, .1, .3, 1.6);
    }
    for (const s of [-1,1]) m.box("#59645f", cx, floor+5, cz+s*3.75, 7.4, 10, .3);
    m.box("#59645f", cx-3.75, floor+10, cz, .3, 4, 7.4);
    // The caisson keeps the lagoon out of the last ten metres. Above the water it is an open frame.
    for (const s of [-1,1]) m.box(jade, cx, -5.2, cz+s*3.8, 8, 10.4, .5);
    for (const s of [-1,1]) m.box(jade, cx+s*3.8, -5.5, cz, .5, 10.4, 7.2);
    for (const s of [-1,1]) m.box(copper, cx, .02, cz+s*3.8, 8.2, .34, .7);
    m.box(copper, cx-3.8, .02, cz, .7, .34, 7.2);
    for (const s of [-1,1]) {
      m.box(graphite, cx, 4.2, cz+s*3.6, 7.6, .26, .26);
      m.box(graphite, cx+s*3.6, 4.2, cz, .26, .26, 7.6);
    }
    glow.box("#fff0c8", cx, 4.05, cz, 1.2, .1, 1.2);
    for (let i = 0; i < 150; i++) {
      const y = floor + 12 + random() * (DEPTH - 22), a = random() * tau, r = 8.5 + random() * 15;
      // Leave the hall side open near the bottom and never crowd a stratum's own centrepiece.
      if (Object.values(STRATA).some(level => Math.abs(y - floor - level) < 4.5) && r < 17) continue;
      // Nothing hangs over the hall: its plan stays readable from above in the editor.
      if (Math.cos(a) * r < -5) continue;
      m.oval(rock[i % 3], around(a, r, y), [2.5 + random()*4.5, 1.2 + random()*2.6, 2.5 + random()*4.5]);
    }
  } else if (kind === "fossil") {
    const y = floor + STRATA.fossil;
    let before: Vec3 | undefined;
    for (let i = 0; i <= 22; i++) {
      const a = -2.3 + i * .2, spine = around(a, 12.5 - i*.06, y - 5 + i*.45);
      m.oval(bone, spine, [.95, .75, .95]);
      if (before) m.tube(bone, before, spine, .34);
      before = spine;
      if (i > 2 && i < 19) {
        // Each rib leaves the spine, arches over the shaft side and thins to a point.
        let from = spine;
        for (let k = 1; k <= 5; k++) {
          const to = around(a + .03*k, 12.5 - k*1.25, spine[1] + 5.6*Math.sin(k/5*Math.PI*.62));
          m.tube(bone, from, to, .3 - k*.045, .3 - (k+1)*.045);
          from = to;
        }
        if (i % 3 === 0) glow.oval("#7dffc0", around(a + .05, 10.4, spine[1] + 3.1), [.2, .2, .2]);
      }
    }
    const head = around(2.36, 12, y + 6.6);
    m.oval(bone, head, [2.6, 2.1, 3.4]);
    m.oval(bone, [head[0]+1.6, head[1]-1.7, head[2]+2.2], [1.4, .7, 2.6]);
    for (const s of [-1,1]) {
      m.tube(bone, [head[0]+1.2, head[1]+1.2, head[2]+s*1.2], [head[0]+2.6, head[1]+4.4, head[2]+s*2.4], .5, .06);
      glow.oval("#7dffc0", [head[0]+2.1, head[1]+.3, head[2]+s*1.1], [.42, .5, .42]);
    }
    for (let j = 0; j < 7; j++) m.tube(bone, [head[0]+1.7+j*.28, head[1]-1.2, head[2]+1+j*.3], [head[0]+1.7+j*.28, head[1]-2, head[2]+1+j*.3], .12, .03);
  } else if (kind === "hull") {
    const y = floor + STRATA.hull;
    // A buried disc: only its rim shows, tilted out of the north wall.
    for (let i = 0; i < 15; i++) {
      const a = -Math.PI/2 - 1.2 + i * .17, p = around(a, 11.5 + .5*Math.sin(i), y - 7 + i);
      const yaw = -a + Math.PI/2;
      m.box(i % 2 ? "#4d6468" : "#3c5357", ...p, 4.4, 2.3, 1.1, yaw);
      m.box(graphite, p[0], p[1]+1.2, p[2], 4.5, .12, 1.16, yaw);
      if (i % 2) glow.box("#ffb347", ...around(a, 10.9, p[1]), .9, .34, .08, yaw);
      else m.box(copper, ...around(a, 10.9, p[1]-.5), 2.6, .2, .1, yaw);
    }
    const dish = around(-Math.PI/2 + .2, 12.5, y + 9.4);
    m.tube(graphite, around(-Math.PI/2 + .2, 12, y + 6), dish, .16, .05);
    m.oval("#4d6468", dish, [1.5, .3, 1.5]);
    glow.oval("#ff5a3c", [dish[0], dish[1]+.5, dish[2]], [.22, .22, .22]);
    for (let j = 0; j < 9; j++) glow.box("#8fe8ff", ...around(-Math.PI/2 - .85 + j*.21, 11.1, y - 8.6 + j*1.05), .5, .1, .06, 0);
    m.oval(rock[1], around(-Math.PI/2, 17, y), [9, 11, 6]);
  } else if (kind === "crystals") {
    const y = floor + STRATA.crystals, random = randomSequence(88);
    for (let i = 0; i < 11; i++) {
      const a = i * 2.4 + .3, r = 8.5 + random() * 5, base = around(a, r, y - 5 + random() * 9);
      m.oval(rock[i % 3], base, [2.6, 1.6, 2.6]);
      for (let j = 0; j < 5; j++) {
        const lean = (random() - .5) * 2.2, length = 2 + random() * 4.6;
        const tip: Vec3 = [base[0] - Math.cos(a)*length*.6 + lean, base[1] + length*(.5 + random()*.5), base[2] - Math.sin(a)*length*.6 + lean*.6];
        glow.tube(["#58e6ff","#b08cff","#7ff0d0"][(i + j) % 3], base, tip, .2 + random()*.34, .03);
      }
    }
    // A black lake on the far side of the shaft, away from the hall below.
    m.box("#0e3038", cx + 16, y - 8.5, cz, 24, .2, 40);
    for (let i = 0; i < 26; i++) glow.box("#2a8fa3", cx + 5 + random()*22, y - 8.38, cz + (random()-.5)*36, 1 + random()*3, .02, .1);
  } else if (kind === "roots") {
    const y = floor + STRATA.roots, random = randomSequence(641);
    for (let i = 0; i < 10; i++) {
      const a = i * .63 + .2;
      let from = around(a, 5.4 + random() * 4, -3.6);
      for (let k = 1; k <= 6; k++) {
        const to = around(a + (random() - .5) * .5 + k*.07, 5.2 + random() * 5, -3.6 - k*1.7 - random());
        m.tube(k % 2 ? "#4a3d31" : "#54463a", from, to, .7 - k*.09, .7 - (k+1)*.09);
        from = to;
      }
      glow.oval(i % 2 ? "#d8ff8a" : "#9dff9a", [from[0], from[1] - .5, from[2]], [.3, .46, .3]);
      m.tube("#3f6e45", from, [from[0], from[1] - .3, from[2]], .05);
    }
    for (const s of [-1,1]) {
      m.tube(copper, [cx + s*5.2, y - 6, cz - 5], [cx + s*5.2, y + 6, cz - 5], .3);
      m.tube(copper, [cx + s*5.2, y + 2, cz - 5], [cx + s*8.5, y + 2, cz - 5], .3, .28);
    }
  }
  return { solid: m.build(), glow: glow.build() };
}
