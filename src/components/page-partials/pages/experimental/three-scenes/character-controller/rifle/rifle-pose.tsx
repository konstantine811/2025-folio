import type { Gait } from "../character-animation/gait";
import { readMotion, type Motion, type Source } from "../parkour/recorded";
import { useGLTF } from "@react-three/drei";
import { createPortal, useFrame, useLoader, useThree, type RenderCallback, type RootState } from "@react-three/fiber";
import { CuboidCollider, interactionGroups, RigidBody, useRapier } from "@react-three/rapier";
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  AdditiveBlending,
  DoubleSide,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Vector3,
} from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import type { PoseLayer } from "../character-animation/pose-corrections";
import { LOOSE_ITEM_GROUP, LOOSE_ITEM_GROUPS } from "../carry/carry-store";
import { AIM_WALK, BASE, buildRig, NAMES, URLS, restoreRifle, sampleRifle, type Rig } from "./rifle-animation";
import { buildSawMotion, SAW_URLS } from "./saw-motion";
import { boot, buildBootMotion, KICK_URLS } from "./boot-kick";
import { aimBlade, scanGround, measureFall } from "./sword-lunge";
import { buildSwordMotion } from "./sword-motion";
import { SWORD_URLS } from "./sword-moves";
import { playerQuery } from "../ecs";
import { usePlayerPositionStore } from "../physics-world/usePlayerPositionStore";
import { TARGET_GROUP } from "./rifle-targets";
import { crowdKick, groundSawTarget } from "./saw-contact";
import { BladeTrail } from "./blade-trail";
import { BladeClearance } from "./blade-clearance";
import { LeadingEdge } from "./leading-edge";
import { isBlade, CUT_TIME, muzzleOf, WEAPONS } from "./weapons";
import { WeaponModel } from "./weapon-model";
import { BACK_MOUNT, BackMount, HandChange, holsterOf } from "./back-carry";
import { useTorch } from "../carry/torch";
import { solveDualGrip, solveRifleGrip, solveSawGrip } from "./rifle-ik";
import { EQUIP, HOLSTERS, RELOAD, RIFLE, RIFLE_MODEL, type Holster, type RifleClipName } from "./rifle-config";
import { createRifleModel } from "./rifle-model";
import { poseMagazine, releaseMagazine, type MagazineDrop } from "./rifle-reload";
import { finishSwitch, rifleRuntime, stepRifle, useRifle } from "./rifle-store";
import type { Stance } from "../stance/stance";
import { buildStancePose, draggedBarrel, STANCE_URLS, type StancePose } from "../stance/stance-pose";
import { leanToReload, proneReload } from "../stance/prone-reload";
import { buildStridePose, STRIDE_URLS, type StridePose } from "../character-animation/stride-pose";

/**
 * Rifle locomotion, fire and reload, played over the character's own
 * locomotion. Both arms follow the same weapon frame.
 *
 * Mount after the character model. Run FootIK between the two passes so
 * pelvis correction on slopes cannot move the barrel off the crosshair.
 */

const SAW_FILTER = interactionGroups(0, [1, LOOSE_ITEM_GROUP, TARGET_GROUP]);
const AIM_FILTER = interactionGroups(0, [1]);
const vA = new Vector3();
const vB = new Vector3();
const qInv = new Quaternion();
const AIM_WALK_INDEX = AIM_WALK.map((name) => NAMES.indexOf(name));
/** the Pro Rifle Pack walks: 1.9 m per cycle on a Mixamo body with hips 0.906 m up */
const WALK_STRIDE = 1.9;
const WALK_HIP_HEIGHT = 0.906;
/** "Walk With Rifle": 1.48 m per cycle on a Mixamo body with hips 0.978 m up */
const CARRY_STRIDE = 1.48;
const CARRY_HIP_HEIGHT = 0.978;
/** Unsprinted and slower than this (m/s), the rifle is carried at a walk, not a run. */
const WALK_PACE = 3;

/**
 * No frames while a compile is running. Three (r177) will draw a mesh whose
 * pipeline compileAsync is still building. The draw then throws in the middle
 * of the shadow pass, the renderer stays broken, and the level never gets
 * past "Запускаю рівень…". The frames come back after the last compile, so a
 * second StrictMode run cannot let them through early.
 */
let compiling = 0;
let resumeTo: RootState["frameloop"] = "always";
function holdFrames(state: Pick<RootState, "frameloop" | "setFrameloop" | "internal">) {
  if (compiling++ === 0) {
    resumeTo = state.frameloop;
    state.setFrameloop("never");
    // frames that were already requested would still be drawn
    state.internal.frames = 0;
  }
  let held = true;
  const release = () => {
    if (!held) return;
    held = false;
    if (--compiling === 0) state.setFrameloop(resumeTo);
  };
  // a GPU promise that never settles must not freeze the scene for good
  setTimeout(release, 10000);
  return release;
}

