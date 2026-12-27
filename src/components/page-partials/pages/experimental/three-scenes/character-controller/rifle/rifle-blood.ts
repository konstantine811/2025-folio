import { interactionGroups, type useRapier } from "@react-three/rapier";
import { soakBlood } from "./blood-soak";
import {
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Camera,
  type Object3D,
  type Scene,
} from "three";

/**
 * Blood from a rifle round. What sells it is mostly not the mist but where
 * the blood ends up:
 * - a short, speckled mist at the wound (bigger out of the far side),
 * - drops thrown along the round's path that fall and leave stains where they land,
 * - a splatter on a wall or the ground behind the body,
 * - a wound on the body itself that keeps dripping,
 * - a wet, irregular pool that spreads under the torso once the body is down.
 */

type Physics = Pick<ReturnType<typeof useRapier>, "world" | "rapier">;

export type BloodHit = {
  /** on the body's surface */
  point: Vector3;
  /** out of the body, toward the shooter */
  normal: Vector3;
  /** the round's direction */
  dir: Vector3;
  /** the wound follows this bone */
  bone?: Object3D;
  headshot?: boolean;
  /** the body falls: a pool spreads under `torso` once it settles */
  killed?: { torso: Object3D; settled: () => boolean };
};

const WORLD = interactionGroups(0, [1]);
const HEIGHTFIELD = 7;
const MISTS = 192;
// Over 1000 on purpose. Below that, three (r177) keeps every instance matrix
// in one uniform block. That is fine on WebGPU (64 KB), but the WebGL2
// fallback often allows 16 KB, and a bigger batch then draws nothing at all.
// Above 1000 the matrices go into vertex attributes, which have no such limit.
const DROPS = 1024;
const STAINS = 4096;
const SPRAYS = 192;
const WOUNDS = 48;
const POOLS = 8;

const MIST = new Color("#bd1018");
// Kept fairly bright and saturated: ACES tone mapping and the sky reflection
// at a low view angle turn darker reds into brown that reads as shadow.
const DROP = new Color("#a0070c");
const STAIN = new Color("#8a0c0c");
const SOAKED = new Color("#700a0a");
const WOUND = new Color("#6e0b0b");
const POOL = new Color("#7a0b0b");

const UP = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const ZERO = new Matrix4().makeScale(0, 0, 0);
const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();
const q1 = new Quaternion();
const m1 = new Matrix4();
const s1 = new Vector3();
const tint = new Color();
const lateral = new Vector3(), lift = new Vector3(), jet = new Vector3();

const random = (min: number, max: number) => min + Math.random() * (max - min);
/** a random direction in a cone around `axis` */
function cone(axis: Vector3, spread: number, out: Vector3) {
  return out.set(random(-1, 1), random(-1, 1), random(-1, 1)).normalize().multiplyScalar(spread).add(axis).normalize();
}
/** plane +Z along `normal`, plane +X along `along` laid onto the surface */
function orient(normal: Vector3, along: Vector3, out: Quaternion) {
  v2.copy(along).addScaledVector(normal, -along.dot(normal));
  if (v2.lengthSq() < 1e-6) v2.set(1, 0, 0).addScaledVector(normal, -normal.x);
  v2.normalize();
  v3.crossVectors(normal, v2);
  return out.setFromRotationMatrix(m1.makeBasis(v2, v3, normal));
}

// --- textures: white shapes with alpha; the material colour tints them. A
// thicker middle is darker, a thin edge lighter, as with real wet blood.

function paper(size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  return { canvas, g: canvas.getContext("2d")! };
}
function texture(canvas: HTMLCanvasElement) {
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function blob(g: CanvasRenderingContext2D, x: number, y: number, r: number, rough: number, stretch = 1, angle = 0) {
  const waves = Array.from({ length: 5 }, (_, i) => ({ n: 2 + i * 2 + Math.floor(Math.random() * 2), amp: rough * random(0.3, 1) / (1 + i * 0.6), p: random(0, 7) }));
  g.beginPath();
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    let rr = r;
    for (const w of waves) rr += r * w.amp * Math.sin(w.n * a + w.p);
    const px = Math.cos(a) * rr * stretch, py = Math.sin(a) * rr;
    const cx = x + px * Math.cos(angle) - py * Math.sin(angle), cy = y + px * Math.sin(angle) + py * Math.cos(angle);
    if (i) g.lineTo(cx, cy);
    else g.moveTo(cx, cy);
  }
  g.closePath();
  g.fill();
}
/** darken the middle of what is already drawn */
function thicken(g: CanvasRenderingContext2D, x: number, y: number, r: number, depth: number) {
  g.globalCompositeOperation = "source-atop";
  const shade = g.createRadialGradient(x, y, 0, x, y, r);
  shade.addColorStop(0, `rgba(0,0,0,${depth})`);
  shade.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = shade;
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.globalCompositeOperation = "source-over";
}

