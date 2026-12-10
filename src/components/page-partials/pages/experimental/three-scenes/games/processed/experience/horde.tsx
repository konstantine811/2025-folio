import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Bone, Color, Group, Mesh, MeshStandardMaterial, Quaternion, Ray, Sphere, Vector3 } from "three";
import { CodeworldsCharacter } from "../../codeworlds/character";
import { ATTACKS, DEATHS, GROWLS, pick, play } from "../audio";
import { RADIO_POINT, isRadioOn, playerRuntime, useProcessedStore } from "../store";

/**
 * The Processed: people reduced to simple rules. Rule 1 — go to the loudest sound
 * (the radio, while it plays). Rule 2 — otherwise go to the moving thing (the player).
 * Close up they lunge. No physics: they walk a hand-made graph of the level's areas.
 * Gait is procedural on top of the walk clip (hunched spine, arms reaching, head lolling).
 */

type Rect = { min: [number, number]; max: [number, number] };
const AREAS: Rect[] = [
  { min: [-4.55, -3.55], max: [4.55, 3.55] }, // 0 sorting room
  { min: [-0.5, 3.3], max: [0.5, 4.9] }, // 1 doorway
  { min: [-1.05, 4.6], max: [1.05, 15.6] }, // 2 corridor
  { min: [0.85, 13.3], max: [2.45, 14.3] }, // 3 cell door
  { min: [2.2, 11.4], max: [5.6, 15.6] }, // 4 cell
];
/** Neighbouring areas and the point to walk through between them. */
const LINKS: Record<number, [number, [number, number]][]> = {
  0: [[1, [0, 3.4]]],
  1: [[0, [0, 3.4]], [2, [0, 4.8]]],
  2: [[1, [0, 4.8]], [3, [0.95, 13.8]]],
  3: [[2, [0.95, 13.8]], [4, [2.35, 13.8]]],
  4: [[3, [2.35, 13.8]]],
};

const inside = (r: Rect, x: number, z: number) => x >= r.min[0] && x <= r.max[0] && z >= r.min[1] && z <= r.max[1];
const areaOf = (x: number, z: number) => AREAS.findIndex((r) => inside(r, x, z));

/** First step on the shortest area path from `from` to `to` (BFS on 5 nodes). */
function nextPortal(from: number, to: number): [number, number] | null {
  if (from === to || from < 0 || to < 0) return null;
  const prev = new Map<number, number>([[from, from]]);
  const queue = [from];
  while (queue.length) {
    const a = queue.shift()!;
    if (a === to) break;
    for (const [b] of LINKS[a]) if (!prev.has(b)) { prev.set(b, a); queue.push(b); }
  }
  if (!prev.has(to)) return null;
  let step = to;
  while (prev.get(step) !== from) step = prev.get(step)!;
  return LINKS[from].find(([b]) => b === step)![1];
}

/** Keep a point inside the walkable areas (project to the nearest one). */
function constrain(p: Vector3) {
  if (areaOf(p.x, p.z) >= 0) return;
  let best = Infinity, bx = p.x, bz = p.z;
  for (const r of AREAS) {
    const x = Math.min(Math.max(p.x, r.min[0]), r.max[0]);
    const z = Math.min(Math.max(p.z, r.min[1]), r.max[1]);
    const d = (x - p.x) ** 2 + (z - p.z) ** 2;
    if (d < best) { best = d; bx = x; bz = z; }
  }
  p.x = bx; p.z = bz;
}

type HitBones = { head: Bone; neck: Bone; hips: Bone };
export type Agent = {
  position: Vector3;
  spawned: boolean;
  health: number;
  dead: boolean;
  /** Seconds of stagger left (after a bullet hit or an attack). */
  stagger: number;
  /** performance.now() of the last bullet hit, for the red flash. */
  hitAt: number;
  bones: HitBones | null;
};