function MuzzleFlash({ flash }: { flash: RefObject<Group | null> }) {
  const weapon = useRifle(s => s.weapon);
  const material = useMemo(
    () =>
      new MeshBasicMaterial({
        color: "#ffc070",
        transparent: true,
        opacity: 0.9,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      }),
    [],
  );
  const geometry = useMemo(() => new PlaneGeometry(1, 1), []);
  useEffect(() => () => { material.dispose(); geometry.dispose(); }, [material, geometry]);
  // three crossed quads: a star from the front, a cone from the side
  return (
    <group ref={flash} position={muzzleOf(weapon)} visible={false}>
      <mesh geometry={geometry} material={material} position={[0, 0, 0.09]} rotation={[0, Math.PI / 2, 0]} scale={[0.18, 0.07, 1]} />
      <mesh geometry={geometry} material={material} position={[0, 0, 0.09]} rotation={[Math.PI / 2, Math.PI / 2, 0]} scale={[0.18, 0.07, 1]} />
      <mesh geometry={geometry} material={material} scale={[0.1, 0.1, 1]} />
    </group>
  );
}

// Siblings at the same frame priority run in mount order, after the mixer.
function PoseStep({ update }: { update: RenderCallback }) {
  useFrame(update);
  return null;
}

function SawClips({ sources, urls = SAW_URLS }: { sources: RefObject<Group[] | null>; urls?: string[] }) {
  const clips = useLoader(FBXLoader, urls) as Group[];
  useEffect(() => {
    sources.current = clips;
    return () => { sources.current = null; };
  }, [clips, sources]);
  return null;
}

type Props = {
  /** Kneeling and lying down (see Stance). */
  stance?: Stance;
  darkRoom?: boolean;
  children?: ReactNode;
  onPrepared?: () => void;
  onMagazineLand?: (at: Pick<Vector3, "x" | "y" | "z">, sand: boolean) => void;
  corrections?: PoseLayer;
  isMoving: boolean;
  isSprinting: boolean;
  isGrounded: boolean;
  /** The body faces the camera at a walk: the legs step sideways and back. */
  strafe?: boolean;
  /** Recorded starts and turns, after which the loops go on with the same foot. */
  gait?: Gait;
  /** Measured travel per loop for rigs calibrated in world metres. */
  travel?: Record<"walk" | "aimWalk" | "run" | "sprint", number>;
  /** extra locomotion clip speed (stairs) */
  animTimeScale?: number;
};

