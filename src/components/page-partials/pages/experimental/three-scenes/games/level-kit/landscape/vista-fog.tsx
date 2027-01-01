import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";
import { PerspectiveCamera, type Node, type Scene } from "three/webgpu";
import { cameraPosition, color, dot, exp, float, fog, fract, mix, positionWorld, screenCoordinate, smoothstep, texture, uniform, vec2, vec3, type ShaderNodeObject } from "three/tsl";
import { gale, valleyTile } from "./storm-nodes";
import { sunDirection, type LevelEnvironment, type VistaLook } from "../level-environment";

/** Mist towards the sun is warmer. The sky meets the land in the same colour. */
export const airColor = (ray: ShaderNodeObject<Node>, sun: [number, number, number], skyColor: string, sunColor: string) =>
  mix(color(skyColor), color(sunColor), smoothstep(.2, 1, dot(ray, vec3(...sun))).pow(2).mul(.35));

/** Air for a view of a kilometre: thin haze everywhere, thick mist that lies
 * in the hollows, and a warmer tint towards the sun. Replaces the plain fog. */
export function VistaFog({ env, vista, editor }: { env: LevelEnvironment; vista: VistaLook; editor: boolean }) {
  const scene = useThree(s => s.scene) as Scene & { fogNode: Node | null };
  const camera = useThree(s => s.camera);
  const [x, y, z] = sunDirection(env);
  const { skyColor, sunColor } = env;
  const u = useMemo(() => ({ haze: uniform(0), mist: uniform(0), level: uniform(0), depth: uniform(1) }), []);
  u.level.value = vista.level;
  u.depth.value = vista.depth;

  const node = useMemo(() => {
    const path = positionWorld.sub(cameraPosition), far = path.length();
    const haze = u.haze.mul(far).pow(2);
    // Density falls off as exp(-height). Its mean along the ray has a closed
    // form, except on a level ray, where both ends are the same.
    const eye = cameraPosition.y.sub(u.level).div(u.depth).max(-4), end = positionWorld.y.sub(u.level).div(u.depth).max(-4);
    const climb = end.sub(eye), level = climb.abs().lessThan(.01);
    const mean = level.select(exp(eye.negate()), exp(eye.negate()).sub(exp(end.negate())).div(level.select(float(1), climb)));
    const thick = u.mist.mul(far).mul(mean);
    // Sheets of snow in the air between the eye and the surface, carried by the wind.
    const tile = valleyTile("snow"), at = cameraPosition.add(path.div(far.max(.001)).mul(far.min(34)));
    const along = at.xz.dot(gale.wind), across = at.xz.dot(vec2(gale.wind.y.negate(), gale.wind.x));
    const drift = texture(tile, vec2(along.sub(gale.path).div(64), across.add(at.y.mul(1.7)).div(42))).level(4.5).b
      .add(texture(tile, vec2(along.sub(gale.path.mul(1.25)).div(128), across.sub(at.y.mul(2.6)).div(64))).level(4).b).sub(.95);
    // Gaps between the sheets stay shallow, or they read as dark ropes in the air.
    const sheet = drift.max(drift.mul(.2));
    const snow = gale.power.mul(far).mul(gale.gust.mul(.0012).add(.0003)).mul(sheet.mul(gale.gust.mul(1.3).add(.7)).add(1).max(.25))
      .add(gale.power.mul(smoothstep(4, 30, far)).mul(gale.gust).mul(sheet.max(0)).mul(.22));
    // Breaks up the steps of an 8-bit sky.
    const q = screenCoordinate.xy, grain = fract(fract(q.x.mul(.06711056).add(q.y.mul(.00583715))).mul(52.9829189));
    return fog(airColor(path.div(far.max(.001)), [x, y, z], skyColor, sunColor), exp(haze.add(thick).add(snow).negate()).oneMinus().add(grain.sub(.5).mul(.016)).clamp());
  }, [u, x, y, z, skyColor, sunColor]);

  useLayoutEffect(() => {
    scene.fogNode = node;
    return () => { scene.fogNode = null; };
  }, [scene, node]);
  useLayoutEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const { far } = camera;
    camera.far = vista.range;
    camera.updateProjectionMatrix();
    return () => { camera.far = far; camera.updateProjectionMatrix(); };
  }, [camera, vista.range]);
  useFrame(({ camera }) => {
    // From high above, the editor shows the plan of the whole valley.
    const thin = editor ? 1 / (1 + Math.max(0, camera.position.y - 60) * .02) : 1;
    u.haze.value = env.fogDensity * thin;
    u.mist.value = vista.mist * .001 * thin;
  });
  return null;
}