/** a cloud of fine droplets, not smoke */
function mistTexture() {
  const { canvas, g } = paper(128);
  const core = g.createRadialGradient(64, 64, 0, 64, 64, 50);
  core.addColorStop(0, "rgba(255,255,255,0.65)");
  core.addColorStop(0.45, "rgba(255,255,255,0.3)");
  core.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = core;
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 320; i++) {
    const a = random(0, Math.PI * 2), d = Math.pow(Math.random(), 1.4) * 58;
    g.fillStyle = `rgba(255,255,255,${random(0.25, 0.85)})`;
    g.beginPath();
    g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, random(0.5, 2.2) * (1 - d / 70), 0, Math.PI * 2);
    g.fill();
  }
  return texture(canvas);
}

/** one drop that landed travelling along +X: a blob, then a short tail of beads */
function stainTexture() {
  const { canvas, g } = paper(64);
  g.fillStyle = "#fff";
  blob(g, 24, 32, 10, 0.12, 1.15);
  for (let i = 0, x = 34; i < 5; i++) {
    x += random(3, 6);
    g.beginPath();
    g.arc(x, 32 + random(-2, 2), Math.max(0.8, 3.2 - i * 0.6), 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 7; i++) {
    const a = random(-1.2, 1.2), d = random(13, 24);
    g.beginPath();
    g.arc(24 + Math.cos(a) * d, 32 + Math.sin(a) * d, random(0.6, 1.6), 0, Math.PI * 2);
    g.fill();
  }
  thicken(g, 22, 32, 11, 0.4);
  return texture(canvas);
}

/** the spray out of the far side: a mass at the left, streaks fanning to the right */
function sprayTexture() {
  const { canvas, g } = paper(256);
  g.fillStyle = "#fff";
  blob(g, 78, 128, 26, 0.22, 1.2);
  for (let i = 0; i < 9; i++) blob(g, 78 + random(-10, 40), 128 + random(-30, 30), random(5, 13), 0.3);
  for (let i = 0; i < 150; i++) {
    const a = random(-1, 1) * random(0.2, 1.1), d = 30 + Math.pow(Math.random(), 0.8) * 150;
    const r = Math.max(0.7, random(1.5, 5) * (1 - d / 220));
    const x = 78 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
    g.beginPath();
    g.ellipse(x, y, r * random(1.2, 3), r, a, 0, Math.PI * 2);
    g.fill();
  }
  thicken(g, 78, 128, 46, 0.45);
  return texture(canvas);
}

/** an entry wound: a dark hole, a ragged red rim and a run downward */
function woundTexture() {
  const { canvas, g } = paper(64);
  g.fillStyle = "rgba(255,255,255,0.95)";
  blob(g, 32, 28, 12, 0.18);
  g.beginPath();
  g.moveTo(28, 30);
  g.quadraticCurveTo(31, 46, 30, 58);
  g.lineTo(34, 58);
  g.quadraticCurveTo(35, 44, 37, 30);
  g.fill();
  g.beginPath();
  g.arc(32, 58, 2.6, 0, Math.PI * 2);
  g.fill();
  thicken(g, 32, 28, 13, 0.55);
  g.fillStyle = "rgba(12,2,2,1)";
  blob(g, 32, 28, 3.6, 0.2);
  return texture(canvas);
}

/** a spreading pool: one mass with lobes, as blood runs out on uneven ground */
function poolTexture() {
  const { canvas, g } = paper(256);
  g.fillStyle = "#fff";
  blob(g, 128, 128, 74, 0.14, 1.1);
  for (let i = 0; i < 5; i++) {
    const a = random(0, Math.PI * 2), d = random(45, 70);
    blob(g, 128 + Math.cos(a) * d * 1.1, 128 + Math.sin(a) * d, random(22, 40), 0.18);
  }
  for (let i = 0; i < 6; i++) {
    const a = random(0, Math.PI * 2), d = random(100, 118);
    g.beginPath();
    g.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, random(2, 5), 0, Math.PI * 2);
    g.fill();
  }
  thicken(g, 128, 128, 110, 0.4);
  return texture(canvas);
}