export function RiflePose({ stance, children, onPrepared, onMagazineLand, corrections, isMoving, isSprinting, isGrounded, strafe = false, gait, travel, animTimeScale = 1, darkRoom = false }: Props) {
  const sources = useLoader(FBXLoader, URLS) as Group[];
  const loops = useRef<Record<number, Motion>>({}), handoff = useRef(gait?.handoff);
  const weapon = useRifle(s => s.weapon);
  const { melee, heavy } = WEAPONS[weapon];
  const { scene } = useGLTF(RIFLE_MODEL);
  const worldScene = useThree(s => s.scene);
  const get = useThree(s => s.get);
  const { world, rapier } = useRapier();
  const ray = useMemo(() => new rapier.Ray(new Vector3(), new Vector3()), [rapier]);
  const aimPoint = useMemo(() => new Vector3(), []);
  const anchor = useRef<Group>(null);
  const offhand = useMemo(() => {
    const grip = new Group();
    grip.name = "blade-offhand";
    grip.matrixAutoUpdate = false;
    return grip;
  }, []);
  useEffect(() => () => { offhand.removeFromParent(); }, [offhand]);
  const rig = useRef<Rig | null>(null);
  const swordClips = useRef<Group[] | null>(null);
  const sword = useRef<ReturnType<typeof buildSawMotion> | null>(null);
  const strikeClips = useRef<Group[] | null>(null);
  const strike = useRef<ReturnType<typeof buildSwordMotion> | null>(null);
  const kickClips = useRef<Group[] | null>(null);
  const kick = useRef<ReturnType<typeof buildBootMotion> | null>(null);
  const lowClips = useRef<Group[] | null>(null);
  const strideClips = useRef<Group[] | null>(null);
  const stride = useRef<StridePose | null>(null);
  const low = useRef<StancePose | null>(null);
  const hold = useMemo(() => ({ square: 0, drag: 0, barrel: new Quaternion(), floor: 0, ground: 0, change: proneReload() }), []);
  const flash = useRef<Group>(null);
  const light = useRef<PointLight>(null);
  const previousPhase = useRef(-1);
  /** the weapon is in the hands; away, it is slung on the back when the character has a mount for it */
  const held = useRef(false);
  /** the weapon hangs on the pack */
  const stowed = useRef(false);
  const back = useRef<BackMount | null>(null);
  const nextSearch = useRef(0);
  const change = useMemo(() => new HandChange(), []);
  const clearance = useMemo(() => new BladeClearance(), []);
  const serial = useRef(0);
  const standing = useRef(.95);
  const landed = useRef(new WeakSet<MagazineDrop>());
  const [drops, setDrops] = useState<(MagazineDrop & { id: number })[]>([]);

  // the rifle under its own holder: the holder takes the calibrated hand offset
  const { holder, kit, model } = useMemo(() => {
    const group = new Group();
    group.name = "rifle-holder";
    group.matrixAutoUpdate = false;
    group.visible = false;
    const { model, kit } = createRifleModel(scene);
    model.traverse((o) => {
      if (o instanceof Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    group.add(model);
    return { holder: group, kit, model };
  }, [scene]);

  useEffect(() => {
    if (!onPrepared) return;
    if (holder.visible) {
      onPrepared();
      return;
    }
    // Once the follow camera and all lights are in place, compile against the
    // actual environment and fog. The initialized renderer collects visible
    // objects synchronously, then awaits the GPU. Hide the AK before drawing.
    const state = get();
    const { gl, camera, scene: world } = state;
    let cancelled = false;
    const release = holdFrames(state);
    // During compilation Three can still have the last shadow camera's frustum.
    const meshes = holder.getObjectsByProperty("isMesh", true).filter(o => o.frustumCulled);
    holder.visible = true;
    for (const mesh of meshes) mesh.frustumCulled = false;
    const compiled = gl.compileAsync(world, camera);
    for (const mesh of meshes) mesh.frustumCulled = true;
    holder.visible = false;
    compiled
      .catch(error => console.warn("Rifle warm-up failed", error))
      .then(() => {
        release();
        if (!cancelled) onPrepared();
      });
    // An unmounted compile still releases the frames when it is done.
    return () => { cancelled = true; };
  }, [get, holder, onPrepared]);

  const blend = useRef({
    sawBlend: 0,
    armed: 0,
    aim: 0,
    targetWeights: NAMES.map(() => 0),
    weights: NAMES.map(() => 0),
    times: NAMES.map(() => 0),
    fire: 0,
    reload: 0,
    reloadTime: 0,
    equip: 0,
    equipIndex: -1,
    equipTime: 0,
    cross: 0,
    crossIndex: -1,
    crossTime: 0,
    worn: "back" as Holster,
    shots: 0,
    /** Share of the low ready kept over the legs of the directional walk. */
    carry: 0,
    /** Velocity of the body in its own frame, armed or not. */
    drift: new Vector3(),
    driftFrom: new Vector3(NaN, NaN, NaN),
    clip: "idle" as RifleClipName,
    phase: 0,
    /** Shared left/right cycle for walks and the pilot's calibrated runs. */
    walkPhase: 0,
    /** the unsprinted gait is a walk (slow body), with hysteresis on the pace */
    walking: false,
    lastPos: new Vector3(NaN, NaN, NaN),
    /** smoothed velocity in the character's own frame (+Z forward, +X left) */
    move: new Vector3(),
  });

  useEffect(() => () => {
    holder.removeFromParent();
    rifleRuntime.mounted = false;
    if (useRifle.getState().equipping) useRifle.setState({ equipping: false });
    if (kit) kit.magazine.parent!.add(kit.pocket);
  }, [holder, kit]);

  const animate: RenderCallback = ({ camera }, delta) => {
    const root = anchor.current?.parent;
    if (!root) return;
    if (rig.current?.root !== root) {
      rig.current = buildRig(root, sources);
      sword.current = kick.current = null;
      low.current = stride.current = null;
    }
    const r = rig.current;
    if (!r) return;
    const wanted = useRifle.getState().armed;
    // The pack may load later. Avoid traversing an unmounted pilot every frame.
    if (back.current && !back.current.parent) back.current = null;
    if (!back.current) nextSearch.current -= delta;
    if (!back.current && nextSearch.current <= 0) {
      const found = root.getObjectByName(BACK_MOUNT);
      back.current = found instanceof BackMount ? found : null;
      nextSearch.current = back.current ? 0 : .25;
    }
    const mount = back.current;
    rifleRuntime.mounted = !!mount;
    const b = blend.current;
    const torch = useTorch.getState(), duration = r.clips[NAMES.indexOf("draw")].duration;
    const { torchOut, busy } = change.advance(wanted, { ...torch, wanted: torch.wanted && !rifleRuntime.change }, rifleRuntime.mounted, delta, duration, rifleRuntime.handsFull, holsterOf(weapon));
    if (torchOut !== torch.out) useTorch.setState({ out: torchOut });
    const motion = change.moving, { progress } = change.weapon;
    const worn = motion === change.weapon ? holsterOf(weapon) : "back";
    // The arm goes over from one place to the other without coming to rest.
    if (worn !== b.worn && b.equip > .002) Object.assign(b, { cross: 1, crossIndex: b.equipIndex, crossTime: b.equipTime });
    else b.cross = Math.max(0, b.cross - delta / EQUIP.cross);
    b.worn = worn;
    b.equipIndex = NAMES.indexOf(HOLSTERS[worn][(motion === change.weapon ? wanted : torch.wanted && !wanted) ? "draw" : "stow"]);
    b.equipTime = motion.clipTime / duration * r.clips[b.equipIndex].duration;
    b.equip = motion.clipWeight;
    // The hand is still at the shoulder, and goes for the next one from there.
    const switched = !wanted && change.free && finishSwitch();
    if (!switched && busy !== useRifle.getState().equipping) useRifle.setState({ equipping: busy });
    boot.step(Math.min(delta, .1));
    rifleRuntime.blades.scan = () => {
      const player = usePlayerPositionStore.getState().position;
      return player && isGrounded ? scanGround({ world, rapier }, player, camera.getWorldDirection(vA)) : undefined;
    };
    if (isBlade(weapon)) {
      const player = usePlayerPositionStore.getState().position, body = playerQuery.first?.rigidBody;
      // The rest height of the capsule is the last one seen on the ground.
      if (player && body) measureFall({ world, rapier }, player, body.linvel().y, 9.81 * (body.gravityScale() || 3), standing.current, isGrounded);
      if (player && isGrounded) standing.current = player.y - root.getWorldPosition(vA).y;
    }
    stepRifle(delta, () => {
      const player = usePlayerPositionStore.getState().position;
      if (!player || !isGrounded || !swordClips.current) return;
      const facing = camera.getWorldDirection(vA);
      if (groundSawTarget(world, ray, SAW_FILTER, player, facing)) return;
      return crowdKick(world, ray, SAW_FILTER, player, facing)?.target;
    });
    if (isBlade(weapon)) {
      const player = usePlayerPositionStore.getState().position;
      if (player) aimBlade({ world, rapier }, player, camera.getWorldDirection(vA));
    }
    if (mount) {
      held.current = mount.carry(r, holder, weapon, progress);
    } else {
      // Characters without a pack hide their holstered weapon.
      holder.matrix.copy(isBlade(weapon) ? r.grip.blade.holder : melee ? r.grip.saw.holder : r.grip.holder);
      holder.matrixWorldNeedsUpdate = true;
      if (holder.parent !== r.grip.right.hand) r.grip.right.hand.add(holder);
      held.current = wanted;
    }
    stowed.current = !!mount && !held.current;
    holder.visible = held.current || stowed.current;
    offhand.visible = weapon === "dual" && holder.visible;
    if (offhand.visible) {
      if (mount) mount.carryPair(r, holder, offhand);
      else {
        if (offhand.parent !== r.grip.left.hand) r.grip.left.hand.add(offhand);
        offhand.matrix.copy(r.grip.offhand);
        offhand.matrixWorldNeedsUpdate = true;
      }
    }

    restoreRifle(r);
    const p = r.pelvis;

    const { armed, aiming, blocking, firing: attacking } = useRifle.getState();
    const firing = attacking && !melee;
    model.visible = weapon === "ak";
    const ease = (rate: number) => 1 - Math.exp(-rate * delta);
    // Putting the weapon away keeps the rifle layer until the hand is back.
    const layered = armed || motion.active;
    b.armed += ((layered ? 1 : 0) - b.armed) * ease(layered ? 14 : 10);
    if (attacking || b.armed > 0.999) b.armed = 1;
    const kicking = boot.weight() > 0 && kickClips.current;
    if (kicking) kick.current ??= buildBootMotion(root, kickClips.current!);
    if (stance && lowClips.current) {
      low.current ??= buildStancePose(root, lowClips.current, stance) ?? null;
      stance.ready = !!low.current;
      stance.planted = armed && !melee && (aiming || attacking || rifleRuntime.trigger || rifleRuntime.reload >= 0);
    }
    const sidestep = strafe && isMoving && isGrounded && !isSprinting;
    root.getWorldPosition(vA);
    if (delta > 0 && vA.distanceToSquared(b.driftFrom) <= (delta * 10 + .1) ** 2) {
      vB.subVectors(vA, b.driftFrom).divideScalar(delta).setY(0).applyQuaternion(root.getWorldQuaternion(qInv).invert());
      b.drift.lerp(vB, ease(10));
    } else if (delta > 0) b.drift.setScalar(0);
    b.driftFrom.copy(vA);
    if (strideClips.current) stride.current ??= buildStridePose(root, strideClips.current) ?? null;
    const stepping = b.armed < 1 && stride.current?.update(delta, b.drift, sidestep) ? stride.current : undefined;
    const lowered = low.current?.update(delta, { aiming, firing, armed: b.armed }) ? low.current : undefined;
    if (b.armed < 0.002) {
      b.armed = b.aim = b.equip = 0;
      b.lastPos.x = NaN;
      b.move.set(0, 0, 0);
      if (kicking || lowered || stepping) {
        if (stepping) {
          for (const c of r.channels) stepping.bone(c.bone);
          stepping.pelvis();
        }
        if (lowered) {
          for (const c of r.channels) lowered.bone(c.bone, 0);
          lowered.pelvis();
        }
        if (kicking) kick.current!(delta);
        for (const c of r.channels) c.written.copy(c.bone.quaternion);
        p?.written.copy(p.bone.position);
        return;
      }
      for (const c of r.channels) c.written.set(NaN, NaN, NaN, NaN);
      p?.written.set(NaN, NaN, NaN);
      return;
    }

    // How the body actually moves relative to where it faces. While aiming
    // or firing the body faces the sights, so a sideways step is a strafe.
    root.getWorldPosition(vA);
    if (delta > 0 && vA.distanceToSquared(b.lastPos) <= (delta * 10 + .1) ** 2) {
      vB.subVectors(vA, b.lastPos).divideScalar(delta).applyQuaternion(qInv.copy(root.getWorldQuaternion(qInv)).invert());
      vB.y = 0;
      b.move.lerp(vB, ease(10));
    } else if (delta > 0) b.move.set(0, 0, 0);
    b.lastPos.copy(vA);

    // which full-body clips
    const run = rifleRuntime.reload >= 0 ? false : isSprinting;
    // Keep the resting stance under a planted cut. Switching to rifle aim
    // on trigger-down would move both feet before the weight transfer.
    const facing = aiming || ((attacking || blocking) && (!melee || isMoving));
    const sideways = !facing && sidestep && !melee;
    b.carry += ((sideways ? 1 : 0) - b.carry) * ease(12);
    const targets = NAMES.map(() => 0);
    let base: RifleClipName;
    if (!isGrounded) base = "air";
    else if ((facing || sideways) && isMoving && b.move.lengthSq() > 0.04) {
      // between the two nearest of the eight directions
      const sector = ((Math.atan2(b.move.x, b.move.z) / (Math.PI / 4)) % 8 + 8) % 8;
      const lo = Math.floor(sector) % 8, hi = (lo + 1) % 8, t = sector - Math.floor(sector);
      // Straight ahead at the low ready is the ordinary walk.
      const clip = (i: number) => sideways && !i ? NAMES.indexOf("walk") : AIM_WALK_INDEX[i];
      targets[clip(lo)] = 1 - t;
      targets[clip(hi)] += t;
      base = sideways ? "walk" : AIM_WALK[t < 0.5 ? lo : hi];
    } else if (facing) base = isMoving ? "aimWalk" : "aimIdle";
    else if (!isMoving) base = "idle";
    else if (run) base = "sprint";
    else {
      // The pace decides the gait: a 2 m/s body must not pump its legs in a run.
      const pace = b.move.length();
      if (pace < WALK_PACE - 0.4) b.walking = true;
      else if (pace > WALK_PACE + 0.4) b.walking = false;
      base = b.walking ? "walk" : "run";
    }
    if (!targets.some(Boolean)) targets[NAMES.indexOf(base)] = 1;

    // A calibrated rig uses the measured stride of each clip. In particular,
    // its short sprint recording does not imply a fixed four steps per second.
    const walkLength = r.clips[AIM_WALK_INDEX[0]].duration;
    const pace = b.move.length();
    let walkRate = 1;
    if (travel) {
      // Starting a sprint at key zero halfway through a step would blend
      // opposite legs. Advance a single phase at the incoming gait's pace.
      walkRate = base === "run" || base === "sprint"
        ? pace * walkLength / travel[base]
        : Math.min(facing || sideways ? 1.8 : 1, pace * walkLength / (facing ? travel.aimWalk : MathUtils.lerp(travel.walk, travel.aimWalk, b.carry * (1 - b.weights[NAMES.indexOf("walk")]))));
    } else if (isMoving && p) {
      const hip = p.bone.getWorldPosition(vB).y - vA.y;
      const stride = base === "walk" ? (CARRY_STRIDE * Math.max(0.2, hip)) / CARRY_HIP_HEIGHT
        : (WALK_STRIDE * Math.max(0.2, hip)) / WALK_HIP_HEIGHT;
      walkRate = MathUtils.clamp((pace * walkLength) / stride, 0.3, 1.8);
    }
    b.walkPhase = (b.walkPhase + (delta * walkRate) / walkLength) % 1;
    if (gait && gait.handoff !== handoff.current) {
      handoff.current = gait.handoff;
      const i = NAMES.indexOf(run ? "sprint" : "walk"), { duration } = r.clips[i];
      loops.current[i] ??= readMotion(sources[i] as Source);
      b.walkPhase = gait.match(loops.current[i], walkRate * duration / walkLength);
    }
    const blendRate = ease(travel ? 24 : 12);
    for (const name of BASE) {
      const i = NAMES.indexOf(name);
      const target = targets[i];
      const cyclic = name === "walk" || AIM_WALK_INDEX.includes(i)
        || (travel && (name === "run" || name === "sprint"));
      if (target && b.weights[i] < 0.01 && !cyclic) b.times[i] = 0;
      // Ease both ends of a gait change without delaying the whole step.
      b.targetWeights[i] = travel ? MathUtils.lerp(b.targetWeights[i], target, blendRate) : target;
      b.weights[i] += (b.targetWeights[i] - b.weights[i]) * blendRate;
      if (b.weights[i] < 0.002) b.weights[i] = 0;
      const speed = isMoving && name !== "air" ? animTimeScale : 1;
      if (cyclic) b.times[i] = b.walkPhase * r.clips[i].duration;
      else if (b.weights[i] > 0) b.times[i] = (b.times[i] + delta * speed) % r.clips[i].duration;
    }

    // upper-body layers: one fire clip per round, the reload over its own time
    const fireIndex = NAMES.indexOf("fire");
    const reloadIndex = NAMES.indexOf("reload");
    const period = 1 / WEAPONS[weapon].fireRate;
    b.fire += ((firing && weapon !== "flamethrower" ? 1 : 0) - b.fire) * ease(firing ? 30 : 8);
    const fireTime = (Math.min(rifleRuntime.sinceShot, period) / period) * r.clips[fireIndex].duration * 0.999;
    const reloading = rifleRuntime.reload >= 0;
    if (reloading) b.reloadTime = rifleRuntime.reload * r.clips[reloadIndex].duration;
    b.reload += ((reloading ? 1 : 0) - b.reload) * ease(reloading ? 10 : 6);
    if (attacking || melee || b.reload < 0.001) b.reload = 0;
    else if (b.reload > 0.999) b.reload = 1;

    b.clip = reloading ? "reload" : firing ? "fire" : base;
    const index = NAMES.indexOf(b.clip);
    b.phase = (reloading ? b.reloadTime : firing ? fireTime : b.times[index]) / r.clips[index].duration;
    if (stepping) {
      for (const c of r.channels) stepping.bone(c.bone);
      stepping.pelvis();
    }
    sampleRifle(r, b, fireTime, weapon === "dual", lowered);
    b.sawBlend = 0;
    if (melee && attacking && weapon === "saw" && !rifleRuntime.kick && rifleRuntime.sinceShot <= CUT_TIME) {
      const player = usePlayerPositionStore.getState().position;
      const locked = rifleRuntime.groundCut;
      if (player && (locked || rifleRuntime.sinceShot <= 0.15)) {
        const target = groundSawTarget(world, ray, SAW_FILTER, player, camera.getWorldDirection(vA), locked?.target);
        if (target) rifleRuntime.groundCut = { target: target.target, point: target.point };
      }
    }
    if (melee && swordClips.current) {
      sword.current ??= buildSawMotion(root, swordClips.current);
      // A recorded strike covers the carry pose, so the base must not swing too.
      const recorded = isBlade(weapon) && !rifleRuntime.kick && !rifleRuntime.groundCut;
      b.sawBlend = sword.current(delta, recorded ? Infinity : rifleRuntime.sinceShot, b.armed * (1 - b.equip), isMoving ? b.move.length() : 0, b.phase, isGrounded && !isMoving, rifleRuntime, isBlade(weapon));
    }
    if (isBlade(weapon) && strikeClips.current) {
      strike.current ??= buildSwordMotion(root, strikeClips.current);
      strike.current(delta, rifleRuntime);
    }
    if (kicking) kick.current!(delta);
    for (const c of r.channels) if (!c.upper) c.written.copy(c.bone.quaternion);
    p?.written.copy(p.bone.position);

    // Raise smoothly, but line up the first shot even if fired from low ready.
    b.aim = firing ? 1 : MathUtils.clamp(b.aim + (aiming ? delta : -delta) / 0.18, 0, 1);

    // muzzle flash: one frame-ish burst per round
    const shown = armed && !melee && weapon !== "flamethrower" && rifleRuntime.sinceShot < 0.05;
    if (flash.current) {
      if (shown && b.shots !== rifleRuntime.shots) {
        b.shots = rifleRuntime.shots;
        flash.current.rotation.z = Math.random() * Math.PI;
        flash.current.scale.setScalar(0.8 + Math.random() * 0.5);
      }
      flash.current.visible = shown;
    }
  };

  const fitHands: RenderCallback = ({ camera }, delta) => {
    const r = rig.current;
    const b = blend.current;
    if (light.current) light.current.intensity = 0;
    if (!r) return;
    if (kit) {
      // Let late body layers (impacts and falls) carry the belt with the
      // pelvis, including when the rifle itself is still in the hand.
      const worn = weapon === "ak" && (stowed.current || change.weapon.active);
      const belted = worn || (weapon === "ak" && held.current);
      const home = belted ? r.grip.hips ?? r.root : kit.magazine.parent!;
      if (kit.pocket.parent !== home) home.add(kit.pocket);
      kit.pocket.scale.setScalar(belted ? r.grip.scale / home.getWorldScale(vA).x : 1);
      r.grip.lying = low.current?.state.lying ?? 0;
      if (worn) poseMagazine(kit, r.grip, r.root, -1);
    }
    if (!b.armed) return;
    const aim = MathUtils.smoothstep(b.aim, 0, 1) * (1 - b.reload);
    if (aim > 0) {
      const origin = camera.getWorldPosition(vA);
      const dir = camera.getWorldDirection(vB);
      // Start in front of the player. The camera can be metres behind the
      // shoulder, so a wall behind the character must not steer the muzzle.
      const depth = r.grip.right.arm.getWorldPosition(aimPoint).sub(origin).dot(dir);
      origin.addScaledVector(dir, Math.max(0, depth));
      ray.origin = origin;
      ray.dir = dir;
      const hit = world.castRay(ray, RIFLE.aimRange, true, undefined, AIM_FILTER);
      const distance = Math.max(r.grip.scale * 0.95, hit?.timeOfImpact ?? RIFLE.aimRange);
      aimPoint.copy(origin).addScaledVector(dir, distance);
    }
    const phase = held.current ? rifleRuntime.reload : -1;
    if (melee) {
      const origin = camera.getWorldPosition(vA);
      const dir = camera.getWorldDirection(vB);
      const feet = r.root.getWorldPosition(aimPoint);
      const depth = (feet.x - origin.x) * dir.x + (feet.z - origin.z) * dir.z;
      const height = origin.y - feet.y + dir.y * (depth + 1.4) / Math.max(0.15, 1 - dir.y * dir.y);
      const low = 1 - MathUtils.smoothstep(height, 0.42, 1.4);
      r.root.getWorldDirection(rifleRuntime.forward).setY(0).normalize();
      // The stance lets go of the arms while they reach over the shoulder.
      const hands = (held.current ? 1 : b.armed) * (1 - b.equip);
      const { firing, blocking } = useRifle.getState();
      const tuck = isBlade(weapon) ? clearance.update(delta, weapon, feet, rifleRuntime.forward, firing || blocking, metres => {
        ray.origin = vA.copy(feet).setY(feet.y + 1.15);
        ray.dir = rifleRuntime.forward;
        return world.castRay(ray, metres, true, undefined, AIM_FILTER)?.timeOfImpact;
      }) : 0;
      if (weapon === "dual") {
        const { move, weight } = rifleRuntime.blades, clip = strikeClips.current && !move.open ? weight : 0;
        // The formula holds the guard under a recorded strike, it must not swing as well.
        solveDualGrip(r.root,r.grip,clip ? Infinity : rifleRuntime.sinceShot,hands,rifleRuntime,clip,tuck);
      }
      else if (weapon === "sword" && !rifleRuntime.kick && !rifleRuntime.groundCut)
        solveSawGrip(r.root, r.grip, Infinity, hands, b.sawBlend, 0,
          { ...rifleRuntime, attack: 0 }, true, strikeClips.current ? rifleRuntime.blades.weight : 0, tuck);
      else solveSawGrip(r.root, r.grip, rifleRuntime.sinceShot, hands, b.sawBlend, low, rifleRuntime, weapon==="sword");
    } else {
      const posture = low.current?.state;
      hold.square = posture?.lying ?? 0;
      r.grip.lying = hold.square;
      if (posture) {
        hold.ground = r.root.getWorldPosition(vA).y;
        leanToReload(r.root, r.grip, r.grip.head, stance!.slope, posture.lying, b.reload, phase >= 0 ? phase : 1, hold.change);
      }
      hold.drag = (posture?.crawl ?? 0) * (1 - b.reload);
      if (hold.drag) {
        draggedBarrel(r.root, stance!.slope, hold.barrel);
        hold.floor = r.root.getWorldPosition(vA).y + .1 * r.grip.scale;
      }
      solveRifleGrip(r.root, r.grip, aim > 0 ? aimPoint : null, aim, b.armed * (1 - b.equip), b.reload, phase >= 0 ? phase : 1, heavy, weapon === "pistol", hold);
    }

    for (const c of r.channels) if (c.upper) c.written.copy(c.bone.quaternion);
    if (held.current && !melee) corrections?.apply(r.root, `rifle.${b.clip}`, b.phase, holder);
    if (kit && held.current && !change.weapon.active && weapon === "ak") {
      if (previousPhase.current < RELOAD.drop && phase >= RELOAD.drop) {
        poseMagazine(kit, r.grip, r.root, RELOAD.drop);
        const next = { ...releaseMagazine(kit.magazine, r.root), id: ++serial.current };
        // Bound the number of sleeping bodies, including after repeated reloads.
        setDrops(old => [...old.slice(-3), next]);
      }
      poseMagazine(kit, r.grip, r.root, phase);
    }
    previousPhase.current = phase;
    const flaming = weapon === "flamethrower" && rifleRuntime.sinceShot < .12;
    // A longer falloff in unlit rooms keeps automatic fire from switching
    // the entire room between bright and black on every round.
    const pulse = darkRoom && !melee && weapon !== "flamethrower"
      ? 1-MathUtils.smoothstep(rifleRuntime.sinceShot,.014,.24) : 0;
    if (held.current && flash.current && (flaming || flash.current.visible || pulse>0) && light.current && anchor.current) {
      const muzzle = flash.current.getWorldPosition(light.current.position);
      anchor.current.worldToLocal(muzzle);
      light.current.intensity = flaming ? 16 : darkRoom ? pulse*(weapon==="pistol" ? 26 : 44) : 40;
    }
  };

  return (
    <>
      <PoseStep update={animate} />
      {children}
      <PoseStep update={fitHands} />
      {isBlade(weapon) && createPortal(<>
        <BladeTrail socket={holder} pair={weapon==="dual"}/>
        {weapon==="dual" && <BladeTrail socket={offhand} pair left/>}
      </>,worldScene)}
      {kit && drops.length > 0 && createPortal(drops.map(drop => (
        <RigidBody key={drop.id} colliders={false} ccd additionalSolverIterations={3}
          onCollisionEnter={({ target, other }) => {
            if (landed.current.has(drop)) return;
            landed.current.add(drop);
            onMagazineLand?.(target.collider.translation(), other.collider.shapeType() === rapier.ShapeType.HeightField);
          }}
          position={drop.position} quaternion={drop.rotation} linearVelocity={drop.velocity.toArray()}
          angularVelocity={drop.spin.toArray()} linearDamping={0.12} angularDamping={1.2}>
          {/* A tilted box along the curve gives a stable resting face. The
              narrow ribs on the render mesh would make a hull rock and drift. */}
          <CuboidCollider args={[0.015 * drop.scale, 0.1 * drop.scale, 0.04 * drop.scale]}
            rotation={[-0.36, 0, 0]} collisionGroups={LOOSE_ITEM_GROUPS} mass={0.24}
            contactSkin={0.001} friction={0.8} restitution={0.23} />
          <mesh name="AK-dropped" scale={drop.scale} geometry={kit.magazine.geometry}
            material={kit.magazine.material} castShadow receiveShadow dispose={null} />
        </RigidBody>
      )), worldScene)}
      <Suspense fallback={null}><SawClips sources={kickClips} urls={KICK_URLS} /></Suspense>
      {strafe && <Suspense fallback={null}><SawClips sources={strideClips} urls={STRIDE_URLS} /></Suspense>}
      {stance && <Suspense fallback={null}><SawClips sources={lowClips} urls={STANCE_URLS} /></Suspense>}
      {melee && <Suspense fallback={null}><SawClips sources={swordClips} /></Suspense>}
      {isBlade(weapon) && <Suspense fallback={null}><SawClips sources={strikeClips} urls={SWORD_URLS} /></Suspense>}
      <group ref={anchor}>
        {weapon === "dual" && createPortal(<Suspense fallback={null}><LeadingEdge socket={offhand} blade="dual"><WeaponModel weapon="dual" /></LeadingEdge></Suspense>,offhand)}
        {weapon === "dual" && createPortal(<Suspense fallback={null}><LeadingEdge socket={holder} blade="dual"><group position-z={.06}><WeaponModel weapon="dual"/></group></LeadingEdge></Suspense>,holder)}
        {weapon === "sword" && createPortal(<Suspense fallback={null}><LeadingEdge socket={holder} blade="sword"><WeaponModel weapon="sword"/></LeadingEdge></Suspense>,holder)}
        {weapon !== "ak" && !isBlade(weapon) && createPortal(
          <Suspense fallback={null}>
            <WeaponModel weapon={weapon} swingTime={() => held.current ? (rifleRuntime.kick ? Infinity : rifleRuntime.sinceShot) : null} />
          </Suspense>, holder)}
        {createPortal(<MuzzleFlash flash={flash} />, holder)}
        {/* Keep the light outside the hidden holder. Changing the light set
            recompiles every lit WebGPU material when drawing the rifle. */}
        <pointLight ref={light} color={darkRoom ? "#ffae61" : "#ffa040"} intensity={0}
          distance={darkRoom ? 20 : 7} decay={darkRoom ? 1.7 : 2} />
      </group>
    </>
  );
}

RiflePose.preload = () => useLoader.preload(FBXLoader, URLS);
useGLTF.preload(RIFLE_MODEL);
