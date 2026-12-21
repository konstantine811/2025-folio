import { createPortal, useFrame, useLoader } from "@react-three/fiber";
import { Suspense, useEffect, useLayoutEffect, useState } from "react";
import type { Group, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { buildSawMotion, SAW_URLS } from "../../../character-controller/rifle/saw-motion";
import { WeaponModel } from "../../../character-controller/rifle/weapon-model";
import type { RobotWeapon } from "../../../character-controller/rifle/weapons";
import { useRobotAsset, useRobotRig } from "./use-robot-rig";
import type { RobotLOD, robotRig } from "./robot-rig";

type Rig = ReturnType<typeof robotRig>;

function RobotSword({ rig }: { rig: Rig }) {
  const sources = useLoader(FBXLoader, SAW_URLS) as Group[];
  useLayoutEffect(() => {
    const { mount } = rig;
    if (!mount) return;
    mount.sword = buildSawMotion(rig.model, sources, false);
    return () => { mount.sword = null; };
  }, [rig, sources]);
  return null;
}

export function RobotArmament({ rig }: { rig: Rig }) {
  const { mount } = rig;
  return mount ? createPortal(
    <>
      {mount.weapon === "saw" && <Suspense fallback={null}><RobotSword rig={rig} /></Suspense>}
      <WeaponModel weapon={mount.weapon} swingTime={() => mount.holder.visible ? mount.swingTime : null} />
    </>,
    mount.holder,
  ) : null;
}

export function RobotPreview({ weapon }: { weapon?: RobotWeapon }) {
  const rig = useRobotRig(weapon);
  useEffect(() => rig.dispose, [rig]);
  return <><primitive object={rig.model} dispose={null} /><RobotArmament rig={rig} /></>;
}

function Detail({ lod, rig }: { lod: RobotLOD; rig: Rig }) {
  const { scene } = useRobotAsset(lod);
  useLayoutEffect(() => rig.detail(scene), [rig, scene]);
  return null;
}

/** Stream the other meshes on demand, leaving the actor active during loading. */
export function RobotDetail({ rig, position }: { rig: Rig; position: Vector3 }) {
  const [lod, setLod] = useState<RobotLOD>(1);
  useFrame(({ camera }) => {
    if (!rig.model.visible) return;
    const d = camera.position.distanceToSquared(position);
    const next = d < (lod === 0 ? 7 : 5) ** 2 ? 0 : d > (lod === 2 ? 20 : 24) ** 2 ? 2 : 1;
    if (next !== lod) setLod(next);
  });
  return <Suspense fallback={null}><Detail lod={lod} rig={rig} /></Suspense>;
}