type Mist = { pos: Vector3; vel: Vector3; age: number; life: number; size: number; grow: number; alpha: number; spin: number };
type Drop = { pos: Vector3; vel: Vector3; age: number; life: number; size: number };
type Wound = { mesh: Mesh; bleed: number; next: number };
type Pool = { mesh: Mesh; settled: (() => boolean) | null; torso: Object3D | null; age: number; size: number; stretch: number };
/** A pool is a sheet of this many cells a side, laid onto the ground point by point. */
const POOL_CELLS = 10;
/** After this long (s) a pool has all but stopped spreading. */
const POOL_SPREAD = 24;
const DOWN = new Vector3(0, -1, 0);
const poolX = new Vector3(), poolY = new Vector3(), poolAt = new Vector3(), poolFrom = new Vector3(), poolCentre = new Vector3();
type Splash = { at: number; from: Vector3; dir: Vector3; size: number };

function decals(texture: CanvasTexture, count: number, roughness: number, offset: number) {
  const plane = new PlaneGeometry(1,1);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(plane.index);
  for (const [key,attr] of Object.entries(plane.attributes)) geometry.setAttribute(key,attr);
  geometry.instanceCount = count;
  const mesh = new InstancedMesh(
    geometry,
    new MeshStandardMaterial({
      map: texture, transparent: true, depthWrite: false, roughness, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset,
    }),
    count,
  );
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  // the colour attribute exists from the first frame: no shader rebuild on the first hit
  for (let i = 0; i < count; i++) {
    mesh.setMatrixAt(i, ZERO);
    mesh.setColorAt(i, STAIN);
  }
  return mesh;
}

export class BloodFx {
  readonly group = new Group();
  private time = 0;
  private readonly ray;
  private readonly textures;
  private readonly mists: Mist[];
  private readonly mistMesh: InstancedMesh;
  private readonly mistColors = new InstancedBufferAttribute(new Float32Array(MISTS * 4), 4).setUsage(DynamicDrawUsage);
  private readonly drops: Drop[];
  private readonly dropMesh: InstancedMesh;
  private readonly stains: InstancedMesh;
  private readonly sprays: InstancedMesh;
  private readonly landings: ReturnType<typeof decals>[] = [];
  private readonly soaked = new Set<string>();
  private readonly decalGeometry = new PlaneGeometry(1, 1);
  private readonly woundMaterial: MeshStandardMaterial;
  private readonly wounds: Wound[] = [];
  private readonly pools: Pool[];
  private readonly poolMaterials: MeshStandardMaterial[];
  private readonly splashes: Splash[] = [];
  /** Share of the usual size for the drops thrown now. */
  private fine = 1;
  /** Fresh wounds of the hero that still spurt. */
  private readonly leaks: { from: (out: Vector3) => Vector3; dir: Vector3; left: number; next: number }[] = [];
  private next = { mist: 0, drop: 0, stain: 0, spray: 0, pool: 0 };
  private readonly world: Physics["world"];

  constructor({ world, rapier }: Physics, private readonly scene: Scene) {
    this.world = world;
    this.ray = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.textures = { mist: mistTexture(), stain: stainTexture(), spray: sprayTexture(), wound: woundTexture(), pool: poolTexture() };
    this.group.name = "blood";

    // One draw for the whole cloud. A per-instance RGBA attribute lets each
    // billboard fade independently (three's built-in instanceColor is RGB).
    const mistQuad = new PlaneGeometry(1, 1);
    mistQuad.setAttribute("color", this.mistColors);
    this.mistMesh = new InstancedMesh(mistQuad, new MeshLambertMaterial({
      map: this.textures.mist, color: MIST, vertexColors: true, transparent: true, depthWrite: false,
    }), MISTS);
    this.mistMesh.frustumCulled = false;
    this.mistMesh.renderOrder = 4;
    this.mistMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mists = Array.from({ length: MISTS }, (_, i) => {
      this.mistMesh.setMatrixAt(i, ZERO);
      this.mistColors.setXYZW(i, 1, 1, 1, 0);
      return { pos: new Vector3(), vel: new Vector3(), age: 0, life: 0, size: 0, grow: 0, alpha: 0, spin: 0 };
    });

    // Matte on purpose: a drop this small that reflects the sky reads as a white speck.
    this.dropMesh = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshLambertMaterial(), DROPS);
    this.dropMesh.frustumCulled = false;
    this.dropMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    for (let i = 0; i < DROPS; i++) this.dropMesh.setMatrixAt(i, ZERO);
    for (let i = 0; i < DROPS; i++) this.dropMesh.setColorAt(i, DROP);
    this.drops = Array.from({ length: DROPS }, () => ({ pos: new Vector3(), vel: new Vector3(), age: 1, life: 0, size: 0 }));

    this.stains = decals(this.textures.stain, STAINS, 0.35, -4);
    this.sprays = decals(this.textures.spray, SPRAYS, 0.4, -3);
    this.woundMaterial = new MeshStandardMaterial({
      map: this.textures.wound, color: WOUND, transparent: true, depthWrite: false, roughness: 0.3, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });

