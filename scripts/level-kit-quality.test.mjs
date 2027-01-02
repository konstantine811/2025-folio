// node --experimental-transform-types scripts/level-kit-quality.test.mjs
import assert from "node:assert/strict";
import { FrameWatch } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/render-quality.ts";

/** Plays `seconds` of a device that needs `cost[rung]` ms for a frame on a screen of `hz`. */
const play = (watch, cost, hz, seconds) => {
  const rungs = [watch.rung];
  for (let i = 0; i < seconds; i++) {
    const rung = watch.second(Math.max(1000 / hz, cost[watch.rung]));
    if (rung !== undefined) rungs.push(rung);
  }
  return rungs;
};
{
  const fast = new FrameWatch(0);
  assert.deepEqual(play(fast, [7, 6, 5, 5, 4], 120, 60), [0], "gives nothing up at 120");
  const near = new FrameWatch(0), way = play(near, [10.5, 8, 7, 6, 5], 120, 200);
  assert.equal(near.rung, 1, "gives up a few pixels for 120");
  assert(way.length <= 6, "swings for ever: " + way);
  const heavy = new FrameWatch(0);
  play(heavy, [14, 12.5, 11, 10, 7], 120, 200);
  assert.equal(heavy.rung, 2, "120 is out of reach: as sharp as 1.5, and no worse shadows");
}
{
  const sixty = new FrameWatch(0);
  assert.deepEqual(play(sixty, [15, 14, 13, 12, 9], 60, 60), [0], "a screen of 60 Hz asks for 60");
  const weak = new FrameWatch(0);
  play(weak, [30, 27, 24, 17, 12], 60, 200);
  assert.equal(weak.rung, 3);
  const phone = new FrameWatch(3);
  play(phone, [60, 50, 45, 40, 25], 60, 30);
  assert.equal(phone.rung, 4);
}
console.log("PASS quality ladder at 60 and 120 Hz");
