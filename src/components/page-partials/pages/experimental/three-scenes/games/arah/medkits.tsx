import { useEffect, useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { useStore } from "zustand";
import type { ArahRun } from "./survival";

// A shared, camera-facing marker stays readable from the far side of the dunes.
// The stem points to the actual ground contact, including on slopes.
function medkitMarker() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const glow = ctx.createLinearGradient(0, 105, 0, 256);
  glow.addColorStop(0, "#8cffcd44");
  glow.addColorStop(1, "#8cffcdff");
  ctx.fillStyle = glow;
  ctx.fillRect(62, 108, 4, 148);
  ctx.fillStyle = "#101d1eef";
  ctx.strokeStyle = "#83ffbe";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(64, 5);
  ctx.lineTo(123, 64);
  ctx.lineTo(64, 123);
  ctx.lineTo(5, 64);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#caffdf";
  ctx.fillRect(34, 55, 60, 18);
  ctx.fillRect(55, 34, 18, 60);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function Medkits({ run }: { run: ArahRun }) {
  const kits = useStore(run.progress, s => s.kits);
  const marker = useMemo(medkitMarker, []);
  useEffect(() => () => marker.dispose(), [marker]);
  return <group userData={{ camExcludeCollision: true }}>
    {kits.map(({ id, position }) => (
      <sprite key={id} position={position} center={[.5, 0]} scale={[.68, 1.36, 1]}
        userData={{ camExcludeCollision: true }}>
        <spriteMaterial map={marker} transparent depthWrite={false} toneMapped={false} />
      </sprite>
    ))}
  </group>;
}
