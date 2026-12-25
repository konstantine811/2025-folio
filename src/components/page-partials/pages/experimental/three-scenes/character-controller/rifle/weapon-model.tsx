import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { InstancedMesh } from "three";
import { gameMenu } from "../hud/use-game-menu";
import { createSawChain } from "./saw-chain";
import { fieldGeometry, type FieldProp } from "./field-models";
import { WEAPONS, type Weapon } from "./weapons";

type Props = {
  weapon: Weapon;
  /** A dropped saw has no motor. Null means the weapon is hidden. */
  swingTime?: () => number | null;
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
  if (weapon === "sword" || weapon === "dual" || weapon === "flamethrower" || weapon === "pistol") return <FieldModel prop={weapon} />;
  return <ImportedWeapon {...props} url={WEAPONS[weapon].url} />;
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