export const HORDE_SIZE = 10;
const SPAWN_INTERVAL_S = 0.9;
const LUNGE_RANGE = 3.5;
const HIT_RANGE = 0.85;
const HEAR_PLAYER_OVER_RADIO = 2.2;
const BODY_HEALTH = 3;
const SKIN = new Color("#8fa39a");

/** Shared list for the weapon's hit test; replaced on every (re)mount of the horde. */
export const hordeRuntime: { agents: Agent[] } = { agents: [] };

const tmpA = new Vector3(), tmpB = new Vector3(), tmpC = new Vector3();
const sphere = new Sphere();
/** Head centre sits this far above the Head bone, in model units (walk_man.glb). */
const HEAD_CENTRE_UP = 0.13;
/** Ray vs. zombie: head sphere (instant kill) or a chain of spheres from hips to neck. */
export function hitTest(ray: Ray, agent: Agent): { t: number; head: boolean } | null {
  if (!agent.spawned || agent.dead || !agent.bones) return null;
  const { head, neck, hips } = agent.bones;
  const s = neck.getWorldScale(tmpC).y;
  head.getWorldPosition(sphere.center);
  sphere.center.y += HEAD_CENTRE_UP * s;
  sphere.radius = 0.2;
  let best: { t: number; head: boolean } | null = ray.intersectSphere(sphere, tmpB) ? { t: tmpB.distanceTo(ray.origin), head: true } : null;
  hips.getWorldPosition(tmpA);
  neck.getWorldPosition(tmpC);
  sphere.radius = 0.27;
  for (let i = 0; i <= 4; i++) {
    sphere.center.copy(tmpA).lerp(tmpC, i / 4);
    if (ray.intersectSphere(sphere, tmpB)) {
      const t = tmpB.distanceTo(ray.origin);
      if (!best || t < best.t - 0.01) best = { t, head: false };
    }
  }
  return best;
}

/** Bullet hit: damage, stagger, maybe death. Returns true if this shot killed. */
export function damageAgent(agent: Agent, headshot: boolean, push: Vector3) {
  if (agent.dead) return false;
  agent.health -= headshot ? BODY_HEALTH : 1;
  agent.hitAt = performance.now();
  agent.stagger = Math.max(agent.stagger, headshot ? 0.6 : 0.35);
  agent.position.x += push.x * 0.25;
  agent.position.z += push.z * 0.25;
  if (agent.health > 0) { play(pick(ATTACKS), { volume: 0.5, rate: 1.2, jitter: 0.1, at: [agent.position.x, agent.position.z] }); return false; }
  agent.dead = true;
  play(pick(DEATHS), { volume: 0.9, jitter: 0.08, at: [agent.position.x, agent.position.z] });
  useProcessedStore.getState().addKill();
  return true;
}

/** Local offsets that turn the walk clip into a shamble (axes measured on walk_man.glb). */
const POSE = {
  // Upper arms forward-down, forearms straight: reaching.
  LeftArm: new Quaternion(-0.1042, 0.4894, -0.4623, 0.7321).normalize(),
  RightArm: new Quaternion(0.315, 0.7922, 0.3541, -0.3845).normalize(),
  LeftForeArm: new Quaternion(0.047, 0.013, 0.005, 0.999).normalize(),
  RightForeArm: new Quaternion(0.001, -0.005, 0.047, 0.999).normalize(),
};
const tmpQ = new Quaternion();
const X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);

/** Runs after the character's animation mixer (mounted after it as a sibling). */
function ZombiePose({ root, agent, lean, tilt }: { root: React.RefObject<Group | null>; agent: Agent; lean: number; tilt: number }) {
  const bones = useRef<Record<string, Bone> | null>(null);
  useFrame(({ clock }) => {
    if (!root.current) return;
    if (!bones.current) {
      const found: Record<string, Bone> = {};
      root.current.traverse((o) => { if (o instanceof Bone) found[o.name] = o; });
      if (!found.Head || !found.Neck || !found.Hips || !found.Spine) return;
      bones.current = found;
      agent.bones = { head: found.Head, neck: found.Neck, hips: found.Hips };
    }
    if (agent.dead) return; // go limp: leave the bones to the clip
    const b = bones.current;
    const t = clock.elapsedTime;
    for (const [name, q] of Object.entries(POSE)) b[name]?.quaternion.slerp(q, 0.8);
    b.Spine.quaternion.multiply(tmpQ.setFromAxisAngle(X, lean + Math.sin(t * 1.3 + tilt * 9) * 0.05));
    b.Neck.quaternion.multiply(tmpQ.setFromAxisAngle(Z, tilt + Math.sin(t * 0.9) * 0.12));
    b.Neck.quaternion.multiply(tmpQ.setFromAxisAngle(X, 0.25));
  });
  return null;
}

