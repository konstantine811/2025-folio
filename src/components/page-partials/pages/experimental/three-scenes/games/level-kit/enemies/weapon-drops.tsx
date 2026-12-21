import { useFrame } from "@react-three/fiber";
import { Suspense, useEffect } from "react";
import { useCarry } from "../../../character-controller/carry/carry-store";
import { typing } from "../../../character-controller/hud/use-game-menu";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { WeaponModel } from "../../../character-controller/rifle/weapon-model";
import { useLevelEditorStore } from "../use-level-editor-store";
import type { Terrain } from "./enemy-navigation";
import { useVitals } from "./level-combat";
import { exchange, nearestDrop, useLoot } from "./weapon-loot";

function available(terrain: Terrain) {
  const { playStatus, playMenu } = useLevelEditorStore.getState();
  const { busy, focus } = useCarry.getState();
  const player = usePlayerPositionStore.getState().position;
  if (!player || playMenu || playStatus !== "ready" || !useVitals.getState().hp || busy || focus) return null;
  return nearestDrop(player, terrain);
}

export function WeaponDrops({ terrain }: { terrain: Terrain }) {
  const { drops, focus } = useLoot();
  useFrame(() => {
    const state = useLoot.getState();
    if (!state.drops.length) return;
    const next = available(terrain);
    if (state.focus !== next) useLoot.setState({ focus: next });
  });
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.code !== "KeyE" || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      const drop = available(terrain);
      if (drop && drop === useLoot.getState().focus) exchange(drop);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      useLoot.setState({ drops: [], focus: null });
    };
  }, [terrain]);

  return drops.map(drop => (
    <group key={drop.id} position={drop.position} userData={{ camExcludeCollision: true }}>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.055}>
        <ringGeometry args={[0.59, 0.61, 48]} />
        <meshBasicMaterial color={focus === drop ? "#ffe7a0" : "#ffae47"} transparent opacity={focus === drop ? 1 : 0.65} />
      </mesh>
      <Suspense fallback={null}>
        <group rotation-z={Math.PI / 2} position-z={drop.weapon === "saw" ? -0.45 : 0}>
          <WeaponModel weapon={drop.weapon} />
        </group>
      </Suspense>
    </group>
  ));
}
