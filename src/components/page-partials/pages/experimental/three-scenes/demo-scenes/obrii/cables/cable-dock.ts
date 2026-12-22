import { CatmullRomCurve3, Color, Float32BufferAttribute, LatheGeometry, MathUtils, Vector2, Vector3 } from "three";
import type { RopePoint } from "../../sci-fi/character/cables/cable-rope-state";
import { EXIT_LENGTH } from "../../sci-fi/character/cables/cable-socket";
import { dockPorts } from "../deck/deck-layout";
import { LIFT, type Journey } from "../tour/journey";

// Each latch frees two adjacent leads. The outside pair goes first, alternating
// sides through the first stride. Read the actual position, never queued scroll.
// In play the walk is not scrolled: `progressOf` gives the tour progress the
// pilot's actual rise and travel from the chair correspond to.
export function createCableDock(trip: Journey, progressOf: () => number = () => trip.progress) {
  const leads = dockPorts.map(({ port, mount, side, lane }) => {
    const latch = (lane < 2 ? 2 : 0) + (side < 0 ? 1 : 0);
    const at = LIFT + [.36, .445, .58, .685][latch];
    return {
      port: new Vector3(...port), axis: new Vector3(...mount).sub(new Vector3(...port)).normalize(),
      origin: new Vector3(), side, lane, latch, at,
      locked: false, armed: true, progress: NaN, catchUp: 1, elapsed: Infinity,
      spacing: 0, length: 0, recoil: 0, path: null as RopePoint[] | null,
    };
  });
  // Only used while tethered. Sample by distance so the free solver inherits
  // uniformly spaced particles and the actual pose of the animated helmet.
  const arc = new CatmullRomCurve3(Array.from({ length: 7 }, () => new Vector3()));
  arc.arcLengthDivisions = 52;
  const sample = new Vector3();
  const dock = { leads, tether, revision: 0 };

  function tether(i: number, points: RopePoint[], reset: boolean, delta: number, length: number) {
    const lead = leads[i];
    const { at, lane, side, port } = lead;
    const progress = progressOf();
    const step = progress - lead.progress;
    const cut = reset || !Number.isFinite(step) || Math.abs(step) > .1;
    const dt = Math.min(delta, .08);
    lead.progress = progress;
    if (progress <= LIFT) lead.armed = true;

    // Give a trackpad reversal a little travel before picking the plug back up.
    if (progress < at - (lead.locked || cut ? 0 : .09)) {
      if (lead.locked && lead.catchUp === 1 && !cut && step === 0 && lead.origin.equals(points[0].current)) return lead;
      dock.revision++;
      lead.path = points;
      if (!lead.locked) lead.catchUp = 0;
      lead.locked = true;
      lead.elapsed = Infinity;
      // When scrolling back, reel in the loose tail instead of teleporting it.
      const before = lead.catchUp;
      lead.catchUp = cut ? 1 : Math.min(1, before + dt / .29);
      const pull = lead.catchUp === 1 ? 1 : 1 - ((1 - lead.catchUp) / (1 - before)) ** 2;
      const [root, exit, bend, sweep, shoulder, collar, end] = arc.points;
      root.copy(points[0].current);
      lead.origin.copy(root);
      const tension = MathUtils.smoothstep(progress, LIFT - .76, at);
      const slack = 1 - tension;
      // The middle pair rises almost vertically. Extra slack in the outboard
      // leads forms a fan behind the shoulders, clear of the chair back.
      exit.set(root.x + side * (.034 + .037 * lane), root.y + .026 - .018 * lane * slack, root.z + .21);
      bend.lerpVectors(root, port, .32);
      bend.x += side * slack * (.036 + .088 * lane);
      bend.y -= .11 + slack * (.088 + .092 * lane);
      bend.z += .14;
      sweep.lerpVectors(root, port, .66);
      sweep.x += side * slack * (.045 + .128 * lane);
      sweep.y -= .14 + slack * (.022 + .048 * lane);
      sweep.z += .15 * slack;
      shoulder.lerpVectors(sweep,port,.54);
      shoulder.y -= .055;
      shoulder.x += side * slack * (.007 + .019 * lane);
      collar.copy(port).addScaledVector(lead.axis, -.126);
      end.copy(port);
      arc.updateArcLengths();
      const metres = arc.getLength();
      lead.spacing = (metres - EXIT_LENGTH) / (points.length - 2);
      for (let j = 1; j < points.length; j++) {
        const d = EXIT_LENGTH + (j - 1) * lead.spacing;
        const p = points[j];
        if (j === points.length - 1) sample.copy(port);
        else arc.getPointAt(d / metres, sample);
        if (pull === 1) p.current.copy(sample);
        else p.current.lerp(sample, pull);
        p.previous.copy(p.current);
      }
      return lead;
    }

    if (lead.locked && !reset) {
      lead.elapsed = 0;
      // The latch lets go straight down: no sideways or backward throw, so the
      // leads drop under the helmet instead of fanning out across the deck.
      for (let j = 1; j < points.length; j++) {
        const impulse = MathUtils.smoothstep(j / (points.length - 1), .48, 1) * Math.min(dt, 1/30);
        points[j].previous.y += (3.35 + .23 * lane) * impulse;
      }
      if (!cut && lead.armed && lane % 2 === 0) trip.audio?.unplug(side, lead.latch);
    }
    if (lead.locked) dock.revision++;
    lead.path = null;
    lead.locked = false;
    lead.armed = false;
    if (reset) lead.elapsed = Infinity;
    if (lead.elapsed >= 1.1) return;
    // Feed out the reserve as the leads drop. Imposing the full loose length
    // on the first frame would buckle every link at once; feeding it slowly
    // held the cable up, as if it floated down.
    lead.elapsed += dt;
    lead.recoil = 1 - MathUtils.smoothstep(lead.elapsed, .35, .95);
    lead.length = MathUtils.lerp(lead.spacing, length, MathUtils.smoothstep(lead.elapsed, .2, .85));
    return lead;
  }
  return dock;
}

export type CableDock = ReturnType<typeof createCableDock>;

export function plugGeometry() {
  const bands = [
    [15,-97,0x1c2023], [22,-81,0x484e50], [22,-69,0x212326], [27,-66,0xa5a197],
    [27,-47,0x5d605c], [26,-44,0xe19a53], [26,-32,0xffbb68], [23,-30,0x34373a],
    [20,-28,0x212426], [20,-3,0xb0aca0], [17,0,0xd2cbbb], [0,0,0x242628],
  ];
  const geometry = new LatheGeometry(bands.map(([r,y]) => new Vector2(r*.001,y*.001)), 8);
  const colors = bands.flatMap(([, , color]) => new Color(color).toArray());
  geometry.setAttribute("color", new Float32BufferAttribute(Array(9).fill(colors).flat(), 3));
  return geometry;
}