function ProcessedOne({ index, agents, spawnAt }: { index: number; agents: Agent[]; spawnAt: number }) {
  const group = useRef<Group>(null);
  const body = useRef<Group>(null);
  const [mode, setMode] = useState<"idle" | "walk" | "run">("idle");
  const [visible, setVisible] = useState(false);
  const agent = agents[index];
  const tuning = useMemo(() => ({
    speed: 0.9 + Math.random() * 0.45,
    lunge: 2.4 + Math.random() * 0.5,
    scale: 0.88 + Math.random() * 0.14,
    lean: 0.25 + Math.random() * 0.2,
    tilt: (Math.random() < 0.5 ? -1 : 1) * (0.15 + Math.random() * 0.25),
    nextGrowl: 2 + Math.random() * 6,
    dying: 0,
    materials: [] as MeshStandardMaterial[],
  }), []);
  const target = useMemo(() => new Vector3(), []);
  const goal = useMemo(() => new Vector3(), []);

  // Dead-grey skin: clone the materials so the player keeps his own colours.
  useEffect(() => {
    if (!visible || !group.current) return;
    group.current.traverse((o) => {
      if (!(o instanceof Mesh) || o.userData.processedTint) return;
      const tint = (m: MeshStandardMaterial) => {
        const c = m.clone();
        c.color.multiply(SKIN);
        c.roughness = 1;
        tuning.materials.push(c);
        return c;
      };
      o.material = Array.isArray(o.material) ? o.material.map((m) => tint(m as MeshStandardMaterial)) : tint(o.material as MeshStandardMaterial);
      o.userData.processedTint = true;
    });
  }, [visible, tuning]);

  useFrame(({ clock }, delta) => {
    const { phase, phaseStartedAt, hit } = useProcessedStore.getState();
    if (phase !== "chaos" && phase !== "dead") return;
    const elapsed = (performance.now() - phaseStartedAt) / 1000;
    if (!agent.spawned) {
      if (phase === "chaos" && elapsed >= spawnAt) { agent.spawned = true; setVisible(true); }
      return;
    }
    if (!group.current) return;
    const dt = Math.min(delta, 0.05);
    const p = agent.position;

    // Red flash when shot.
    const flash = Math.max(0, 1 - (performance.now() - agent.hitAt) / 180);
    for (const m of tuning.materials) m.emissive.setRGB(flash * 0.8, 0, 0);

    if (agent.dead) {
      // Fall backwards and stay down.
      tuning.dying = Math.min(1, tuning.dying + dt / 0.7);
      const k = tuning.dying * tuning.dying;
      if (body.current) { body.current.rotation.x = -k * Math.PI / 2; body.current.position.y = k * 0.15; }
      if (mode !== "idle") setMode("idle");
      return;
    }

    const player = playerRuntime.position;
    const toPlayer = Math.hypot(player.x - p.x, player.z - p.z);
    const chasing = !isRadioOn() || toPlayer < HEAR_PLAYER_OVER_RADIO;
    if (chasing) target.set(player.x, 0, player.z);
    else target.set(RADIO_POINT[0] + Math.sin(index * 2.4) * 0.9, 0, RADIO_POINT[1] + Math.cos(index * 2.4) * 0.9);

    const portal = nextPortal(areaOf(p.x, p.z), areaOf(target.x, target.z));
    if (portal) goal.set(portal[0], 0, portal[1]); else goal.copy(target);
    const dx = goal.x - p.x, dz = goal.z - p.z;
    const dist = Math.hypot(dx, dz);

    let next: typeof mode = "walk";
    let speed = tuning.speed;
    if (agent.stagger > 0) { agent.stagger -= dt; speed = 0; next = "idle"; }
    else if (phase === "dead") { speed = 0; next = "idle"; }
    else if (chasing && toPlayer < LUNGE_RANGE) { speed = tuning.lunge; next = "run"; }
    else if (!chasing && dist < 0.5) { speed = 0; next = "idle"; }

    if (speed > 0 && dist > 0.01) {
      const step = Math.min(dist, speed * dt);
      p.x += (dx / dist) * step;
      p.z += (dz / dist) * step;
    }
    for (const other of agents) {
      if (other === agent || !other.spawned || other.dead) continue;
      const ox = p.x - other.position.x, oz = p.z - other.position.z;
      const d = Math.hypot(ox, oz);
      if (d > 0 && d < 0.7) { p.x += (ox / d) * (0.7 - d) * 0.5; p.z += (oz / d) * (0.7 - d) * 0.5; }
    }
    constrain(p);

    if (phase === "chaos" && toPlayer < HIT_RANGE && agent.stagger <= 0) {
      const before = useProcessedStore.getState().hits;
      hit();
      if (useProcessedStore.getState().hits !== before) {
        play(pick(ATTACKS), { volume: 1, jitter: 0.08 });
        play("hurt", { volume: 0.7 });
      }
      agent.stagger = 1.3;
    }

    tuning.nextGrowl -= dt;
    if (tuning.nextGrowl <= 0) {
      play(pick(GROWLS), { volume: next === "run" ? 0.9 : 0.6, jitter: 0.15, at: [p.x, p.z] });
      tuning.nextGrowl = (next === "run" ? 1.5 : 4) + Math.random() * 5;
    }

    group.current.position.set(p.x, Math.sin(clock.elapsedTime * 5 + index) * 0.02, p.z);
    if (dist > 0.05 && speed > 0) {
      const yaw = Math.atan2(dx, dz);
      let diff = yaw - group.current.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      group.current.rotation.y += diff * (1 - Math.exp(-5 * dt));
    }
    if (next !== mode) setMode(next);
  });

  if (!visible) return null;
  return <group ref={group} position={[agent.position.x, 0, agent.position.z]} rotation={[0, Math.PI, 0]} scale={tuning.scale}>
    <group ref={body}>
      <CodeworldsCharacter isMoving={mode !== "idle"} isSprinting={mode === "run"} isGrounded
        isJumpPreparing={false} isMovingJump={false} verticalVelocity={0} timeScale={mode === "run" ? 0.75 : 0.55} />
      <ZombiePose root={body} agent={agent} lean={tuning.lean} tilt={tuning.tilt} />
    </group>
  </group>;
}

export function Horde() {
  // Fresh agents per mount; the physics world (and this component) is re-keyed on restart.
  const agents = useMemo<Agent[]>(() => Array.from({ length: HORDE_SIZE }, (_, i) => ({
    position: new Vector3(-0.6 + (i % 3) * 0.6, 0, 15.3),
    spawned: false, health: BODY_HEALTH, dead: false, stagger: 0, hitAt: -Infinity, bones: null,
  })), []);
  useEffect(() => { hordeRuntime.agents = agents; }, [agents]);
  return <>
    {agents.map((_, i) => <ProcessedOne key={i} index={i} agents={agents} spawnAt={0.6 + i * SPAWN_INTERVAL_S} />)}
  </>;
}

/** Reaching the open service door ends the run. */
export function ExitTrigger() {
  useFrame(() => {
    const { phase, escape } = useProcessedStore.getState();
    const p = playerRuntime.position;
    if (phase === "chaos" && p.x < -0.75 && p.z > 11.35 && p.z < 12.65) escape();
  });
  return null;
}
