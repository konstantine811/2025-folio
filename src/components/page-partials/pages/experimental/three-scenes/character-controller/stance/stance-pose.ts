import { MathUtils, Quaternion, Vector3, type AnimationClip, type Group, type Interpolant, type Object3D } from "three";
import { adaptMixamoClip } from "../character-animation/adapt-mixamo-clip";
import { rotateBoneWorld, setBoneWorldQuaternion, placeElbow } from "../character-animation/ik-utils";
import type { Stance } from "./stance";

const own = (file: string) => encodeURI(`/3d-models/animations-pack/Crawl/${file}.fbx`);
const pack = (file: string) => encodeURI(`/3d-models/animations-pack/rifle/Pro Rifle Pack/${file}.fbx`);

const CLIPS = {
  /** Between the postures. The last one is recorded getting up and also plays backwards. */
  down: own("Rifle Stand To Kneel"), rise: own("Rifle Kneel To Stand"), lie: own("Rifle Prone To Kneel"),
  kneel: pack("idle crouching"), kneelAim: pack("idle crouching aiming"), kneelFire: own("Crouch Rapid Fire"),
  prone: own("Prone Idle"), proneFire: own("Prone Firing Rifle"), crawl: own("Low Crawl"), crawlBack: own("Crawl Backwards In Prone"),
  /** Counter-clockwise from forward, 45° apart. */
  walk0: pack("walk crouching forward"), walk1: pack("walk crouching forward left"), walk2: pack("walk crouching left"),
  walk3: pack("walk crouching backward left"), walk4: pack("walk crouching backward"), walk5: pack("walk crouching backward right"),
  walk6: pack("walk crouching right"), walk7: pack("walk crouching forward right"),
} as const;
type Name = keyof typeof CLIPS;
const NAMES = Object.keys(CLIPS) as Name[];
export const STANCE_URLS = NAMES.map(name => CLIPS[name]);
const WALK = Array.from({ length: 8 }, (_, i) => ("walk" + i) as Name);

/** Metres per loop on the actor, whose hips are 1.03 m up. */
const WALK_TRAVEL = 2.02, CRAWL_TRAVEL = 1.47, BACK_TRAVEL = .41, ACTOR_HIPS = 1.03;
/** Frames of an arm over the crawl backwards, and its joints above the ground when it lies there. */
const BACK_KEYS = 16, WRIST = .055, ELBOW = .075;
/** Empty hands on the ground: when the crawl has that palm down (share of the loop),
 * and where the wrist rests, metres on the actor to the side and ahead of the hips. */
const RESTING = [
  { side: "Left", palm: .17, x: .13, z: .8, out: 1 },
  { side: "Right", palm: .68, x: -.13, z: .72, out: -1 },
];

const { smoothstep, clamp } = MathUtils;
const UP = new Vector3(0, 1, 0);
const q = new Quaternion(), rest = new Quaternion(), sum = new Quaternion(), v = new Vector3(), at = new Vector3(), axis = new Vector3();
const isSpine = (bone: string) => /(spine|neck|head)/i.test(bone);
const isArm = (bone: string) => /(shoulder|arm|hand)/i.test(bone);

type State = { aiming: boolean; firing: boolean; /** The hands hold a gun. */ armed: number };
const evaluate = (s: Interpolant, t: number) => s.evaluate(t) as unknown as number[];

/** The low postures on one character. Lies over locomotion and the carried
 * rifle, under fire, reload and the hands on the weapon. */
