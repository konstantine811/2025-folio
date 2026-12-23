import { useEffect, useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import type { LevelObject } from "../level.types";
import { trim, type Sign } from "./trim";

function Plate({ sign }: { sign: Sign }) {
  const [text, position, width, yaw, accent, lit] = sign;
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 768;
    canvas.height = 144;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = lit ? accent : "#12292f";
    ctx.fillRect(0,0,768,144);
    if (lit) {
      // Mullions and a dusty lower edge on a lit window.
      ctx.fillStyle = "#3d3323";
      for (let x=0; x<=768; x+=128) ctx.fillRect(x-5,0,10,144);
      ctx.fillStyle = "#00000030";
      ctx.fillRect(0,96,768,48);
    }
    if (!lit) {
      ctx.fillStyle = accent;
      ctx.fillRect(6,6,14,132);
      ctx.fillRect(748,6,14,132);
      ctx.fillStyle = "#fffce8";
      ctx.font = "bold 78px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(text,384,99,672);
    }
    const map = new CanvasTexture(canvas);
    map.anisotropy = 4;
    map.colorSpace = SRGBColorSpace;
    return map;
  }, [text,accent,lit]);
  useEffect(() => () => texture.dispose(), [texture]);
  return <mesh position={position} rotation={[0,yaw,0]}>
    <planeGeometry args={[width,width*144/768]} />
    <meshBasicMaterial map={texture} toneMapped={false} />
  </mesh>;
}

// Dimensions for the procedural fittings are metres. The editor's parent
// already carries the object's scale, unlike the physics body in Play.
export function Details({ object, editor = false }: { object: LevelObject; editor?: boolean }) {
  const { geometry, signs } = useMemo(() => trim(object, editor), [object, editor]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  const [w,h,d] = object.scale;
  return <group scale={editor ? [1/w,1/h,1/d] : undefined} userData={{ camExcludeCollision: true }}>
    {geometry && <mesh geometry={geometry} receiveShadow castShadow>
      <meshStandardMaterial vertexColors roughness={.69} metalness={.16} />
    </mesh>}
    {signs.map((s,i) => <Plate key={i} sign={s} />)}
  </group>;
}
