import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { InstancedMesh } from "three";
import { gameMenu } from "../hud/use-game-menu";
import { createSawChain } from "./saw-chain";
import { fieldGeometry, type FieldProp } from "./field-models";
import { useRifle } from "./rifle-store";
import { bladeModel, isBlade, WEAPONS, type Blade, type SwordLook, type Weapon } from "./weapons";

type Props = {
  weapon: Weapon;
  /** A dropped saw has no motor. Null means the weapon is hidden. */
  swingTime?: () => number | null;
  /** A sword on display. Missing: the one the player last took. */
  look?: SwordLook;
};

export function FieldModel({ prop }: {prop: FieldProp}) {
  const geometry = useMemo(() => fieldGeometry(prop),[prop]);
  return <mesh castShadow receiveShadow>
    <bufferGeometry key={geometry.uuid} attributes={geometry.attributes} index={geometry.index} />
    <meshStandardMaterial vertexColors metalness={.32} roughness={.59} />
  </mesh>;
}

export function WeaponModel(props: Props) {
  const { weapon } = props;
  if (isBlade(weapon)) return <BladeModel blade={weapon} look={props.look} />;
  if (weapon === "flamethrower" || weapon === "pistol") return <FieldModel prop={weapon} />;
  return <ImportedWeapon {...props} url={WEAPONS[weapon].url} />;
}

/** One sword, or one of the pair, held at its own origin. */
function BladeModel({ blade, look }: { blade: Blade; look?: SwordLook }) {
  const own = useRifle(s => s.look);
  const { url, roll } = bladeModel(blade, look ?? own);
  const { scene } = useGLTF(url);
  const model = useMemo(() => {
    const copy = scene.clone(true);
    copy.traverse(o => { o.castShadow = o.receiveShadow = true; });
    return copy;
  }, [scene]);
  return <group rotation-z={roll}><primitive object={model} dispose={null} /></group>;
}

function ImportedWeapon({ weapon, swingTime, url }: Props & {url:string}) {
  const { scene } = useGLTF(url);
  const model = useMemo(() => {
    const copy = scene.clone(true);
    copy.traverse(o => { o.castShadow = o.receiveShadow = true; });
    return copy;
  }, [scene]);
  const chain = useMemo(() => weapon === "saw" ? createSawChain(model) : undefined, [model, weapon]);
  useFrame((_, dt) => {
    if (!chain || !swingTime || gameMenu.open) return;
    const time = swingTime();
    if (time !== null) chain(dt, time);
  });
  // Clones share the GLB materials and geometry, but own their instance buffers.
  useEffect(() => () => {
    model.traverse(o => { if (o instanceof InstancedMesh) o.dispose(); });
  }, [model]);
  return <primitive object={model} dispose={null} />;
}
