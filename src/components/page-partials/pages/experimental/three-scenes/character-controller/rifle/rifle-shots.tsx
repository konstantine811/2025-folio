import { useFrame, useThree } from "@react-three/fiber";
import { stance } from "../stance/stance";
import { interactionGroups, useRapier } from "@react-three/rapier";
import { useEffect, useImperativeHandle, useMemo, useRef, type Ref } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Vector3Like,
} from "three";
import { usePlayerPositionStore } from "../physics-world/usePlayerPositionStore";
import { boot, kickContact } from "./boot-kick";
import { crowdKick, sawContact } from "./saw-contact";
import { bladeContacts } from "./blade-contact";
import { CUT_TIME, isBlade, muzzleOf, WEAPONS } from "./weapons";
import { LOOSE_ITEM_GROUP } from "../carry/carry-store";
import { useAimZoom } from "./aim-zoom";
import { CameraRecoil } from "./camera-recoil";
import { BloodFx } from "./rifle-blood";
import { createCasings, type CasingContact } from "./rifle-casings";
import { RIFLE } from "./rifle-config";
import { resistSawCut, rifleRuntime, useRifle } from "./rifle-store";
import { hitTarget, TARGET_GROUP, targetOf, type BladeBlow } from "./rifle-targets";

/**
 * What the rounds do: a tracer from the muzzle to the point under the
 * crosshair, then an impact that depends on the surface: sand throws up a
 * plume of dust and grains, a floor a grey puff, chips and a hole, a wall a
 * hole and sparks. Dynamic bodies get a push. World space: mount inside
 * <Physics>, anywhere. Reads the rifle from the scene by name.
 */

/** level geometry and loose items, never the player's capsule */
const SHOT_FILTER = interactionGroups(0, [1, LOOSE_ITEM_GROUP, TARGET_GROUP]);
const HEIGHTFIELD = 7; // rapier ShapeType.HeightField
/** what the eye can follow; real rounds cross the screen in a frame */
const TRACER_SPEED = 260;
const TRACER_LENGTH = 2.2;
/** radians of cone: aimed, and from the hip */
const SPREAD = { aimed: 0.002, hip: 0.012 };
const PUSH = 0.35;
const DOWN = new Vector3(0, -1, 0);

const TRACERS = 12;
const CUTS = 8;
const CUT_FLASH = 0.11;
const PUFFS = 56;
const GRAINS = 160;
const SPARKS = 96;
const HOLES = 160;

export type Surface = "sand" | "floor" | "wall";
type Impact = { blade?: BladeBlow; saw?: boolean; damage: number; at: number; point: Vector3; normal: Vector3; dir: Vector3; surface: Surface; decal: boolean; target?: string };
type Tracer = { mesh: Mesh; from: Vector3; dir: Vector3; length: number; start: number };
type Puff = { mesh: Mesh; material: MeshStandardMaterial; vel: Vector3; age: number; life: number; size: number; grow: number; alpha: number };
type Particle = { pos: Vector3; vel: Vector3; age: number; life: number; size: number; color: Color; gravity: number };

const SAND = new Color("#c99a68");
const SAND_DARK = new Color("#8a6644");
const DUST = new Color("#a7a29a");
const CHIP = new Color("#5d5a55");
const SPARK = new Color("#ffcf7a");

function softDot() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d")!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.45, "rgba(255,255,255,0.55)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** a dark hole with a ragged, lighter rim of chipped material */
function bulletHole() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d")!;
  const rim = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  rim.addColorStop(0, "rgba(40,36,32,0.9)");
  rim.addColorStop(0.5, "rgba(70,64,58,0.45)");
  rim.addColorStop(1, "rgba(70,64,58,0)");
  g.fillStyle = rim;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = "rgba(25,22,20,0.55)";
  g.lineWidth = 1.2;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + Math.random() * 0.6;
    const len = 12 + Math.random() * 14;
    g.beginPath();
    g.moveTo(32 + Math.cos(a) * 5, 32 + Math.sin(a) * 5);
    g.lineTo(32 + Math.cos(a + 0.2) * len * 0.6, 32 + Math.sin(a + 0.2) * len * 0.6);
    g.lineTo(32 + Math.cos(a) * len, 32 + Math.sin(a) * len);
    g.stroke();
  }
  g.fillStyle = "rgba(8,7,6,1)";
  g.beginPath();
  g.arc(32, 32, 5.5, 0, Math.PI * 2);
  g.fill();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const v1 = new Vector3();
