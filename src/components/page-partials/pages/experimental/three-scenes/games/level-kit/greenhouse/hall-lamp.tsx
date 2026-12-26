import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { AdditiveBlending, MathUtils, type MeshBasicMaterial, type PointLight } from "three";
import { materialOpacity, uv } from "three/tsl";
import { SpriteNodeMaterial } from "three/webgpu";
import { useRoomResource } from "./wall/use-room-resource";
import type { Encounter } from "../enemies/level-combat";
import type { LevelObject } from "../level.types";
import { BatchGeometry } from "./batch-geometry";
import { fixtures, hallPower, type Fixture } from "./emergency-power";
import { hallFittings } from "./hall-fittings";
import type { GreenhouseRun } from "./run";
import type { HallFinish } from "./wall/hall-surfaces";

const haloOpacity = uv().sub(.5).length().mul(-2).add(1).saturate().pow(3).mul(materialOpacity);
type Lighting = { run: GreenhouseRun; encounter: Encounter };

function HallLamp({ fixture, run, encounter }: Lighting & { fixture: Fixture }) {
  const lamp = useRef<PointLight>(null);
  const glass = useRef<MeshBasicMaterial>(null);
  const { position, circuit, intensity, reach, tint, bracket } = fixture;
  const halo = useMemo(() => {
    const material = new SpriteNodeMaterial({ transparent:true, color:tint, opacity:0,
      blending:AdditiveBlending, depthWrite:false });
    material.opacityNode = haloOpacity;
    return material;
  }, [tint]);
  useRoomResource(halo);
  useFrame(() => {
    if (!lamp.current || !glass.current) return;
    const t = run.hallSeconds;
    const normal = hallPower(circuit,t,run.lift,encounter.reduceMotion);
    // Hold the existing lamp over the caller through the turn and cry.
    const call = circuit===2 && run.horde?.pack[0].alive ? run.horde.pack[0].call : 0;
    const hold = MathUtils.smoothstep(call,0,.17)*(1-MathUtils.smoothstep(call,.74,1));
    const power = MathUtils.lerp(normal,encounter.reduceMotion ? normal : 1.65,hold);
    lamp.current.intensity = intensity * power;
    // The hot glass stays visible for the short cuts. Only the bulb has fast ripples.
    const flutter = encounter.reduceMotion ? 1 : .92+.08*Math.sin(35*t+circuit)*Math.sin(13*t);
    const glow = Math.min(1,intensity/6)*Math.sqrt(power)*flutter;
    glass.current.color.copy(lamp.current.color).multiplyScalar(3.7*glow);
    halo.opacity = .32 * power * glow;
  });
  return <group position={position}>
    <pointLight ref={lamp} color={tint} intensity={0} distance={reach} />
    <group scale={bracket ? .64 : 1}>
      <sprite scale={[3.6,3.6,1]} material={halo} />
      <mesh scale={[.177,.251,.177]} position={[0,-.03,0]}>
        <sphereGeometry args={[1,20,14]} />
        <meshBasicMaterial ref={glass} color="black" toneMapped={false} />
      </mesh>
    </group>
  </group>;
}

export function HallLighting({ run, encounter, objects, finish }: Lighting & { objects: LevelObject[]; finish: Pick<HallFinish,"ceiling"|"metal"> }) {
  const { lamps, ceiling, metal } = useMemo(() => {
    const site = run.horde!.site;
    const lamps = fixtures(objects,site);
    return { lamps, ...hallFittings(site.vault,lamps) };
  },[objects,run]);
  return <group userData={{ camExcludeCollision:true }}>
    <mesh material={finish.ceiling} dispose={null}><BatchGeometry source={ceiling} /></mesh>
    <mesh material={finish.metal} dispose={null}><BatchGeometry source={metal} /></mesh>
    {lamps.map(fixture => <HallLamp key={fixture.id} fixture={fixture} run={run} encounter={encounter} />)}
  </group>;
}
