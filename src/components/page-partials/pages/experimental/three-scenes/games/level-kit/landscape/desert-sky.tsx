import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { BackSide, type Mesh } from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { color, dot, mix, normalize, positionLocal, sin, smoothstep, vec3 } from "three/tsl";
import { sunDirection, type LevelEnvironment } from "../level-environment";

export function DesertSky({ env, arah }: { env: LevelEnvironment; arah?: boolean }) {
  const sky = useRef<Mesh>(null);
  const [x,y,z] = sunDirection(env);
  const { skyColor, ambientSky, sunColor, sunIntensity } = env;
  const material = useMemo(() => {
    const m = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    const ray = normalize(positionLocal);
    const alignment = dot(ray, vec3(x,y,z));
    const haze = smoothstep(.74,1,alignment).pow(4).mul(.18);
    const disk = smoothstep(.99952,.99968,alignment).mul(4);
    const gradient = mix(color(skyColor),color(ambientSky).mul(.28),smoothstep(-.02,.62,ray.y));
    // Two distant silhouettes in direction space. No seam at the azimuth wrap.
    let sky: MeshBasicNodeMaterial["colorNode"] = gradient.add(color(sunColor).mul(disk.add(haze)).mul(sunIntensity));
    if (arah) {
      // The moon is part of the distant sky. Its lit rim faces the setting suns.
      const centre = normalize(vec3(.395,.282,1));
      const offset = ray.sub(centre).div(.204);
      const d2 = dot(offset,offset);
      const depth = d2.oneMinus().max(0).sqrt();
      const light = dot(offset.sub(centre.mul(depth)),vec3(x,y,z)).mul(.68).add(.55).clamp();
      const latitude = offset.y.add(offset.x.mul(.43)).add(depth.mul(.19));
      const clouds = sin(latitude.mul(32).add(sin(offset.x.mul(9)).mul(.46))).mul(.035)
        .add(sin(latitude.mul(99)).mul(.022)).add(sin(latitude.mul(14)).mul(.06));
      const bands = mix(color("#614958"),color("#ffcc9b"),light.add(clouds));
      const limb = smoothstep(.81,1,d2).mul(light).mul(.65);
      const horizon = smoothstep(.02,.44,ray.y).mul(.77);
      sky = mix(sky,bands.add(color("#ffc994").mul(limb)), smoothstep(.987,1.012,d2).oneMinus().mul(horizon));
      const twin = dot(ray,normalize(vec3(-.38,.204,1)));
      sky = color("#ffb976").mul(smoothstep(.99983,.9999,twin).mul(7)
        .add(smoothstep(.98,1,twin).pow(5).mul(.38))).add(sky);
    }
    for (const layer of [0, 1]) {
      const a = ray.x.mul(8.3).add(ray.z.mul(12)).add(layer*5);
      const b = ray.x.mul(18).sub(ray.z.mul(11));
      const line = sin(a).mul(.022).add(sin(b).mul(.012))
        .add(sin(a.mul(4.2).add(b)).mul(.006)).add(sin(b.mul(8)).mul(.002))
        .add(.063-layer*.029);
      const mask = smoothstep(-.001, .001, line.sub(ray.y));
      const ridge = mix(color(skyColor),color(ambientSky).mul(.28),.19+layer*.14);
      sky = mix(sky,ridge,mask.mul(smoothstep(-.09,.005,ray.y)));
    }
    m.colorNode = sky;
    return m;
  }, [x,y,z,skyColor,ambientSky,sunColor,sunIntensity,arah]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({camera}) => { if (sky.current) sky.current.position.copy(camera.position); });
  return (
    <mesh ref={sky} renderOrder={-100} material={material} raycast={() => {}}>
      <sphereGeometry args={[350, 48, 24]} />
    </mesh>
  );
}
