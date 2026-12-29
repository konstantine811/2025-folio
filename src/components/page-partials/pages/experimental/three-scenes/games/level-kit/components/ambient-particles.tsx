import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { AdditiveBlending, Color, InstancedBufferAttribute, MathUtils, NormalBlending, PerspectiveCamera, Vector3 } from "three";
import { Sprite, SpriteNodeMaterial } from "three/webgpu";
import {
  cameraViewMatrix,
  cos,
  float,
  Fn,
  instancedBufferAttribute,
  max,
  mod,
  sin,
  smoothstep,
  uniform,
  uv,
  varying,
  vec4,
} from "three/tsl";

type AmbientParticlesProps = {
  /** number of motes */
  count?: number;
  /** size of the box around the camera the motes live in (m) */
  box?: [number, number, number];
  color?: string;
  /** base point size (px at 1 m, before perspective) */
  size?: number;
  opacity?: number;
  /** additive glow (fireflies at night) instead of soft dust */
  glow?: boolean;
  snow?: boolean;
};

/** Floating dust motes around the camera (one draw call, animated on the GPU). */
export function AmbientParticles({
  count = 700,
  box = [36, 12, 36],
  color = "#fff4dc",
  size = 34,
  opacity = 0.75,
  glow = false,
  snow = false,
}: AmbientParticlesProps) {
  const sizeHeight = useThree((s) => s.size.height);

  const { sprite, material, u } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const rand = new Float32Array(count * 4);
    for (let i = 0; i < pos.length; i++) pos[i] = Math.random();
    for (let i = 0; i < rand.length; i++) rand[i] = Math.random();
    const aPos = instancedBufferAttribute(new InstancedBufferAttribute(pos, 3), "vec3");
    const aRand = instancedBufferAttribute(new InstancedBufferAttribute(rand, 4), "vec4");

    const u = {
      time: uniform(0),
      center: uniform(new Vector3()),
      box: uniform(new Vector3()),
      /** world size of a mote at size 1 (constant on screen per depth, like the old point sprites) */
      worldSize: uniform(0.04),
      color: uniform(new Color()),
      opacity: uniform(1),
    };
    const TAU = 6.2831;
    const t = u.time;

    // slow drift: lazy horizontal sway + a gentle rise, each mote its own pace;
    // wrapped into a box around the camera: the cloud is endless, motes stay put
    // in the world while the camera moves through them
    const drifted = Fn(() => {
      const p = aPos.mul(u.box).toVar();
      p.x.addAssign(sin(t.mul(aRand.x.mul(0.25).add(0.15)).add(aRand.y.mul(TAU))).mul(0.8));
      p.z.addAssign(cos(t.mul(aRand.y.mul(0.22).add(0.12)).add(aRand.x.mul(TAU))).mul(0.8));
      if (snow) {
        p.x.addAssign(t.mul(.88));
        p.y.subAssign(t.mul(aRand.z.mul(.72).add(.44)));
      } else p.y.addAssign(t.mul(aRand.z.mul(0.12).add(0.04)));
      return p;
    })();
    const origin = u.center.sub(u.box.mul(0.5));
    const world = varying(origin.add(mod(drifted.sub(origin), u.box)), "vMoteWorld");

    // fade near the box faces (no popping on wrap), right at the lens; twinkle
    const q = world.sub(u.center).abs().div(u.box.mul(0.5));
    const edge = float(1).sub(smoothstep(0.7, 1, max(q.x, max(q.y, q.z))));
    const depth = cameraViewMatrix.mul(vec4(world, 1)).z.negate();
    const near = smoothstep(0.6, 2.5, depth);
    const twinkle = sin(t.mul(aRand.w.mul(1.6).add(0.8)).add(aRand.z.mul(TAU))).mul(0.35).add(0.65);
    const d = uv().sub(0.5).length();
    const disc = smoothstep(0.5, 0, d);

    const material = new SpriteNodeMaterial({ transparent: true, depthWrite: false });
    material.positionNode = world;
    material.scaleNode = u.worldSize.mul(aRand.w.add(0.5));
    material.colorNode = u.color;
    material.opacityNode = disc.mul(disc).mul(edge).mul(near).mul(twinkle).mul(u.opacity);

    const sprite = new Sprite(material);
    sprite.count = count;
    sprite.frustumCulled = false;
    sprite.renderOrder = 10;
    return { sprite, material, u };
  }, [count, snow]);

  useEffect(() => {
    material.blending = glow ? AdditiveBlending : NormalBlending;
    material.needsUpdate = true;
  }, [material, glow]);

  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ camera }, delta) => {
    u.time.value += Math.min(delta, 0.1);
    u.center.value.copy(camera.position);
    u.box.value.set(box[0], box[1], box[2]);
    u.color.value.set(color);
    u.opacity.value = opacity;
    // the old point size was `size` px / depth → a fixed world size
    const fov = camera instanceof PerspectiveCamera ? camera.fov : 60;
    u.worldSize.value = (size * 2 * Math.tan(MathUtils.degToRad(fov) / 2)) / Math.max(1, sizeHeight);
  });

  return <primitive object={sprite} />;
}