export function buildStancePose(root: Object3D, sources: Group[], stance: Stance) {
  let hips: Object3D | undefined;
  root.traverse(o => { if (!hips && /hips$/i.test(o.name)) hips = o; });
  if (!hips) return;
  const pelvis: Object3D = hips;
  let asset: Object3D = hips;
  while (asset.parent && asset.parent !== root) asset = asset.parent;
  const height = hips.position.length();
  const clips = {} as Record<Name, AnimationClip>;
  const samples = {} as Record<Name, Map<string, Interpolant>>;
  NAMES.forEach((name, i) => {
    let rest = 0;
    sources[i].traverse(o => { if (!rest && /hips$/i.test(o.name)) rest = o.position.length(); });
    const clip = clips[name] = adaptMixamoClip({ source: sources[i], target: asset, name: "LOW_" + name, skipMissingBones: true, translationScale: height / rest });
    samples[name] = new Map(clip.tracks.map(t => [t.name, (t as unknown as { createInterpolant(): Interpolant }).createInterpolant()]));
  });

  /** "Prone Idle" aims a rifle and the crawl backwards drags one. Without it, the
   * forearms and palms go on the ground: the turns of each arm bone over the loop. */
  const resting = { prone: new Map<string, Quaternion[]>(), crawlBack: new Map<string, Quaternion[]>() };
  {
    const bones: [Object3D, Vector3, Quaternion][] = [];
    root.traverse(o => { if (samples.prone.has(o.name + ".quaternion")) bones.push([o, o.position.clone(), o.quaternion.clone()]); });
    const show = (name: Name, share: number) => {
      const t = share * clips[name].duration;
      for (const [bone] of bones) {
        const s = samples[name].get(bone.name + ".quaternion");
        if (s) bone.quaternion.fromArray(evaluate(s, t));
      }
      const s = samples[name].get(pelvis.name + ".position");
      if (s) pelvis.position.fromArray(evaluate(s, t));
      root.updateMatrixWorld(true);
    };
    for (const { side, palm, x, z, out } of RESTING) {
      const of = (end: string) => bones.find(([b]) => b.name.endsWith(side + end))?.[0];
      const arm = of("Arm"), elbow = of("ForeArm"), hand = of("Hand");
      if (!arm || !elbow || !hand) continue;
      show("crawl", palm);
      const flat = hand.getWorldQuaternion(new Quaternion());
      const fingers = bones.flatMap(([b]) => b !== hand && b.name.includes(side + "Hand") ? [{ name: b.name, turns: [b.quaternion.clone()] }] : []);
      const unit = height * pelvis.parent!.getWorldScale(v).y / ACTOR_HIPS, floor = root.getWorldPosition(v).y;
      root.getWorldQuaternion(q);
      const goal = new Vector3(), wrist = new Vector3(), joint = new Vector3();
      const reach = (upper: number, lower: number, pole?: Vector3) => {
        placeElbow(arm, elbow, hand, upper, lower, wrist.copy(goal), pole);
        return elbow.getWorldPosition(joint).y;
      };
      const lay = (name: keyof typeof resting) => {
        hand.getWorldPosition(v).sub(joint).normalize();
        rotateBoneWorld(elbow, sum.setFromUnitVectors(v, wrist.sub(joint).normalize()));
        setBoneWorldQuaternion(hand, flat);
        for (const bone of [arm, elbow, hand]) {
          const turns = resting[name].get(bone.name) ?? [];
          turns.push(bone.quaternion.clone());
          resting[name].set(bone.name, turns);
        }
      };
      show("prone", 0);
      const upper = arm.getWorldPosition(v).distanceTo(elbow.getWorldPosition(joint)), lower = joint.distanceTo(hand.getWorldPosition(wrist));
      goal.set(x, 0, z).multiplyScalar(unit).applyQuaternion(q).add(pelvis.getWorldPosition(v)).setY(floor + WRIST * unit);
      // Lower the elbow around the line from shoulder to wrist until it touches down.
      for (let tilt = 1; tilt > -1.5; tilt -= .05)
        if (reach(upper, lower, axis.set(out * Math.cos(tilt), Math.sin(tilt), 0).applyQuaternion(q)) < floor + ELBOW * unit) break;
      lay("prone");
      // Moving, the arm keeps its path and its steps, only lower.
      const path = Array.from({ length: BACK_KEYS }, (_, i) => { show("crawlBack", i / BACK_KEYS); return hand.getWorldPosition(new Vector3()); });
      const lift = Math.min(...path.map(at => at.y)) - floor - WRIST * unit;
      path.forEach((at, i) => { show("crawlBack", i / BACK_KEYS); goal.copy(at).y -= lift; reach(upper, lower); lay("crawlBack"); });
      for (const map of Object.values(resting)) for (const { name, turns } of fingers) map.set(name, turns);
    }
    for (const [bone, position, turn] of bones) { bone.position.copy(position); bone.quaternion.copy(turn); }
    root.updateMatrixWorld(true);
  }

  const along = (turns: Quaternion[], share: number) => {
    const at = share * turns.length, i = Math.floor(at);
    return rest.copy(turns[i % turns.length]).slerp(turns[(i + 1) % turns.length], at - i);
  };
  const weights = Object.fromEntries(NAMES.map(n => [n, 0])) as Record<Name, number>;
  const times = { ...weights };
  const move = new Vector3(), last = new Vector3(NaN, NaN, NaN);
  const state = { weight: 0, crawl: 0, lying: 0, aim: 0, fire: 0, moving: 0, step: 0, creep: 0, back: 0, torch: 0, up: 0, clock: 0, before: 0 };

  return {
    /** Share of the whole layer, of the crawl and of the lying posture. */
    state,
    update(dt: number, { aiming, firing }: State) {
      const p = stance.show(dt), ease = (rate: number) => 1 - Math.exp(-rate * dt);
      state.weight = smoothstep(p, 0, .22);
      state.lying = smoothstep(p, 1.1, 1.9);
      root.getWorldPosition(at);
      if (dt > 0 && at.distanceToSquared(last) <= (dt * 10 + .1) ** 2) {
        v.subVectors(at, last).divideScalar(dt).setY(0).applyQuaternion(root.getWorldQuaternion(q).invert());
        move.lerp(v, ease(10));
      } else if (dt > 0) move.setScalar(0);
      last.copy(at);
      if (!state.weight) {
        state.crawl = 0;
        return 0;
      }
      state.clock += dt;
      if (p !== state.before) state.up += ((p < state.before ? 1 : 0) - state.up) * ease(14);
      state.before = p;
      const pace = move.length(), hipsUp = height * hips!.parent!.getWorldScale(v).y / ACTOR_HIPS;
      state.moving += (smoothstep(pace, .12, .5) - state.moving) * ease(12);
      state.aim += ((aiming || firing ? 1 : 0) - state.aim) * ease(12);
      state.fire += ((firing ? 1 : 0) - state.fire) * ease(18);
      state.back += ((move.z < -.05 ? 1 : 0) - state.back) * ease(10);
      state.torch += ((stance.torch ? 1 : 0) - state.torch) * ease(10);
      state.step = (state.step + dt * pace / (WALK_TRAVEL * hipsUp)) % 1;
      state.creep = (state.creep + dt * pace / (MathUtils.lerp(CRAWL_TRAVEL, BACK_TRAVEL, state.back) * hipsUp)) % 1;

      for (const name of NAMES) weights[name] = 0;
      const walk = smoothstep(p, .2, .8) * state.moving * (1 - smoothstep(p, 1, 1.15));
      const kneel = Math.max(smoothstep(p, .7, 1), walk) * (1 - smoothstep(p, 1, 1.18));
      const prone = smoothstep(p, 1.82, 2);
      const between = Math.max(0, 1 - kneel - prone);
      if (p < 1) {
        weights.down = between * (1 - state.up);
        weights.rise = between * state.up;
      } else weights.lie = between;
      const still = kneel * (1 - state.moving);
      weights.kneel = still * (1 - state.aim);
      weights.kneelAim = still * state.aim * (1 - state.fire);
      weights.kneelFire = still * state.aim * state.fire;
      const sector = ((Math.atan2(move.x, move.z) / (Math.PI / 4)) % 8 + 8) % 8, lo = Math.floor(sector) % 8, t = sector - Math.floor(sector);
      weights[WALK[lo]] = kneel * state.moving * (1 - t);
      weights[WALK[(lo + 1) % 8]] += kneel * state.moving * t;
      state.crawl = prone * state.moving;
      weights.crawl = state.crawl * (1 - state.back);
      weights.crawlBack = state.crawl * state.back;
      weights.prone = prone * (1 - state.moving) * (1 - state.fire);
      weights.proneFire = prone * (1 - state.moving) * state.fire;

      for (const name of NAMES) times[name] = state.clock % clips[name].duration;
      times.down = clamp(p, 0, .999) * clips.down.duration;
      times.rise = clamp(1 - p, 0, .999) * clips.rise.duration;
      times.lie = clamp(2 - p, 0, .999) * clips.lie.duration;
      times.crawl = state.creep * clips.crawl.duration;
      times.crawlBack = state.creep * clips.crawlBack.duration;
      for (const name of WALK) times[name] = state.step * clips[name].duration;
      return state.weight;
    },
    /** Lay the posture over one bone. Empty hands keep swinging until they reach the ground. */
    bone(bone: Object3D, armed: number) {
      let share = state.weight;
      if (armed < 1 && isArm(bone.name)) share *= MathUtils.lerp(state.lying, 1, armed);
      if (!share) return;
      let total = 0;
      for (const name of NAMES) {
        const w = weights[name], s = w > .001 && samples[name].get(bone.name + ".quaternion");
        if (!s) continue;
        q.fromArray(evaluate(s, times[name]));
        const turns = (name === "prone" || name === "crawlBack") && resting[name].get(bone.name);
        // A torch stays upright in the right fist. Crawling, that hand alone drags the weapon.
        if (turns) q.slerp(along(turns, times[name] / clips[name].duration),
          /right/i.test(bone.name) ? (1 - armed) * (1 - state.torch) : name === "crawlBack" ? 1 : 1 - armed);
        total += w;
        if (total === w) sum.copy(q);
        else sum.slerp(q, w / total);
      }
      if (total) bone.quaternion.slerp(sum, share);
    },
    /** How much of a standing body's reload or draw a bone takes. Lying, the right
     * hand keeps the weapon up in front and only the left one changes the magazine. */
    standing: (bone: string, reloading: boolean) => isSpine(bone) ? 1 - state.weight
      : reloading && /right/i.test(bone) ? 1 - state.lying : 1,
    pelvis() {
      let total = 0;
      at.setScalar(0);
      for (const name of NAMES) {
        const w = weights[name], s = w > .001 && samples[name].get(hips!.name + ".position");
        if (!s) continue;
        at.addScaledVector(v.fromArray(evaluate(s, times[name])), w);
        total += w;
      }
      if (total) hips!.position.lerp(at.divideScalar(total), state.weight);
      const tilt = Math.atan(stance.slope) * state.lying;
      if (!tilt) return;
      axis.set(1, 0, 0).applyQuaternion(root.getWorldQuaternion(q));
      rotateBoneWorld(hips!, q.setFromAxisAngle(axis, -tilt));
    },
  };
}
export type StancePose = NonNullable<ReturnType<typeof buildStancePose>>;

const level = new Quaternion(), roll = new Quaternion(), FORWARD = new Vector3(0, 0, 1);
/** A crawling body drags the rifle on its side, muzzle ahead and magazine in. */
export function draggedBarrel(root: Object3D, slope: number, out: Quaternion) {
  root.getWorldQuaternion(out);
  axis.set(1, 0, 0);
  level.setFromAxisAngle(axis, -Math.atan(slope) - .1);
  return out.multiply(roll.setFromAxisAngle(UP, .16)).multiply(level).multiply(roll.setFromAxisAngle(FORWARD, -1.35));
}
