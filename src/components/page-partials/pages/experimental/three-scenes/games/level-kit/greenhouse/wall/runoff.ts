import { randomSequence } from "../geometry";

// Shared by the dampness mask and the moving beads. Metres, measured from
// the threshold centre. The lid joint sheds water down two uneven patches.
const rand = randomSequence(9217);
export const channels = Array.from({length: 62}, (_,i) => {
  const right = i % 3 !== 0;
  const x = right ? 2.76 + (rand()+rand()-1)*1.08 : -4.05 + (rand()+rand()-1)*.63;
  const phase = rand()*32;
  return {
    x, phase, top: 4.12 - rand()*.18, period: 3.8 + rand()*5.1,
    width: .004 + rand()*.012,
    at(y: number) {
      return x + Math.sin(y*5+phase)*.012 + Math.sin(y*13+phase)*.004 + Math.sin(y*31+x)*.002;
    }
  };
});

export function bead(i: number, seconds: number) {
  const path = channels[i];
  const age = (seconds/path.period + path.phase) % 1;
  // Slows around surface imperfections without reversing direction.
  const distance = age - Math.sin(age*Math.PI*10)/38;
  const y = path.top - distance*(path.top-.08);
  return {x:path.at(y), y, age};
}

export const drips = [2.31, 2.356, 2.42, 2.57, 2.62, 2.72, -4.07, -3.96];
export const outletY = 3.82;
const flight = Math.sqrt(2*outletY/9.81);
export function fallingDrop(i: number, seconds: number) {
  const period = 1.62 + (i*1.721)%1.12;
  const t = (seconds+i*.797)%period;
  return {x:drips[i], z:.316+i%3*.045, y:Math.max(0, outletY-4.905*t*t), impact:t-flight};
}
