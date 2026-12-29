import { useGLTF } from "@react-three/drei";
import { createPortal, useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import { Group, Mesh } from "three";
import { useTorch } from "../carry/torch";
import { FLASHLIGHT_SCALE, FLASHLIGHT_URL } from "../character-attachment/flashlight-model";
import { BACK_MOUNT, BackMount } from "./back-carry";
import { WeaponModel } from "./weapon-model";
import { BLADES, type Weapon } from "./weapons";

const SWORDS = Object.values(BLADES).map(b => b.url);

/** Something on the pack. `hang` puts it in its place every frame. */
function Packed({ name, hang, children }: { name: string; hang: (mount: BackMount, item: Group) => void; children: ReactNode }) {
  const anchor = useRef<Group>(null);
  const mount = useRef<BackMount | null>(null);
  const wait = useRef(0);
  const item = useMemo(() => {
    const group = new Group();
    group.name = "packed-" + name;
    group.matrixAutoUpdate = group.visible = false;
    return group;
  }, [name]);
  useEffect(() => () => { item.removeFromParent(); }, [item]);
  useFrame((_, dt) => {
    // The pack may come later or be replaced with the outfit.
    if (mount.current && !mount.current.parent) mount.current = null;
    if (!mount.current && (wait.current -= dt) <= 0) {
      const found = anchor.current?.parent?.getObjectByName(BACK_MOUNT);
      mount.current = found instanceof BackMount ? found : null;
      wait.current = .25;
    }
    if (mount.current) hang(mount.current, item);
  });
  return <group ref={anchor}>{createPortal(<Suspense fallback={null}>{children}</Suspense>, item)}</group>;
}

/** The other weapons on the pack. Mount next to RiflePose, which has the one in use. */
export function PackedWeapons({ weapons }: { weapons: Weapon[] }) {
  // The hero does not appear before the swords have loaded: nothing pops up on the pack.
  useGLTF(SWORDS);
  return <>
    {weapons.map(weapon => <Packed key={weapon} name={weapon} hang={(mount, item) => mount.hang(item, weapon)}><WeaponModel weapon={weapon} /></Packed>)}
    {weapons.includes("dual") && <Packed name="dual-second" hang={(mount, item) => mount.hang(item, "dual", true)}><WeaponModel weapon="dual" /></Packed>}
  </>;
}

/** The torch while it is not in the hand. */
export function PackedTorch() {
  const { scene } = useGLTF(FLASHLIGHT_URL);
  const model = useMemo(() => {
    const copy = scene.clone(true);
    copy.traverse(o => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true; });
    return copy;
  }, [scene]);
  return <Packed name="torch" hang={(mount, item) => {
    mount.hangTorch(item, FLASHLIGHT_SCALE);
    if (useTorch.getState().out) item.visible = false;
  }}><primitive object={model} dispose={null} /></Packed>;
}
useGLTF.preload(SWORDS);
