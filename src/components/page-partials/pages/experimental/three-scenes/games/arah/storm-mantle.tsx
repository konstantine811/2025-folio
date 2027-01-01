import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { Group, Object3D, SkinnedMesh } from "three";
import { useInventory } from "../level-kit/inventory/inventory-store";
import { usePlaySession } from "../level-kit/play-session";
import { dyed, type FieldOutfit, type FieldSuit } from "./field-armor";
import { WindExposure } from "./field-wind";
import { FieldPack, packModel } from "./field-pack";
import { HipDrape } from "./hip-drape";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

type MantleProps = { heading: number; outfit: FieldOutfit };

// Play has colliders. Standalone pose previews use unobstructed wind.
export function PlayMantle({ heading, outfit, desert }: MantleProps & { desert: boolean }) {
  const { world, rapier } = useRapier();
  const exposure = useMemo(() => new WindExposure(world, rapier, heading), [world, rapier, heading]);
  return <StormMantle heading={heading} outfit={outfit} exposure={exposure} strength={desert ? 1 : .48} />;
}

// Mounted after the animation, grip, foot IK and recoil layers.
export function StormMantle({ heading, outfit, exposure, strength = 1 }: MantleProps & {
  exposure?: WindExposure; strength?: number;
}) {
  const anchor = useRef<Group>(null);
  const head = useRef<Object3D | null>(null);
  const cloth = useRef<HipDrape | null>(null);
  const suit = useRef<FieldSuit | null>(null);
  const pack = useRef<FieldPack | null>(null);
  useLayoutEffect(() => {
    const root = anchor.current!.parent!;
    suit.current = root.getObjectByName("ArahOutfit") as FieldSuit;
    head.current = root.getObjectByName("Portrait") ?? null;
    const sim = outfit.drape ? new HipDrape(root.getObjectByName("Drape") as SkinnedMesh) : null;
    if (sim) {
      root.add(sim.mesh);
      const tint = outfit.tints?.Drape;
      if (tint) sim.mesh.geometry.setAttribute("color", dyed(sim.mesh.geometry, tint).getAttribute("color"));
    }
    cloth.current = sim;
    return () => {
      sim?.dispose();
      cloth.current = null;
      suit.current = null;
      head.current = null;
    };
  }, [outfit]);
  // Other clothes hang on the same bones: the pack stays on the back through a change.
  useLayoutEffect(() => {
    const root = anchor.current!.parent!;
    // The pack arrives a moment after the pilot instead of holding back the level.
    let gone = false;
    if (outfit.pack) new GLTFLoader().loadAsync(packModel).then(({ scene }) => {
      if (!gone && suit.current) pack.current = new FieldPack(root, suit.current, scene);
    }).catch(error => console.warn("[arah] The backpack did not load", error));
    return () => {
      gone = true;
      pack.current?.dispose();
      pack.current = null;
    };
  }, [outfit.pack]);
  useFrame(({ camera }, dt) => {
    const { playMenu, playStatus } = usePlaySession.getState();
    if ((playMenu && !useInventory.getState().open) || playStatus === "finished") return;
    const wind = strength * (exposure && head.current ? exposure.update(head.current, dt) : 1);
    suit.current?.hood?.update(dt, heading, wind);
    suit.current?.hair?.update(camera, dt, heading, wind);
    cloth.current?.update(dt, heading, wind);
    pack.current?.update(dt);
  });
  return <group ref={anchor} />;
}
