import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { interactionGroups, useRapier } from "@react-three/rapier";
import { Color, InstancedMesh, Mesh, Object3D, PointLight, Quaternion, Ray, Vector3 } from "three";
import { play } from "../audio";
import { useProcessedStore, weaponRuntime } from "../store";
import { damageAgent, hitTest, hordeRuntime } from "./horde";

/**
 * The pistol's logic: LMB fires from the screen centre (works for both camera modes),
 * R reloads. Walls are hit through Rapier ray casts against the level colliders; the
 * Processed through the horde's bone-based hit test. Plus muzzle flash, sparks, blood
 * and bullet holes.
 */

const RANGE = 40;
const RAY_GROUPS = interactionGroups(0, [1]); // the level only, never the player capsule
const MAX_PARTICLES = 160;
const MAX_HOLES = 40;
const GRAVITY = -9;

type Particle = { pos: Vector3; vel: Vector3; life: number; color: Color; size: number };

function canShoot() {
  const { phase, overlay } = useProcessedStore.getState();
  return (phase === "countdown" || phase === "chaos") && !overlay && !!document.pointerLockElement;
}

export function Weapon() {
  const { world, rapier } = useRapier();
  const camera = useThree((s) => s.camera);
  const flash = useRef<PointLight>(null);
  const flashMesh = useRef<Mesh>(null);
  const sparks = useRef<InstancedMesh>(null);
  const holes = useRef<InstancedMesh>(null);
  const state = useMemo(() => ({
    particles: [] as Particle[],
    holeIndex: 0,
    flashT: 0,
    dummy: new Object3D(),
  }), []);

  useEffect(() => {
    if (sparks.current) sparks.current.count = 0;
    if (holes.current) holes.current.count = 0;
  }, []);

  useEffect(() => {
    const burst = (at: Vector3, normal: Vector3, color: string, count: number, speed: number) => {
      for (let i = 0; i < count; i++) {
        if (state.particles.length >= MAX_PARTICLES) state.particles.shift();
        const vel = normal.clone().multiplyScalar(speed * (0.4 + Math.random()))
          .add(new Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(speed));
        state.particles.push({ pos: at.clone(), vel, life: 0.35 + Math.random() * 0.4, color: new Color(color), size: 0.02 + Math.random() * 0.03 });
      }
    };

    const addHole = (at: Vector3, normal: Vector3) => {
      const mesh = holes.current;
      if (!mesh) return;
      const d = state.dummy;
      d.position.copy(at).addScaledVector(normal, 0.004);
      d.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), normal);
      d.rotateZ(Math.random() * Math.PI);
      d.scale.setScalar(0.7 + Math.random() * 0.6);
      d.updateMatrix();
      mesh.setMatrixAt(state.holeIndex % MAX_HOLES, d.matrix);
      mesh.count = Math.min(MAX_HOLES, state.holeIndex + 1);
      mesh.instanceMatrix.needsUpdate = true;
      state.holeIndex++;
    };

    const shoot = () => {
      const store = useProcessedStore.getState();
      if (!store.fire()) {
        if (store.reloadingUntil === 0) {
          play("dryFire", { volume: 0.6 });
          if (store.reload()) play("reload", { volume: 0.8 });
        }
        return;
      }
      play("shot", { volume: 0.85, jitter: 0.04 });
      weaponRuntime.kick = 1;
      state.flashT = 0.06;

      const origin = camera.getWorldPosition(new Vector3());
      const dir = camera.getWorldDirection(new Vector3());
      const ray = new Ray(origin, dir);

      const wall = world.castRayAndGetNormal(new rapier.Ray(origin, dir), RANGE, true, undefined, RAY_GROUPS);
      const wallT = wall ? wall.timeOfImpact : Infinity;

      let target: { agent: (typeof hordeRuntime.agents)[number]; t: number; head: boolean } | null = null;
      for (const agent of hordeRuntime.agents) {
        const hit = hitTest(ray, agent);
        if (hit && hit.t < wallT && (!target || hit.t < target.t)) target = { agent, ...hit };
      }

      if (target) {
        const at = ray.at(target.t, new Vector3());
        burst(at, dir.clone().negate(), "#7a0a06", target.head ? 26 : 14, 2.2);
        damageAgent(target.agent, target.head, dir);
      } else if (wall) {
        const at = ray.at(wallT, new Vector3());
        const n = new Vector3(wall.normal.x, wall.normal.y, wall.normal.z);
        burst(at, n, "#ffd27a", 8, 2.5);
        burst(at, n, "#8a8a80", 6, 1.2);
        addHole(at, n);
      }
    };

    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0 || !canShoot()) return;
      shoot();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "KeyR" || event.repeat) return;
      const { phase, overlay, reload } = useProcessedStore.getState();
      if ((phase === "countdown" || phase === "chaos") && !overlay && reload()) play("reload", { volume: 0.8 });
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [camera, rapier, world, state]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const store = useProcessedStore.getState();
    if (store.reloadingUntil > 0 && performance.now() >= store.reloadingUntil) store.finishReload();

    // Muzzle flash follows the muzzle for its few frames.
    state.flashT = Math.max(0, state.flashT - dt);
    const on = state.flashT > 0;
    if (flash.current) { flash.current.position.copy(weaponRuntime.muzzle); flash.current.intensity = on ? 6 : 0; }
    if (flashMesh.current) {
      flashMesh.current.visible = on;
      flashMesh.current.position.copy(weaponRuntime.muzzle);
      flashMesh.current.quaternion.copy(camera.quaternion);
      flashMesh.current.rotateZ(Math.random() * Math.PI);
    }

    const mesh = sparks.current;
    if (!mesh) return;
    const d = state.dummy;
    state.particles = state.particles.filter((p) => (p.life -= dt) > 0);
    state.particles.forEach((p, i) => {
      p.vel.y += GRAVITY * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.01) { p.pos.y = 0.01; p.vel.set(0, 0, 0); }
      d.position.copy(p.pos);
      d.quaternion.copy(IDENTITY);
      d.scale.setScalar(p.size * Math.min(1, p.life * 4));
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
      mesh.setColorAt(i, p.color);
    });
    mesh.count = state.particles.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return <group userData={{ camExcludeCollision: true }}>
    <pointLight ref={flash} color="#ffcf7a" intensity={0} distance={6} decay={1.5} />
    <mesh ref={flashMesh} visible={false}>
      <planeGeometry args={[0.16, 0.16]} />
      <meshBasicMaterial color="#ffe2a0" transparent opacity={0.9} depthWrite={false} />
    </mesh>
    <instancedMesh ref={sparks} args={[undefined, undefined, MAX_PARTICLES]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial />
    </instancedMesh>
    <instancedMesh ref={holes} args={[undefined, undefined, MAX_HOLES]} frustumCulled={false}>
      <circleGeometry args={[0.025, 6]} />
      <meshBasicMaterial color="#0b0a09" />
    </instancedMesh>
  </group>;
}

const IDENTITY = new Quaternion();
