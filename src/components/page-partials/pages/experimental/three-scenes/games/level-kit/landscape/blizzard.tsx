import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Color, InstancedBufferAttribute, Vector3 } from "three";
import { Sprite, SpriteNodeMaterial, type Node } from "three/webgpu";
import { atan, cameraViewMatrix, color as tint, float, instancedBufferAttribute, mod, sin, smoothstep, texture, uniform, uv, varying, vec2, vec3, vec4, type ShaderNodeObject } from "three/tsl";
import { blowStorm, setStorm, type StormLook } from "../storm";
import { openSky } from "./roofs";
import { gale, syncGale, valleyTile } from "./storm-nodes";

/** Moves the air of the level. Everything that feels the storm reads it after this. */
export function StormClock({ look }: { look?: StormLook }) {
  setStorm(look);
  useEffect(() => () => { setStorm(); syncGale(); }, []);
  useFrame((_, dt) => { blowStorm(dt); syncGale(); }, -4);
  return null;
}

/** Flakes around the face, flakes of the middle distance, and a far veil. `share` of the count in
 * World Settings, `size` in metres, `swirl`: how wide a flake circles. */
const LAYERS = [
  { box: [13, 9, 13], share: .9, size: .014, swirl: .3, speed: .42, near: [.5, 1.5], opacity: .95 },
  { box: [34, 18, 34], share: 2, size: .03, swirl: .6, speed: .5, near: [4, 8], opacity: .8 },
  { box: [84, 30, 84], share: 1.7, size: .06, swirl: 1, speed: .62, near: [13, 22], opacity: .7 },
] as const;
/** Clouds of snow dust between them. */
const PUFFS = { box: [70, 13, 70], count: 70, size: 7.5, speed: .7, near: [9, 22], opacity: .2 } as const;

/** Snow driven by the wind, in a box around the camera. One draw a layer, moved on the GPU. */
export function Blizzard({ count, color }: { count: number; color: string }) {
  const layers = useMemo(() => [...LAYERS.map(l => ({ ...l, n: Math.round(count * l.share), dust: false })),
    { ...PUFFS, n: PUFFS.count, swirl: 1.5, dust: true }].map(({ box, n, size, swirl, speed, near, opacity, dust }) => {
    const seeds = new Float32Array(n * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    const seed = instancedBufferAttribute(new InstancedBufferAttribute(seeds, 4), "vec4");
    const eye = uniform(new Vector3()), room = vec3(...box), wind = gale.wind;
    const own = seed.w.mul(.5).add(.75), t = gale.time;
    // Every flake tumbles around its own line.
    const turn = (rate: number, s: ShaderNodeObject<Node>) => sin(t.mul(rate).mul(own).add(s.mul(40)));
    const eddy = vec3(turn(2.3, seed.x).add(turn(5.1, seed.y).mul(.4)), turn(2.9, seed.z).mul(.8).add(turn(6.3, seed.x).mul(.3)), turn(1.9, seed.y).add(turn(4.7, seed.z).mul(.4))).mul(swirl);
    const blown = gale.path.mul(speed).mul(own);
    const p = seed.xyz.mul(room).add(vec3(wind.x.mul(blown), t.mul(own).mul(dust ? -.2 : -1.1), wind.y.mul(blown))).add(eddy);
    const corner = eye.sub(room.mul(.5));
    const world = varying(corner.add(mod(p.sub(corner), room)));
    const view = cameraViewMatrix.mul(vec4(world, 1)).xyz, depth = view.z.negate();
    const q = world.sub(eye).abs().div(room.mul(.5));
    const edge = smoothstep(.72, 1, q.x.max(q.y).max(q.z)).oneMinus();

    const material = new SpriteNodeMaterial({ transparent: true, depthWrite: false });
    // Many small ones, a few fat ones. Never thinner than a pixel: it would flicker.
    const wide = float(size).mul(seed.w.pow(3).mul(1.5).add(.55)).max(dust ? 0 : depth.mul(.0011));
    material.positionNode = world;
    material.rotationNode = seed.x.mul(6.28).add(dust ? seed.y.sub(.5).mul(t).mul(.3) : t.mul(seed.y.sub(.5)).mul(6));
    // A clump of crystals, a little longer one way.
    material.scaleNode = dust ? vec2(wide.mul(1.5), wide) : vec2(wide.mul(seed.z.mul(.5).add(1)), wide);
    const r = uv().sub(.5).mul(2), round = r.length();
    const soft = dust ? smoothstep(1, 0, round).mul(smoothstep(.3, .75, texture(valleyTile("snow"), uv().mul(.5).add(seed.xy)).level(4.5).b))
      : smoothstep(1, .35, round.add(sin(atan(r.y, r.x).mul(5).add(seed.w.mul(9))).mul(.06)));
    material.colorNode = tint(new Color(color));
    material.opacityNode = soft.mul(edge).mul(varying(openSky(world.add(0), dust ? 4 : .1))).mul(smoothstep(near[0], near[1], depth)).mul(opacity)
      .mul(gale.gust.mul(dust ? .9 : .4).add(dust ? .1 : .6));
    const sprite = new Sprite(material);
    sprite.count = n;
    sprite.frustumCulled = false;
    sprite.renderOrder = dust ? 9 : 10;
    sprite.raycast = () => {};
    return { sprite, material, eye };
  }), [count, color]);
  useEffect(() => () => layers.forEach(l => l.material.dispose()), [layers]);
  useFrame(({ camera }) => { for (const l of layers) l.eye.value.copy(camera.position); });
  return <>{layers.map(({ sprite }, i) => <primitive key={i} object={sprite} />)}</>;
}
