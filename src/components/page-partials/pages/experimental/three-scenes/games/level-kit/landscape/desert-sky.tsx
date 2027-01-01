import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { BackSide, type Mesh } from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { color, dot, length, mix, mx_noise_float, normalize, positionLocal, sin, smoothstep, vec2, vec3 } from "three/tsl";
import { sunDirection, type LevelEnvironment } from "../level-environment";

export function DesertSky({ env, arah, twinSuns }: { env: LevelEnvironment; arah?: boolean; twinSuns?: boolean }) {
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
    if (twinSuns) {
      const rose = mix(color("#ffbd91"), color("#ed887d"), smoothstep(-.03, .23, ray.y));
      sky = mix(rose, color("#6f5878"), smoothstep(.12, .5, ray.y));
      const bank = ray.mul(vec3(5, 45, 5)).add(mx_noise_float(ray.mul(6)).mul(2.3));
      const streak = mx_noise_float(bank).add(mx_noise_float(bank.mul(3)).mul(.22));
      const dust = smoothstep(.41, .45, streak).mul(smoothstep(.24, .48, ray.y).oneMinus());
      sky = mix(sky, color("#ffc59a"), dust.mul(.52));
      for (const [centre, radius] of [[vec3(x,y,z), .082], [normalize(vec3(.215,.155,1)), .029]] as const) {
        const edge = length(ray.sub(centre)).div(radius);
        const glow = smoothstep(0, 3.2, edge).oneMinus().pow(3);
        sky = mix(color("#ff984a").mul(glow.mul(1.2)).add(sky),
          mix(color("#fff2aa"), color("#ffcc76"), ray.y.mul(2)).mul(1.21), smoothstep(.986, 1.014, edge).oneMinus());
      }
    } else if (arah) {
      const dusk = mix(color("#f3a05d"), color("#a34650"), smoothstep(.01,.24,ray.y));
      const upper = mix(dusk, color("#172a49"), smoothstep(.08,.41,ray.y));
      const veil = sin(ray.x.mul(15).add(ray.z.mul(27))).mul(.023).add(ray.y);
      const streak = sin(veil.mul(83).add(sin(veil.mul(97)))).mul(.5).add(.5).pow(5);
      sky = upper.add(color("#ff8660").mul(streak).mul(.08).mul(smoothstep(.4,.56,ray.y).oneMinus()))
        .add(color(sunColor).mul(disk.add(haze.mul(1.5))).mul(sunIntensity));

      // Work in the planet's tangent plane. The distant half of the ring
      // disappears behind the disc while the near half crosses its face.
      const centre = normalize(vec3(.405,.315,1));
      const u = dot(ray,normalize(vec3(1,0,-.405)));
      const v = dot(ray,normalize(vec3(-.11,1,-.27)));
      const major = u.mul(.91).add(v.mul(.414));
      const minor = v.mul(.91).sub(u.mul(.414));
      const radial = length(vec2(major,minor.mul(5.1)));
      const offset = ray.sub(centre).div(.231);
      const d2 = dot(offset,offset);
      const depth = d2.oneMinus().max(0).sqrt();
      const disc = smoothstep(.987,1.012,d2).oneMinus();
      const light = dot(offset.sub(centre.mul(depth)),vec3(x,y,z)).mul(.77).add(.47).clamp();
      const latitude = minor.mul(4.3).add(depth.mul(.26)).add(sin(major.mul(35)).mul(.009));
      const clouds = sin(latitude.mul(32).add(sin(major.mul(21)).mul(.4))).mul(.04)
        .add(sin(latitude.mul(116)).mul(.022)).add(sin(latitude.mul(14)).mul(.095));
      const bands = mix(color("#121e37"),color("#ffa45e"),light.add(clouds).clamp().pow(1.8));
      const limb = smoothstep(.83,1,d2).pow(3).mul(light.add(.12));
      const horizon = smoothstep(.004,.285,ray.y);
      sky = mix(sky,bands.add(color("#ffe0a7").mul(limb)), disc.mul(horizon));
      const dust = sin(radial.mul(450)).mul(.1).add(.68).add(sin(radial.mul(117)).mul(.14));
      const belt = smoothstep(.292,.31,radial).sub(smoothstep(.38,.383,radial)).mul(dust)
        .add(smoothstep(.389,.392,radial).sub(smoothstep(.405,.42,radial)).mul(.38))
        .add(smoothstep(.452,.455,radial).sub(smoothstep(.457,.46,radial)).mul(.6));
      const visible = smoothstep(.4,.6,dot(ray,centre)).mul(horizon)
        .mul(disc.mul(smoothstep(-.001,.001,minor)).oneMinus());
      sky = mix(sky,mix(color("#bc7974"),color("#ffe0ac"),smoothstep(-.37,.16,major.negate())),belt.mul(visible));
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
  }, [x,y,z,skyColor,ambientSky,sunColor,sunIntensity,arah,twinSuns]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({camera}) => { if (sky.current) sky.current.position.copy(camera.position); });
  return (
    <mesh ref={sky} renderOrder={-100} material={material} raycast={() => {}}>
      <sphereGeometry args={[350, 48, 24]} />
    </mesh>
  );
}