const v2 = new Vector3();
const q1 = new Quaternion();
const m1 = new Matrix4();
const s1 = new Vector3();
const Z = new Vector3(0, 0, 1);
const ZERO = new Matrix4().makeScale(0, 0, 0);
const black = new Color(0, 0, 0);
const tint = new Color();

const random = (min: number, max: number) => min + Math.random() * (max - min);
/** a random direction in the hemisphere around `normal`, biased toward it */
function scatter(normal: Vector3, spread: number, out: Vector3) {
  out.set(random(-1, 1), random(-1, 1), random(-1, 1)).normalize().multiplyScalar(spread).add(normal);
  if (out.dot(normal) < 0.1) out.addScaledVector(normal, 0.5);
  return out.normalize();
}

export function RifleShots({ onPrepared, onShot, onFlame, onCasing, onImpact, onFracture, onSawHit, onBladeHit, onSlam, bloodRef, cameraRecoil }: {
  cameraRecoil?: CameraRecoil;
  bloodRef?: Ref<BloodFx>;
  /** Set once the play camera, lights and rifle are ready. */
  onPrepared?: () => void;
  onShot?: (muzzle: Vector3, end: Vector3) => void;
  onFlame?: (muzzle: Vector3, end: Vector3) => void;
  onCasing?: CasingContact;
  /** A leaping sword strike has reached the ground. */
  onSlam?: (point:Vector3, weight:number) => void;
  onBladeHit?: (point:Vector3, metal:boolean, force:number, side:number) => void;
  onSawHit?: (point: Vector3, metal: boolean) => void;
  /** The round lands (after the tracer's flight): sounds, reactions. `moved` = a loose body was pushed. */
  onImpact?: (surface: Surface, point: Vector3, moved: boolean) => void;
  onFracture?: (point: Vector3, normal: Vector3) => boolean;
} = {}) {
  const { world, rapier } = useRapier();
  const scene = useThree((s) => s.scene);
  const ray = useMemo(() => new rapier.Ray(new Vector3(), new Vector3()), [rapier]);
  const casings = useMemo(() => createCasings(world, rapier, interactionGroups(0, [1])), [world, rapier]);
  useEffect(() => () => casings.dispose(), [casings]);
  const blood = useMemo(() => new BloodFx({ world, rapier }, scene), [world, rapier, scene]);
  useImperativeHandle(bloodRef, () => blood, [blood]);
  useEffect(() => () => blood.dispose(), [blood]);

  const fx = useMemo(() => {
    const dot = softDot();
    const hole = bulletHole();

    const tracerGeometry = new BoxGeometry(1, 1, 1);
    const tracerMaterial = new MeshBasicMaterial({ color: "#ffe2a0", blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false });
    const tracers: Tracer[] = Array.from({ length: TRACERS }, () => {
      const mesh = new Mesh(tracerGeometry, tracerMaterial);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      return { mesh, from: new Vector3(), dir: new Vector3(), length: 0, start: -1 };
    });

    const spindle = new OctahedronGeometry(0.5);
    const cutMaterial = new MeshBasicMaterial({ color: "#f4fbff", transparent: true, opacity: 0.92, depthWrite: false, depthTest: false, toneMapped: false });
    const cuts = Array.from({ length: CUTS }, () => {
      const mesh = new Mesh(spindle, cutMaterial);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      return { mesh, dir: new Vector3(), age: 1, size: 1 };
    });

    const quad = new PlaneGeometry(1, 1);
    const puffs: Puff[] = Array.from({ length: PUFFS }, () => {
      // lit like the scene: dust stays dust at night, it does not glow
      const material = new MeshStandardMaterial({ map: dot, transparent: true, depthWrite: false, opacity: 0, roughness: 1, metalness: 0 });
      const mesh = new Mesh(quad, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      return { mesh, material, vel: new Vector3(), age: 1, life: 0, size: 0, grow: 0, alpha: 0 };
    });

    const box = new BoxGeometry(1, 1, 1);
    const grainMesh = new InstancedMesh(box, new MeshStandardMaterial({ roughness: 1 }), GRAINS);
    const sparkMesh = new InstancedMesh(box, new MeshBasicMaterial({ blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }), SPARKS);
    const holeMesh = new InstancedMesh(
      quad,
      new MeshBasicMaterial({ map: hole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
      HOLES,
    );
    for (const mesh of [grainMesh, sparkMesh, holeMesh]) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      for (let i = 0; i < mesh.count; i++) {
        mesh.setMatrixAt(i, ZERO);
        // the colour attribute exists from the first frame: no shader rebuild on the first shot
        mesh.setColorAt(i, mesh === holeMesh ? tint.set(1, 1, 1) : black);
      }
    }
    holeMesh.castShadow = holeMesh.receiveShadow = false;
    grainMesh.castShadow = true;
    const particles = (count: number): Particle[] =>
      Array.from({ length: count }, () => ({ pos: new Vector3(), vel: new Vector3(), age: 1, life: 0, size: 0, color: new Color(), gravity: 0 }));

    return {
      tracers, cuts, puffs, grainMesh, sparkMesh, holeMesh,
      grains: particles(GRAINS), sparks: particles(SPARKS),
      next: { tracer: 0, puff: 0, grain: 0, spark: 0, hole: 0, cut: 0 },
      impacts: [] as Impact[],
      dispose() {
        dot.dispose(); hole.dispose(); tracerGeometry.dispose(); tracerMaterial.dispose(); spindle.dispose(); cutMaterial.dispose(); quad.dispose(); box.dispose();
        for (const p of puffs) p.material.dispose();
        for (const mesh of [grainMesh, sparkMesh, holeMesh]) { (mesh.material as MeshBasicMaterial).dispose(); mesh.dispose(); }
      },
    };
  }, []);

  useEffect(() => () => fx.dispose(), [fx]);

  // compileAsync skips hidden meshes. Draw the missing variants once with the
  // final lighting and render target, including the pool that receives shadows.
  useEffect(() => {
    if (!onPrepared) return;
    let cancelled = false;
    const samples = new Group();
    const tracer = fx.tracers[0].mesh.clone();
    for (const mesh of [tracer, fx.cuts[0].mesh.clone(), fx.puffs[0].mesh.clone(), ...blood.warmupMeshes()]) {
      mesh.visible = true;
      mesh.frustumCulled = false;
      mesh.scale.setScalar(1e-5);
      samples.add(mesh);
    }
    scene.add(samples);
    tracer.onAfterRender = (renderer) => {
      // Three submits the command buffer after the last onAfterRender.
      queueMicrotask(async () => {
        if (!samples.parent) return;
        samples.removeFromParent();
        try {
          if ("waitForGPU" in renderer && typeof renderer.waitForGPU === "function") await renderer.waitForGPU();
        } catch (error) {
          console.warn("Rifle effects warm-up failed", error);
        }
        if (!cancelled) onPrepared();
      });
    };
    return () => {
      cancelled = true;
      samples.removeFromParent();
    };
  }, [blood, fx, scene, onPrepared]);

  const state = useRef({ shots: rifleRuntime.shots, clashes: rifleRuntime.clashes, time: 0, holder: null as Object3D | null });
  const recoil = useMemo(() => cameraRecoil ?? new CameraRecoil(), [cameraRecoil]);
  // before the follow camera (priority 0): take back last frame's push
  useFrame(({ camera }) => recoil.undo(camera), -1);
  useAimZoom();

  function spawnPuff(point: Vector3, normal: Vector3, color: Color, size: number, life: number, speed: number, alpha: number) {
    const p = fx.puffs[fx.next.puff++ % PUFFS];
    p.mesh.position.copy(point).addScaledVector(normal, size * 0.3);
    scatter(normal, 0.9, p.vel).multiplyScalar(speed * random(0.5, 1));
    p.material.color.copy(color);
    p.age = 0;
    p.life = life * random(0.8, 1.2);
    p.size = size * random(0.7, 1.1);
    p.grow = size * random(1.2, 2.2);
    p.alpha = alpha;
    p.mesh.visible = true;
  }

  function spawnParticles(list: Particle[], key: "grain" | "spark", count: number, point: Vector3, normal: Vector3, color: Color, o: { speed: number; spread: number; life: number; size: number; gravity: number }) {
    for (let i = 0; i < count; i++) {
      const p = list[fx.next[key]++ % list.length];
      p.pos.copy(point).addScaledVector(normal, 0.02);
      scatter(normal, o.spread, p.vel).multiplyScalar(o.speed * random(0.4, 1));
      p.age = 0;
      p.life = o.life * random(0.6, 1.2);
      p.size = o.size * random(0.6, 1.3);
      p.color.copy(color).offsetHSL(0, 0, random(-0.06, 0.06));
      p.gravity = o.gravity;
    }
  }

  function placeHole(point: Vector3, normal: Vector3) {
    const i = fx.next.hole++ % HOLES;
    q1.setFromUnitVectors(Z, normal).multiply(new Quaternion().setFromAxisAngle(Z, Math.random() * Math.PI * 2));
    const size = random(0.07, 0.1);
    m1.compose(v1.copy(point).addScaledVector(normal, 0.004), q1, s1.set(size, size, size));
    fx.holeMesh.setMatrixAt(i, m1);
    fx.holeMesh.instanceMatrix.needsUpdate = true;
  }

  /** A bright line along the cut for the frames both fighters stand still. */
  function flashCut(point: Vector3, dir: Vector3, { side, force }: BladeBlow) {
    const flash = fx.cuts[fx.next.cut++ % CUTS];
    // Along the travel of the edge: across the push for a slash, downwards for a chop.
    if (side) flash.dir.set(dir.z * side, -0.34, -dir.x * side).addScaledVector(dir, 0.2).normalize();
    else flash.dir.set(dir.x * 0.3, -1, dir.z * 0.3).normalize();
    flash.mesh.position.copy(point).addScaledVector(dir, -0.09);
    flash.age = 0;
    flash.size = 0.62 + 0.4 * force;
    flash.mesh.visible = true;
  }

  function impact(hit: Impact) {
    const { point, normal, surface } = hit;
    if (hit.target) {
      const wound = hitTarget(hit.target, hit);
      if (!wound) return;
      if (hit.blade) {
        flashCut(wound.point, hit.dir, hit.blade);
        const {weapon}=useRifle.getState();
        const metal = "metal" in wound;
        const contact = isBlade(weapon) && rifleRuntime.blades.connect(weapon,rifleRuntime.attack,metal);
        if (contact) {
          rifleRuntime.bite = contact.pause;
          onBladeHit?.(wound.point,metal,contact.force,contact.side);
        }
      } else if (hit.saw) {
        resistSawCut();
        onSawHit?.(wound.point, "metal" in wound);
      }
      if ("metal" in wound) {
        spawnParticles(fx.sparks, "spark", hit.saw || hit.blade ? 32 : 21, wound.point, wound.normal, SPARK,
          { speed: 9, spread: 1.25, life: 0.24, size: 0.019, gravity: 6 });
      } else if (hit.saw || hit.blade) {
        blood.cut(wound, hit.dir);
      } else blood.hit({ ...wound, dir: hit.dir });
      return;
    }
    onImpact?.(surface, point, !hit.decal);
    if (surface === "sand") {
      // a plume thrown up and away from the slope, and grains that fall back
      for (let i = 0; i < 4; i++) spawnPuff(point, normal, i % 2 ? SAND : SAND_DARK, 0.35, 1.4, 1.4, 0.75);
      spawnPuff(point, normal, SAND, 0.18, 0.5, 3.5, 0.9);
      spawnParticles(fx.grains, "grain", 14, point, normal, SAND, { speed: 4.5, spread: 0.6, life: 0.9, size: 0.025, gravity: 9.8 });
      return;
    }
    if (surface === "wall" && hit.decal && onFracture?.(point, normal)) {
      for (let i=0;i<5;i++) spawnPuff(point,normal,DUST,.37,1.45,1.65,.49);
      spawnParticles(fx.grains,"grain",13,point,normal,CHIP,{speed:5,spread:.9,life:.89,size:.023,gravity:9.8});
      return;
    }
    if (hit.decal) placeHole(point, normal);
    const floor = surface === "floor";
    for (let i = 0; i < (floor ? 3 : 2); i++) spawnPuff(point, normal, DUST, floor ? 0.28 : 0.2, 1.1, 1.1, 0.6);
    spawnParticles(fx.grains, "grain", floor ? 8 : 6, point, normal, CHIP, { speed: 3.5, spread: 0.8, life: 0.7, size: 0.018, gravity: 9.8 });
    spawnParticles(fx.sparks, "spark", floor ? 5 : 8, point, normal, SPARK, { speed: 7, spread: 1.1, life: 0.18, size: 0.012, gravity: 4 });
  }

  /** The leap ends with the edge in the floor: a ring of dust and chips. */
  function slam(player: Vector3Like, facing: Vector3, weight = 0) {
    ray.origin = v2.set(player.x + 1.25 * facing.x, player.y, player.z + 1.25 * facing.z);
    ray.dir = DOWN;
    const hit = world.castRayAndGetNormal(ray, 2.2, true, undefined, SHOT_FILTER, undefined, undefined,
      collider => !targetOf(collider.parent()?.userData));
    if (!hit) return;
    const point = v2.addScaledVector(DOWN, hit.timeOfImpact).clone();
    const normal = new Vector3().copy(hit.normal);
    const sand = hit.collider.shapeType() === HEIGHTFIELD;
    const ring = 12 + Math.round(10 * weight);
    for (let i = 0; i < ring; i++) {
      const a = i / ring * Math.PI * 2;
      const out = new Vector3(Math.cos(a), .24, Math.sin(a));
      spawnPuff(point.clone().addScaledVector(out, .3), out, sand ? SAND : DUST, .3 + .16 * weight, 1.1, 2.6 + 2.4 * weight, sand ? .7 : .42);
    }
    spawnParticles(fx.grains, "grain", 34, point, normal, sand ? SAND : CHIP, { speed: 5.2, spread: 1.1, life: .9, size: .024, gravity: 9.8 });
    if (!sand) spawnParticles(fx.sparks, "spark", 16, point, normal, SPARK, { speed: 7, spread: 1.3, life: .2, size: .014, gravity: 5 });
    onSlam?.(point, weight);
  }

  function fire(camera: Object3D) {
    const holder = (state.current.holder?.parent ? state.current.holder : null) ?? scene.getObjectByName("rifle-holder") ?? null;
    state.current.holder = holder;
    if (!holder) return;
    const { weapon } = useRifle.getState();
    const muzzle = holder.localToWorld(v1.copy(muzzleOf(weapon)));

    // where the crosshair is, from in front of the player (as the arms aim)
    const origin = camera.getWorldPosition(new Vector3());
    const dir = camera.getWorldDirection(new Vector3());
    origin.addScaledVector(dir, Math.max(0, v2.copy(muzzle).sub(origin).dot(dir) - 0.5));
    const spread = useRifle.getState().aiming ? SPREAD.aimed : SPREAD.hip;
    dir.add(v2.set(random(-1, 1), random(-1, 1), random(-1, 1)).multiplyScalar(spread)).normalize();
    ray.origin = origin;
    ray.dir = dir;
    const hit = world.castRayAndGetNormal(ray, RIFLE.aimRange, true, undefined, SHOT_FILTER);
    const target = origin.clone().addScaledVector(dir, hit?.timeOfImpact ?? RIFLE.aimRange);
    if (weapon === "flamethrower") {
      onFlame?.(muzzle,target);
      return;
    }
    casings.eject(holder);
    onShot?.(muzzle, target);

    // the round flies from the muzzle to that point
    const path = target.clone().sub(muzzle);
    const length = path.length();
    const t = fx.tracers[fx.next.tracer++ % TRACERS];
    t.from.copy(muzzle);
    t.dir.copy(path).divideScalar(length || 1);
    t.length = length;
    t.start = state.current.time;
    t.mesh.visible = true;

    if (!hit) return;
    const normal = new Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
    if (normal.dot(dir) > 0) normal.negate();
    const body = hit.collider.parent();
    const dynamic = !!body?.isDynamic();
    if (dynamic) body!.applyImpulseAtPoint(v2.copy(dir).multiplyScalar(PUSH), target, true);
    const surface: Surface = hit.collider.shapeType() === HEIGHTFIELD ? "sand" : normal.y > 0.7 ? "floor" : "wall";
    const victim = targetOf(body?.userData) ?? undefined;
    fx.impacts.push({ damage: WEAPONS[useRifle.getState().weapon].damage, at: state.current.time + length / TRACER_SPEED, point: target, normal, dir: dir.clone(), surface, decal: !dynamic && !victim, target: victim });
  }

  useFrame(({ camera }, frameDelta) => {
    // a hidden tab (or a paused loop) resumes with one huge step
    const delta = Math.min(frameDelta, 0.1);
    const st = state.current;
    st.time += delta;
    const now = st.time;
    if (st.clashes !== rifleRuntime.clashes) {
      st.clashes = rifleRuntime.clashes;
      const bar = scene.getObjectByName("rifle-holder");
      if (bar?.visible) {
        const point = bar.localToWorld(v1.set(0, 0.035, 0.59));
        spawnParticles(fx.sparks, "spark", 17, point, rifleRuntime.forward, SPARK,
          { speed: 4.4, spread: 1.45, life: 0.16, size: 0.012, gravity: 7 });
      }
    }
    const {weapon,firing} = useRifle.getState();
    if (isBlade(weapon) && firing) {
      const player = usePlayerPositionStore.getState().position;
      const { yaw } = rifleRuntime.blades;
      const facing = yaw === undefined ? camera.getWorldDirection(v1) : v1.set(Math.sin(yaw), 0, Math.cos(yaw));
      if (player) bladeContacts(world, ray, SHOT_FILTER, player, facing, weapon, rifleRuntime,
        hit => impact({...hit, blade:rifleRuntime.blades.blow(weapon,rifleRuntime.attack), at:now, surface:"wall", decal:false}));
      const { blades } = rifleRuntime;
      if (player && blades.slam && !blades.landed && rifleRuntime.sinceShot >= CUT_TIME) {
        blades.landed = true;
        // The landing itself arrests the blade, whether or not it met anybody.
        if (blades.plunge) rifleRuntime.bite = Math.max(rifleRuntime.bite, 0.12);
        slam(player, facing, blades.plunge ? Math.min(1, blades.drop / 5) : 0);
      }
    }
    if (boot.hit) {
      boot.hit = false;
      const player = usePlayerPositionStore.getState().position;
      if (player) kickContact(world, ray, SHOT_FILTER, player, camera.getWorldDirection(v1));
    }
    if (rifleRuntime.cut) {
      rifleRuntime.cut = false;
      const player = usePlayerPositionStore.getState().position;
      if (player && rifleRuntime.kick === "push") {
        kickContact(world, ray, SHOT_FILTER, player, camera.getWorldDirection(v1));
      } else if (player && rifleRuntime.kick) {
        crowdKick(world, ray, SHOT_FILTER, player, camera.getWorldDirection(v1), rifleRuntime.kick)?.push();
      } else if (player) {
        const hit = sawContact(world, ray, SHOT_FILTER, player, camera.getWorldDirection(v1), camera.getWorldPosition(v2),
          rifleRuntime.attack, rifleRuntime.groundCut?.target);
        if (hit) impact({ ...hit, at: now, surface: "wall", decal: false });
      }
    }
    // a long frame can hold more than one round
    while (st.shots < rifleRuntime.shots) {
      st.shots++;
      fire(camera);
      recoil.brace = stance.brace;
      if (useRifle.getState().weapon !== "flamethrower") recoil.fire(useRifle.getState().aiming);
    }

    casings.step(delta, onCasing);
    blood.step(delta, camera);
    for (const t of fx.tracers) {
      if (!t.mesh.visible) continue;
      const travelled = (now - t.start) * TRACER_SPEED + 0.6;
      const head = Math.min(t.length, travelled);
      const tail = Math.min(t.length, Math.max(0, travelled - TRACER_LENGTH));
      if (tail >= t.length - 0.01) { t.mesh.visible = false; continue; }
      t.mesh.position.copy(t.from).addScaledVector(t.dir, (head + tail) / 2);
      t.mesh.quaternion.setFromUnitVectors(Z, t.dir);
      t.mesh.scale.set(0.014, 0.014, Math.max(0.01, head - tail));
    }

    for (const cut of fx.cuts) {
      if (!cut.mesh.visible) continue;
      cut.age += delta;
      const k = cut.age / CUT_FLASH;
      if (k >= 1) { cut.mesh.visible = false; continue; }
      cut.mesh.quaternion.setFromUnitVectors(Z, cut.dir);
      const width = 0.075 * (1 - k) ** 1.5;
      cut.mesh.scale.set(width, width, cut.size * (0.65 + 0.5 * Math.sqrt(k)));
    }

    for (let i = fx.impacts.length - 1; i >= 0; i--) {
      if (fx.impacts[i].at > now) continue;
      impact(fx.impacts[i]);
      fx.impacts.splice(i, 1);
    }

    for (const p of fx.puffs) {
      if (!p.mesh.visible) continue;
      p.age += delta;
      const k = p.age / p.life;
      if (k >= 1) { p.mesh.visible = false; continue; }
      p.vel.multiplyScalar(Math.exp(-3 * delta));
      p.vel.y += 0.25 * delta; // warm dust drifts up a little
      p.mesh.position.addScaledVector(p.vel, delta);
      p.mesh.quaternion.copy(camera.quaternion);
      p.mesh.scale.setScalar(p.size + p.grow * Math.sqrt(k));
      p.material.opacity = p.alpha * (1 - k) * Math.min(1, k * 12);
    }

    const step = (mesh: InstancedMesh, list: Particle[], stretch: boolean) => {
      let live = false;
      list.forEach((p, i) => {
        if (p.age >= p.life) return;
        live = true;
        p.age += delta;
        if (p.age >= p.life) { mesh.setMatrixAt(i, ZERO); return; }
        p.vel.y -= p.gravity * delta;
        p.pos.addScaledVector(p.vel, delta);
        const k = p.age / p.life;
        const size = p.size * (stretch ? 1 : 1 - k * k);
        if (stretch) {
          q1.setFromUnitVectors(Z, v1.copy(p.vel).normalize());
          s1.set(size, size, size * 8);
        } else {
          q1.setFromAxisAngle(v1.set(1, 1, 0).normalize(), p.age * 12);
          s1.setScalar(size);
        }
        mesh.setMatrixAt(i, m1.compose(p.pos, q1, s1));
        mesh.setColorAt(i, stretch ? tint.copy(p.color).lerp(black, k) : p.color);
      });
      if (live) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    };
    step(fx.grainMesh, fx.grains, false);
    step(fx.sparkMesh, fx.sparks, true);

    // Recoil on top of the follow camera, which re-aims it every frame first,
    // so the next shot's ray still starts from the unshaken view.
    recoil.update(delta);
    recoil.apply(camera);
  });

  return (
    <>
      {fx.tracers.map((t, i) => <primitive key={"t" + i} object={t.mesh} />)}
      {fx.cuts.map((c, i) => <primitive key={"c" + i} object={c.mesh} />)}
      {fx.puffs.map((p, i) => <primitive key={"p" + i} object={p.mesh} />)}
      <primitive object={casings.mesh} />
      <primitive object={fx.grainMesh} />
      <primitive object={fx.sparkMesh} />
      <primitive object={fx.holeMesh} />
      <primitive object={blood.group} />
    </>
  );
}