    // wet on hard floors, soaked into sand
    this.poolMaterials = [0.12, 0.6].map(roughness => new MeshStandardMaterial({
      map: this.textures.pool, color: POOL, transparent: true, depthWrite: false, roughness, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    }));
    this.pools = Array.from({ length: POOLS }, (_, i) => {
      const mesh = new Mesh(new PlaneGeometry(1, 1, POOL_CELLS, POOL_CELLS), this.poolMaterials[i % 2]);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = 3;
      this.group.add(mesh);
      return { mesh, settled: null, torso: null, age: 0, size: 0, stretch: 1 };
    });
    this.group.add(this.mistMesh, this.dropMesh, this.stains, this.sprays);
  }

  /** Instanced batches are already in the scene. These variants only appear after a hit. */
  warmupMeshes() {
    return [new Mesh(this.decalGeometry, this.woundMaterial), ...this.poolMaterials.map(material => {
      const mesh = new Mesh(this.decalGeometry, material);
      mesh.receiveShadow = true;
      return mesh;
    })];
  }

  /** Streams break into beads with a common launch direction and different
   * speeds. Spread across the shot line so the target can't hide the spray. */
  private fan(point: Vector3, dir: Vector3, streams: number, power: number) {
    lateral.crossVectors(dir, UP);
    if (lateral.lengthSq() < 1e-5) lateral.set(1, 0, 0);
    lateral.normalize();
    lift.crossVectors(lateral, dir).normalize();
    for (let i = 0; i < streams; i++) {
      const angle = random(-0.48, 1.32);
      jet.copy(lateral).multiplyScalar((i % 2 ? -1 : 1) * Math.cos(angle))
        .addScaledVector(lift, Math.sin(angle)).addScaledVector(dir, random(-0.55, 0.85)).normalize();
      const speed = random(3.6, 7.6) * power;
      this.mist(point, jet, speed, 0.27 * power, 0.36, 0.82);
      for (let j = 0; j < 7; j++) {
        const size = (j < 2 ? random(0.016, 0.027) : random(0.006, 0.015)) * power;
        this.drop(point, cone(jet, 0.055 + j * 0.025, v1).multiplyScalar(speed * (1 - j * 0.11)), size);
      }
    }
  }

  /** Any wound of the hero. The camera is behind the back, so the blood goes out to
   * both sides, onto the floor behind, and spurts a few more times from the moving body. */
  hurt(from: (out: Vector3) => Vector3, dir: Vector3, heavy: boolean) {
    const point = from(new Vector3());
    // Some of it flies past the lens: large beads would look like pebbles.
    this.fine = 0.6;
    this.slash(point, dir, heavy);
    this.playerHit(point, dir.clone().negate().setY(0.5).normalize());
    this.fine = 1;
    for (let i = 0; i < (heavy ? 3 : 2); i++) {
      const spread = cone(dir, 0.5, new Vector3()).setY(random(-0.9, -0.35)).normalize();
      this.splashes.push({ at: this.time, from: point.clone(), dir: spread, size: random(0.4, 0.7) });
    }
    if (this.leaks.length > 3) this.leaks.shift();
    this.leaks.push({ from, dir: dir.clone(), left: heavy ? 5 : 3, next: 0.14 });
  }

  /** A few beats of the heart, each weaker than the last. */
  private spurt(delta: number) {
    for (let i = this.leaks.length - 1; i >= 0; i--) {
      const leak = this.leaks[i];
      if ((leak.next -= delta) > 0) continue;
      leak.next = random(0.15, 0.24);
      const point = leak.from(new Vector3()), power = 0.35 + 0.1 * leak.left;
      const jet = lateral.crossVectors(leak.dir, UP).normalize().multiplyScalar(leak.left % 2 ? 1 : -1)
        .addScaledVector(leak.dir, random(-0.7, -0.1)).setY(random(0.35, 0.9)).normalize().clone();
      this.mist(point, jet, 3 * power, 0.2, 0.3, 0.8);
      for (let k = 0; k < 12; k++) this.drop(point, cone(jet, 0.22, v1).multiplyScalar(random(1.6, 4.4) * power), random(0.008, 0.02));
      if (!--leak.left) this.leaks.splice(i, 1);
    }
  }

  /** Keep the near-camera spray short enough to see the next shot. */
  private playerHit(point: Vector3, dir: Vector3) {
    this.fan(point, dir, 10, 0.78);
  }

  /** A rake throws blood across the torso. A two-handed landing throws
   * two fans down and out. Reuse the rifle batches and floor contacts. */
  slash(point: Vector3, direction: Vector3, heavy: boolean) {
    this.fan(point, direction, heavy ? 16 : 10, heavy ? 1.1 : 0.95);
    const across = v2.set(direction.z, 0, -direction.x).normalize();
    for (let side = heavy ? -1 : 1; side <= 1; side += 2) {
      const sweep = v3.copy(direction).multiplyScalar(0.6).addScaledVector(across, side)
        .setY(heavy ? -0.42 : 0.16).normalize();
      for (let i = 0; i < 6; i++) {
        this.mist(point, cone(sweep, 0.8, v1), random(2, 5), 0.35, 0.48, 0.94);
      }
      for (let i = 0; i < 24; i++) {
        this.drop(point, cone(sweep, 0.65, v1).multiplyScalar(random(1.5, 5)), random(0.01, 0.025));
      }
    }
    for (let i = 0; i < 10; i++) {
      this.drop(point, v1.set(random(-0.6, 0.6), random(-2, -0.3), random(-0.6, 0.6)), random(0.008, 0.017));
    }
  }

  burst(point: Vector3) {
    // The torso may already be on the ground. Fan out and up so the
    // existing droplet collision pass can paint the surrounding surfaces.
    for (let i = 0; i < 14; i++) this.mist(point, cone(UP, 1.4, v1), random(2, 5), 0.4, 0.55, 0.85);
    for (let i = 0; i < 54; i++) {
      this.drop(point, cone(UP, 1.65, v1).multiplyScalar(random(1, 4)), random(0.009, 0.023));
    }
  }

  /** Also runs for area damage, which does not pass through rifle impacts. */
  rupture(point: Vector3, dir: Vector3) {
    this.fan(point, dir, 10, 1.32);
    for (let i=0;i<5;i++) {
      const angle = i*2.4 + random(-.4,.4);
      const spread = new Vector3(Math.sin(angle),random(-1.55,.28),Math.cos(angle)).normalize();
      this.splashes.push({ at:this.time, from:point.clone(), dir:spread, size:random(.85,1.36) });
    }
  }

  /** Persistent wet marks under detached parts. Nearby deposits coalesce,
   * independently of the rolling budget for individual airborne droplets. */
  landing(from: Vector3, radius: number) {
    const hit = this.cast(from, DOWN, radius + .29);
    if (!hit || hit.normal.y < .55) return false;
    const point = from.clone().addScaledVector(DOWN, hit.toi);
    const key = [point.x,point.y,point.z].map(v=>Math.round(v*3)).join("/");
    if (this.soaked.has(key)) return true;
    this.soaked.add(key);
    const angle = random(0,Math.PI*2);
    orient(hit.normal,v1.set(Math.cos(angle),0,Math.sin(angle)),q1);
    const size = radius*random(4.3,6.2), width = size*random(1,1.48);
    const fit = [1,.6,.32].find(k=>this.rests(point,q1,hit.normal,width*k,size*k)) ?? .15;
    soakBlood(this.scene,point,size*fit*.47);
    const capacity = 1024;
    let page = this.landings[this.landings.length-1];
    if (!page || page.geometry.instanceCount===capacity) {
      const mesh = decals(this.textures.pool,capacity,.26,-5);
      mesh.name = "Blood · fragment pools";
      // Keep mesh.count fixed for Three's instance buffer allocation.
      mesh.geometry.instanceCount = 0;
      this.group.add(mesh);
      this.landings.push(mesh);
      page = mesh;
    }
    m1.compose(point.addScaledVector(hit.normal,.006),q1,s1.set(width*fit,size*fit,1));
    const i=page.geometry.instanceCount++;
    page.setMatrixAt(i,m1);
    page.setColorAt(i,tint.set("#b60911").multiplyScalar(random(.48,1)));
    page.instanceMatrix.needsUpdate = true;
    page.instanceColor!.needsUpdate = true;
    return true;
  }

  cut({ point, killed }: Omit<BloodHit, "dir">, dir: Vector3) {
    this.slash(point, dir, false);
    if (killed) {
      this.burst(point);
      this.pool(killed, false);
    }
  }

  hit({ point, normal, dir, bone, headshot = false, killed }: BloodHit) {
    const scale = headshot ? 1.5 : killed ? 1.25 : 1;
    this.fan(point, dir, headshot ? 22 : killed ? 18 : 14, headshot || killed ? 1.15 : 1);
    // a burst back toward the shooter, and the bulk out of the far side
    for (let i = 0; i < 8; i++) this.mist(point, cone(normal, 0.9, v1), random(1.4, 3.4), 0.32 * scale, 0.42, 0.92);
    for (let i = 0; i < (headshot ? 12 : 8); i++) {
      this.mist(v2.copy(point).addScaledVector(dir, 0.12), cone(dir, 0.95, v1), random(3, 6.5) * scale, 0.45 * scale, 0.56, 0.86);
    }
    // what is left hangs in the air as a thin red haze and settles
    for (let i = 0; i < 3; i++) this.mist(point, cone(UP, 1.2, v1), random(0.2, 0.5), 0.4 * scale, 1.1, 0.3);
    // a fast, thin jet along the round, heavier drops that arc down, and spatter back at the shooter
    for (let i = 0; i < 24 * scale; i++) this.drop(point, cone(dir, 0.2, v1).multiplyScalar(random(7, 11)), random(0.007, 0.013));
    for (let i = 0; i < 42 * scale; i++) this.drop(point, cone(dir, 0.84, v1).multiplyScalar(random(2, 7.5)), random(0.011, 0.029));
    for (let i = 0; i < 22; i++) this.drop(point, cone(normal, 1.1, v1).multiplyScalar(random(1.4, 4.8)), random(0.009, 0.02));

    // the spray lands on whatever is just behind: the wall, or the ground at an angle
    for (let i = 0; i < (headshot ? 5 : 3); i++) {
      const spread = cone(dir, 0.28, new Vector3()).addScaledVector(UP, -0.1).normalize();
      this.splashes.push({ at: this.time, from: point.clone().addScaledVector(dir, 0.05), dir: spread, size: random(0.46, 0.75) * scale });
    }

    if (bone) this.wound(point, normal, bone, killed ? 9 : 4, headshot ? 0.075 : 0.065);
    if (killed) this.pool(killed, headshot);
  }

  private pool(killed: NonNullable<BloodHit["killed"]>, headshot: boolean) {
    const pool = this.pools[this.next.pool++ % POOLS];
    pool.mesh.visible = false;
    pool.torso = killed.torso;
    pool.settled = killed.settled;
    pool.age = 0;
    pool.size = random(0.62, 0.85) * (headshot ? 0.85 : 1);
    pool.stretch = random(1, 1.3);
  }

  private mist(at: Vector3, dir: Vector3, speed: number, size: number, life: number, alpha: number) {
    const p = this.mists[this.next.mist++ % MISTS];
    p.pos.copy(at);
    p.vel.copy(dir).multiplyScalar(speed);
    p.age = 0;
    p.life = life * random(0.8, 1.2);
    p.size = size * random(0.7, 1.1);
    p.grow = size * random(1.6, 2.6);
    p.alpha = alpha;
    p.spin = random(0, Math.PI * 2);
  }

  private drop(at: Vector3, vel: Vector3, size: number) {
    size *= this.fine;
    const d = this.drops[this.next.drop++ % DROPS];
    d.pos.copy(at);
    d.vel.copy(vel);
    d.age = 0;
    d.life = 2.5;
    d.size = size;
  }

  private stain(point: Vector3, normal: Vector3, along: Vector3, size: number, stretch: number, sand: boolean) {
    const i = this.next.stain++ % STAINS;
    orient(normal, along, q1);
    // Retain the sparse spray pattern on porous surfaces.
    if (i % 3 === 0) soakBlood(this.scene, point, size * stretch * 0.9, 0.8);
    m1.compose(v1.copy(point).addScaledVector(normal, 0.004), q1, s1.set(size * stretch, size, 1));
    this.stains.setMatrixAt(i, m1);
    this.stains.setColorAt(i, tint.copy(sand ? SOAKED : STAIN).offsetHSL(0, 0, random(-0.03, 0.03)));
    this.stains.instanceMatrix.needsUpdate = true;
    if (this.stains.instanceColor) this.stains.instanceColor.needsUpdate = true;
  }

  private wound(point: Vector3, normal: Vector3, bone: Object3D, bleed: number, size: number) {
    const mesh = new Mesh(this.decalGeometry, this.woundMaterial);
    mesh.renderOrder = 4;
    mesh.position.copy(point).addScaledVector(normal, 0.004);
    // the run of blood points down the body
    orient(normal, v1.crossVectors(UP, normal).lengthSq() > 1e-4 ? v1.normalize() : v1.set(1, 0, 0), mesh.quaternion);
    mesh.scale.setScalar(size);
    bone.attach(mesh);
    this.wounds.push({ mesh, bleed, next: random(0.1, 0.3) });
    if (this.wounds.length > WOUNDS) this.wounds.shift()!.mesh.removeFromParent();
  }

  /**
   * Lay the pool's sheet onto the ground around `centre`: every point drops onto what
   * is under it, so on a slope, a ledge or broken rock the blood follows the surface
   * instead of hanging over it as a flat plate.
   */
  private drape(p: Pool, centre: Vector3, frame: Quaternion, normal: Vector3) {
    const position = p.mesh.geometry.getAttribute("position");
    const row = POOL_CELLS + 1;
    poolX.set(1, 0, 0).applyQuaternion(frame).multiplyScalar(p.size * p.stretch * 2);
    poolY.set(0, 1, 0).applyQuaternion(frame).multiplyScalar(p.size * 2);
    for (let i = 0; i < position.count; i++) {
      poolAt.copy(centre).addScaledVector(poolX, (i % row) / POOL_CELLS - 0.5)
        .addScaledVector(poolY, 0.5 - Math.floor(i / row) / POOL_CELLS);
      const ground = this.cast(poolFrom.copy(poolAt).setY(poolAt.y + 0.6), DOWN, 3);
      if (ground) poolAt.copy(poolFrom).addScaledVector(DOWN, ground.toi).addScaledVector(ground.normal, 0.008);
      else poolAt.addScaledVector(normal, 0.008);
      position.setXYZ(i, poolAt.x, poolAt.y, poolAt.z);
    }
    position.needsUpdate = true;
    p.mesh.geometry.computeVertexNormals();
  }

  /** Is there ground under the body of a flat mark of this size? */
  private rests(point: Vector3, frame: Quaternion, normal: Vector3, width: number, height: number) {
    poolX.set(1, 0, 0).applyQuaternion(frame).multiplyScalar(width * 0.36);
    poolY.set(0, 1, 0).applyQuaternion(frame).multiplyScalar(height * 0.36);
    poolAt.copy(normal).negate();
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      poolFrom.copy(point).addScaledVector(poolX, x).addScaledVector(poolY, y).addScaledVector(normal, 0.12);
      const ground = this.cast(poolFrom, poolAt, 0.24);
      if (!ground) return false;
    }
    return true;
  }

  private cast(from: Vector3, dir: Vector3, length: number) {
    this.ray.origin = from;
    this.ray.dir = dir;
    const hit = this.world.castRayAndGetNormal(this.ray, length, true, undefined, WORLD);
    if (!hit) return null;
    const normal = new Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
    if (normal.lengthSq() < 0.25) normal.copy(UP);
    if (normal.dot(dir) > 0) normal.negate();
    return { toi: hit.timeOfImpact, normal, sand: hit.collider.shapeType() === HEIGHTFIELD };
  }

  step(delta: number, camera: Camera) {
    this.time += delta;
    this.spurt(delta);
    let mistChanged = false;
    for (let i = 0; i < this.mists.length; i++) {
      const p = this.mists[i];
      if (p.age >= p.life) continue;
      mistChanged = true;
      p.age += delta;
      const k = p.age / p.life;
      if (k >= 1) {
        this.mistMesh.setMatrixAt(i, ZERO);
        continue;
      }
      // fast out, stops in the air, then settles a little
      p.vel.multiplyScalar(Math.exp(-7 * delta));
      p.vel.y -= 0.9 * delta;
      p.pos.addScaledVector(p.vel, delta);
      q1.setFromAxisAngle(Z, p.spin).premultiply(camera.quaternion);
      s1.setScalar(p.size + p.grow * (1 - Math.pow(1 - k, 3)));
      this.mistMesh.setMatrixAt(i, m1.compose(p.pos, q1, s1));
      this.mistColors.setW(i, p.alpha * Math.pow(1 - k, 1.5) * Math.min(1, k * 20));
    }
    if (mistChanged) {
      this.mistMesh.instanceMatrix.needsUpdate = true;
      this.mistColors.needsUpdate = true;
    }

    let live = false;
    this.drops.forEach((d, i) => {
      if (d.age >= d.life) return;
      live = true;
      d.age += delta;
      // Air slows the fine spray faster than the heavier centre of a jet.
      d.vel.multiplyScalar(1 / (1 + delta * 0.019 / d.size));
      d.vel.y -= 9.8 * delta;
      const speed = d.vel.length();
      const step = speed * delta;
      const hit = step > 1e-5 ? this.cast(d.pos, v1.copy(d.vel).divideScalar(speed), step + d.size) : null;
      if (hit || d.age >= d.life) {
        if (hit) {
          // a faster, flatter drop smears further
          const point = d.pos.clone().addScaledVector(v1, hit.toi);
          const slide = 1 - Math.abs(v1.dot(hit.normal));
          this.stain(point, hit.normal, d.vel, d.size * random(4, 6), 1 + slide * Math.min(2.5, speed * 0.3), hit.sand);
        }
        d.age = d.life;
        this.dropMesh.setMatrixAt(i, ZERO);
        return;
      }
      d.pos.addScaledVector(d.vel, delta);
      q1.setFromUnitVectors(Z, v1.copy(d.vel).divideScalar(speed || 1));
      const stretch = 1 + Math.min(4, speed * 0.52) / (1 + 9 * d.age * d.age);
      this.dropMesh.setMatrixAt(i, m1.compose(d.pos, q1, s1.set(d.size, d.size, d.size * stretch)));
    });
    if (live) this.dropMesh.instanceMatrix.needsUpdate = true;

    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const s = this.splashes[i];
      const hit = this.cast(s.from, s.dir, 3.5);
      // the spray takes a moment to get there
      if (hit && this.time - s.at < hit.toi / 9) continue;
      this.splashes.splice(i, 1);
      if (!hit) continue;
      const point = s.from.clone().addScaledVector(s.dir, hit.toi);
      const j = this.next.spray++ % SPRAYS;
      // further away, wider and thinner
      const size = s.size * (0.75 + hit.toi * 0.35);
      const slide = 1 - Math.abs(s.dir.dot(hit.normal));
      orient(hit.normal, s.dir, q1);
      // A flat mark that reaches past the edge of a rock would hang in the air: shrink it to what holds it.
      const fit = [1, 0.6, 0.35].find(k => this.rests(point, q1, hit.normal, size * (1 + slide * 0.8) * k, size * k)) ?? 0.2;
      soakBlood(this.scene, point, size * fit * 0.5, 0.9);
      m1.compose(point.addScaledVector(hit.normal, 0.005), q1, s1.set(size * (1 + slide * 0.8) * fit, size * fit, 1));
      this.sprays.setMatrixAt(j, m1);
      this.sprays.setColorAt(j, hit.sand ? SOAKED : STAIN);
      this.sprays.instanceMatrix.needsUpdate = true;
      if (this.sprays.instanceColor) this.sprays.instanceColor.needsUpdate = true;
    }

    for (const w of this.wounds) {
      if (w.bleed <= 0 || !w.mesh.parent) continue;
      w.bleed -= delta;
      if ((w.next -= delta) > 0) continue;
      w.next = random(0.25, 0.6);
      // An invisible ancestor means the body has broken apart.
      w.mesh.traverseAncestors(node => { if (!node.visible) w.bleed = 0; });
      if (w.bleed <= 0) {
        w.mesh.removeFromParent();
        continue;
      }
      w.mesh.getWorldPosition(v2);
      this.drop(v2, v1.set(random(-0.15, 0.15), random(-0.3, 0), random(-0.15, 0.15)), random(0.004, 0.007));
    }

    for (const p of this.pools) {
      if (p.settled) {
        if (!p.settled() || !p.torso) continue;
        p.settled = null;
        p.torso.getWorldPosition(v2);
        const hit = this.cast(v2.setY(v2.y + 0.6), v3.set(0, -1, 0), 3);
        if (!hit) continue;
        // under the torso, along the body
        poolCentre.copy(v2).addScaledVector(v3, hit.toi);
        orient(hit.normal, v1.set(Math.random() - 0.5, 0, Math.random() - 0.5), q1);
        this.drape(p, poolCentre, q1, hit.normal);
        soakBlood(this.scene, poolCentre, p.size * 0.9);
        p.mesh.material = this.poolMaterials[hit.sand ? 1 : 0];
        p.mesh.visible = true;
        p.age = 0;
      }
      if (!p.mesh.visible || !p.torso) continue;
      p.age += delta;
      if (p.age - delta > POOL_SPREAD) continue;
      // Quick at first, then slower as it thins out. The sheet already lies on the
      // ground at its full size: the blood spreads across it by drawing the texture larger.
      const zoom = 1 / Math.max(0.01, 1 - Math.exp(-p.age / 3.2));
      const uv = p.mesh.geometry.getAttribute("uv");
      const row = POOL_CELLS + 1;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, 0.5 + ((i % row) / POOL_CELLS - 0.5) * zoom, 0.5 + (0.5 - Math.floor(i / row) / POOL_CELLS) * zoom);
      }
      uv.needsUpdate = true;
    }
  }

  dispose() {
    for (const w of this.wounds) w.mesh.removeFromParent();
    this.wounds.length = this.leaks.length = 0;
    for (const t of Object.values(this.textures)) t.dispose();
    for (const mesh of [this.mistMesh, this.dropMesh, this.stains, this.sprays, ...this.landings]) {
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial | MeshLambertMaterial).dispose();
      mesh.dispose();
    }
    this.soaked.clear();
    this.landings.length = 0;
    this.decalGeometry.dispose();
    for (const pool of this.pools) pool.mesh.geometry.dispose();
    this.woundMaterial.dispose();
    for (const m of this.poolMaterials) m.dispose();
  }
}
