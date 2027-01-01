import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { BackSide, Color, type Mesh } from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { color, dot, float, mix, mx_noise_float, normalize, positionLocal, sin, smoothstep, time, uniform, vec2, vec3 } from "three/tsl";
import { sunDirection, type LevelEnvironment } from "../level-environment";
import { gale } from "./storm-nodes";
import { airColor } from "./vista-fog";
import { usePlaySession } from "../play-session";

const twilight = new Color("#7089a4");

/** A diffuse sun behind a high cloud layer. Keep the horizon continuous
 * with the scene fog, even when looking back from the upper trail. */
export function GlacierSky({ env, signals }: { env: LevelEnvironment; signals: number }) {
  const sky = useRef<Mesh>(null);
  const lit = usePlaySession(s => signals > 0 && s.beacons.length === signals);
  const activity = useMemo(() => uniform(0), []);
  const [x,y,z] = sunDirection(env);
  const { skyColor, ambientSky, sunColor, sunIntensity } = env, vista = !!env.vista;
  const horizon = useMemo(() => new Color(skyColor), [skyColor]);
  const material = useMemo(() => {
    const m = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    const ray = normalize(positionLocal);
    const t = smoothstep(.025, .74, ray.y);
    const p = ray.xz.div(ray.y.max(.04));
    const clouds = mx_noise_float(p.mul(1.6)).mul(.12).add(mx_noise_float(p.mul(5)).mul(.05));
    const overcast = mix(color(skyColor), color(ambientSky).mul(clouds.add(.73)), t);
    const glow = smoothstep(.34, 1, dot(ray, vec3(x,y,z))).pow(3).mul(smoothstep(0, .31, ray.y));
    const day = overcast.add(color(sunColor).mul(vec3(1,.83,.61)).mul(glow).mul(.42 * sunIntensity));
    // Unfold a moving ribbon over the basin as the last transmitter locks on.
    const az = ray.x.mul(5).add(ray.z.mul(3));
    const fold = sin(az.add(time.mul(.16))).mul(.085).add(sin(az.mul(3).sub(time.mul(.23))).mul(.037));
    const edge = ray.y.sub(.54).sub(fold);
    const v = az.add(fold.mul(1.4)).sub(ray.y.mul(.55));
    const shimmer = mx_noise_float(vec2(v.mul(22), time.mul(.18)));
    const rays = mx_noise_float(vec2(v.mul(5), time.mul(.13))).mul(.23).add(shimmer.mul(.115)).add(.41);
    const ribbon = smoothstep(-.027,.017,edge).mul(smoothstep(.01,.31,edge).oneMinus().pow(2)).mul(rays);
    const halo = smoothstep(0,.26,edge.abs()).oneMinus().pow(2).mul(.12);
    const night = mix(color(twilight), color("#172d4b"), smoothstep(-.02,.56,ray.y))
      .add(mix(color("#60efce"),color("#a590f5"),smoothstep(.025,.17,edge)).mul(ribbon.add(halo)));
    // A storm closes the sky down to the colour of the mist. Over a wide view it starts at the horizon anyway.
    const low = vista ? smoothstep(-.02,.24,ray.y).oneMinus() : float(0);
    m.colorNode = mix(mix(day,airColor(ray,[x,y,z],skyColor,sunColor),gale.power.mul(.72).max(low)),night,activity);
    return m;
  }, [x,y,z,skyColor,ambientSky,sunColor,sunIntensity,vista,activity]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ camera, scene }, dt) => {
    sky.current?.position.copy(camera.position);
    activity.value = lit ? Math.min(1, activity.value + dt / 6) : 0;
    if (scene.fog) scene.fog.color.copy(horizon).lerp(twilight,activity.value);
  });
  return <mesh ref={sky} renderOrder={-100} material={material} raycast={() => {}}>
    <sphereGeometry args={[350, 48, 24]} />
  </mesh>;
}
