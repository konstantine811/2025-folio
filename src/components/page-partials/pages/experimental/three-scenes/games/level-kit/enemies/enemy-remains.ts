import {
  Bone, type Camera, Color, DynamicDrawUsage, Frustum, Group, InstancedMesh, MathUtils,
  Matrix4, MeshBasicMaterial, OctahedronGeometry, Quaternion, Skeleton, SkinnedMesh, Sphere, Vector3,
} from "three";
import type { BloodFx } from "../../../character-controller/rifle/rifle-blood";
import { fracture } from "./enemy-fracture";
import type { EnemyFall } from "./enemy-fall";
import { ENEMY_KINDS } from "./enemy-kinds";

const MAX_FALLEN = 50;
const MAX_FULL_BREAKUPS = 3;
const random = MathUtils.randFloat;
const CELL = { guard: 0.16, robot: 0.18, stalker: 0.24, dummy: 0.16 };
const DUST_PER_SHARD = 6;
const METAL = [0x343d46, 0x747f87, 0xff8125, 0xffdc80];
const ORGANIC = [0x331319, 0x651118, 0xa31916, 0xe34520];

function shard(center: Vector3, origin: Vector3) {
  const bone = new Bone();
  bone.position.copy(center);
  bone.updateMatrixWorld();
  const away = center.clone().sub(origin);
  const distance = away.length();
  const velocity = away.setY(0).normalize().multiplyScalar(random(0.35, 1.6));
  velocity.addScaledVector(new Vector3().randomDirection(), 0.55).setY(random(1.25, 3.1));
  return {
    bone, center, velocity, axis: new Vector3().randomDirection(), spin: random(2, 10),
    delay: Math.min(distance, 1.6) * 0.15 + random(0, 0.07), life: random(0.62, 1.03),
  };
}
type Shard = ReturnType<typeof shard>;

class Breakup {
  readonly group = new Group();
  private readonly shards: Shard[] = [];
  private readonly pieces: SkinnedMesh[] = [];
  private readonly skeleton?: Skeleton;
  private readonly dust: InstancedMesh<OctahedronGeometry, MeshBasicMaterial>;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly scale = new Vector3();
  private readonly rotation = new Quaternion();
  private age = 0;

  constructor(fall: EnemyFall, origin: Vector3, detailed: boolean) {
    const size = CELL[fall.kind];
    const cells = new Map<number, number>();
    const cellAt = (p: Vector3) => {
      const x = Math.round((p.x - origin.x) / size);
      const y = Math.round((p.y - origin.y) / size);
      const z = Math.round((p.z - origin.z) / size);
      const key = (x * 256 + y) * 256 + z;
      let i = cells.get(key);
      if (i === undefined) {
        i = this.shards.length;
        cells.set(key, i);
        this.shards.push(shard(new Vector3(x, y, z).multiplyScalar(size).add(origin), origin));
      }
      return i;
    };
    fall.model.traverseVisible(node => {
      // For simultaneous retirements emit dust along the pose without
      // copying and fracturing another entire skinned mesh in this frame.
      if (!detailed) {
        if (node instanceof Bone) cellAt(this.position.setFromMatrixPosition(node.matrixWorld));
        return;
      }
      if (!(node instanceof SkinnedMesh) || !node.layers.isEnabled(0)) return;
      if (!Array.isArray(node.material) && node.material.name === "outline") return;
      this.pieces.push(fracture(node, cellAt));
    });
    // Three includes the bone count in its WebGPU pipeline key. Pad
    // unused slots so a new pose doesn't compile another shader variant.
    if (detailed) {
      const bones = this.shards.map(s => s.bone);
      if (bones.length) while (bones.length < 256) bones.push(bones[0]);
      this.skeleton = new Skeleton(bones);
      for (const mesh of this.pieces) {
        mesh.bind(this.skeleton, new Matrix4());
        this.group.add(mesh);
      }
    } else {
      // With no solid pieces to cover the transition, start dust immediately.
      for (const s of this.shards) s.delay = 0;
    }
    // r177 sizes the instance buffer at first draw. Keep its count fixed
    // and above 1000 to use vertex attributes even on the WebGL2 backend.
    const count = Math.max(1024, DUST_PER_SHARD * this.shards.length);
    const dust = new InstancedMesh(new OctahedronGeometry(), new MeshBasicMaterial(), count);
    const palette = ENEMY_KINDS[fall.kind].remains === "metal" ? METAL : ORGANIC;
    const color = new Color();
    for (let i = 0; i < count; ++i) dust.setColorAt(i, color.setHex(palette[i % palette.length]));
    dust.visible = false;
    dust.frustumCulled = false;
    dust.instanceMatrix.setUsage(DynamicDrawUsage);
    this.dust = dust;
    this.group.add(dust);
  }

