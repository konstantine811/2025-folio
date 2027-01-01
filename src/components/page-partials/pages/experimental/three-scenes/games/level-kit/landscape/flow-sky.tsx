import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { BackSide, type Mesh } from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { color, dot, mix, mx_noise_float, normalize, positionLocal, smoothstep, vec3 } from "three/tsl";
import { sunDirection, type LevelEnvironment } from "../level-environment";

/** A second cloud deck is visible below the player through the gaps. */
export function FlowSky({ env }: { env: LevelEnvironment }) {
  const sky = useRef<Mesh>(null);
  const [x,y,z] = sunDirection(env);
  const { skyColor, sunColor, sunIntensity } = env;
  const material = useMemo(() => {
    const m = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    const ray = normalize(positionLocal);
    const elevation = ray.y.abs();
    const plane = ray.xz.div(elevation.max(.045).add(.09)).mul(1.3);
    const vapor = mx_noise_float(plane).add(mx_noise_float(plane.mul(2.7)).mul(.39))
      .add(mx_noise_float(plane.mul(7)).mul(.14));
    const cover = smoothstep(-.26,.06,ray.y).oneMinus();
    const clouds = smoothstep(.18,.53,vapor.add(cover.mul(.47))).mul(smoothstep(.02,.18,elevation));
    const blue = mix(color(skyColor),color("#2262b1"),smoothstep(.015,.56,elevation));
    const cloud = mix(color("#b2cce6"),color("#fffefa").mul(1.4),smoothstep(.05,.56,vapor));
    const alignment = dot(ray,vec3(x,y,z));
    const glow = smoothstep(.54,1,alignment).pow(6).mul(.32).add(smoothstep(.9993,.9996,alignment).mul(3));
    m.colorNode = mix(blue,cloud,clouds).add(color(sunColor).mul(glow).mul(sunIntensity));
    return m;
  }, [x,y,z,skyColor,sunColor,sunIntensity]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({camera}) => { sky.current?.position.copy(camera.position); });
  return <mesh ref={sky} renderOrder={-100} material={material} raycast={() => {}}>
    <sphereGeometry args={[350, 48, 24]} />
  </mesh>;
}
