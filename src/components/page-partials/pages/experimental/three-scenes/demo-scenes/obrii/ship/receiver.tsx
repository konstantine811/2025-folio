import { useFrame, useLoader } from "@react-three/fiber";
import { useMemo } from "react";
import { MathUtils, SRGBColorSpace, TextureLoader } from "three";
import { receiverMount } from "../deck/deck-layout";
import { receiverGeometry, receiverMaterial } from "./radio-panel";
import type { Journey } from "../tour/journey";

export function Receiver({ trip }: { trip: Journey }) {
  const atlas = useLoader(TextureLoader, "/3d-models/obrii/radio.webp");
  const geometry = useMemo(receiverGeometry, []);
  const material = useMemo(() => {
    atlas.colorSpace = SRGBColorSpace;
    return receiverMaterial(atlas);
  }, [atlas]);
  useFrame((_, dt) => {
    const { audio } = trip;
    const u = material.uniforms;
    const on = !!audio?.radioOn;
    if (!on && u.power.value === 0) return;
    const phase = audio?.tuning ?? 0;
    // Overshoot the station slightly before the tuner settles on the song.
    const sweep = MathUtils.smoothstep(phase,0,.92) + .035*Math.sin(phase*5*Math.PI)*Math.sin(phase*Math.PI);
    const signal = audio?.radioLevel ?? 0;
    u.power.value = MathUtils.damp(u.power.value, on ? 1 : 0, 9, dt);
    u.tuning.value = on ? sweep : MathUtils.damp(u.tuning.value, 0, 6, dt);
    u.level.value = MathUtils.damp(u.level.value, signal, signal > u.level.value ? 30 : 9, dt);
    if (!on && u.power.value < .001) {
      u.power.value = 0;
      u.level.value = 0;
      u.tuning.value = 0;
    }
  });
  return <mesh name="RX-03" position={receiverMount.origin} rotation-y={Math.PI/2} scale={receiverMount.size}
    geometry={geometry} material={material} userData={{ camExcludeCollision: true }} />;
}