  step(dt: number) {
    this.age += dt;
    let active = false;
    const { dust, position, scale, rotation, matrix } = this;
    const dustStart = this.skeleton ? 0.38 : 0;
    let drawn = 0;
    let solid = false;
    for (const s of this.shards) {
      const t = this.age - s.delay;
      if (t < 0) {
        active = solid = true;
        continue;
      }
      if (t > s.life + 0.85) continue;
      active = true;
      if (t < s.life) solid = true;
      const { bone, velocity } = s;
      const flight = Math.min(t, s.life);
      bone.position.copy(s.center).addScaledVector(velocity, (1 - Math.exp(-2 * flight)) / 2);
      // One short arc and bounce relative to each fragment's resting height.
      const bounce = flight - velocity.y / 4.9;
      const rise = bounce < 0 ? flight * (velocity.y - 4.9 * flight) : bounce * (velocity.y * 0.33 - 4.9 * bounce);
      bone.position.y = s.center.y + Math.max(0, rise);
      bone.quaternion.setFromAxisAngle(s.axis, s.spin * flight);
      bone.scale.setScalar(1 - MathUtils.smoothstep(t / s.life, 0.32, 1));
      bone.updateMatrixWorld();

      // Shed flecks while the larger piece shrinks, then carry them upward.
      for (let j = 0; j < DUST_PER_SHARD; j++) {
        const k = (t - s.life * (dustStart + 0.1 * j)) / 0.85;
        if (k <= 0 || k >= 1) continue;
        const a = j * 2.4 + s.spin + k * 1.7;
        const r = 0.035 + k * (0.12 + Math.abs(s.axis.x) * 0.26);
        position.set(r * Math.cos(a) + 0.24 * k, k * (0.42 + j * 0.13), r * Math.sin(a)).add(bone.position);
        rotation.setFromAxisAngle(s.axis, a + k * s.spin);
        scale.set(0.016, 0.031, 0.014).multiplyScalar(Math.sin(Math.PI * k) * (1 - 0.5 * k));
        dust.setMatrixAt(drawn++, matrix.compose(position, rotation, scale));
      }
    }
    for (const mesh of this.pieces) mesh.visible = solid;
    dust.visible = drawn > 0;
    dust.instanceMatrix.array.fill(0, drawn * 16);
    dust.instanceMatrix.needsUpdate = true;
    return active;
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of this.pieces) mesh.geometry.dispose();
    this.skeleton?.dispose();
    this.dust.geometry.dispose();
    this.dust.material.dispose();
    this.dust.dispose();
  }
}

export class EnemyRemains {
  readonly group = new Group();
  private readonly effects = new Set<Breakup>();
  private readonly frustum = new Frustum();
  private readonly projection = new Matrix4();
  private readonly bounds = new Sphere(new Vector3(), 3);

  constructor(private readonly fallen: Set<EnemyFall>) {
    this.group.userData.camExcludeCollision = true;
  }

  step(dt: number, blood: BloodFx | null, camera?: Camera) {
    // Falls into the void dispose themselves. Free those slots before
    // choosing the oldest body so they never displace a body on the map.
    for (const fall of this.fallen) {
      if (!fall.model.visible) this.fallen.delete(fall);
    }
    if (this.fallen.size > MAX_FALLEN) {
      if (camera) {
        this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        this.frustum.setFromProjectionMatrix(this.projection, camera.coordinateSystem);
      }
      // Set insertion order records deaths, even after a player wakes a body.
      let detailed = this.effects.size < MAX_FULL_BREAKUPS;
      for (const fall of this.fallen) {
        if (this.fallen.size <= MAX_FALLEN) break;
        this.fallen.delete(fall);
        const torso = fall.model.getObjectByName("mixamorigSpine1") ?? fall.model;
        const origin = torso.getWorldPosition(this.bounds.center);
        if (!camera || this.frustum.intersectsSphere(this.bounds)) {
          fall.model.updateMatrixWorld(true);
          const effect = new Breakup(fall, origin, detailed);
          detailed = false;
          this.group.add(effect.group);
          this.effects.add(effect);
          if (ENEMY_KINDS[fall.kind].remains === "organic") blood?.burst(origin.clone());
        }
        fall.retire();
      }
    }
    for (const effect of this.effects) {
      if (effect.step(dt)) continue;
      this.effects.delete(effect);
      effect.dispose();
    }
  }

  dispose() {
    for (const effect of this.effects) effect.dispose();
    this.effects.clear();
  }
}
