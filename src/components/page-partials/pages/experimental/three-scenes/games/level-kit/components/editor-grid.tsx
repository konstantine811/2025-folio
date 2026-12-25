import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Color, DoubleSide, type Mesh } from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import {
  abs,
  cameraPosition,
  float,
  fract,
  fwidth,
  max,
  min,
  mix,
  positionWorld,
  smoothstep,
  uniform,
} from "three/tsl";

type EditorGridProps = {
  cellSize: number;
  sectionSize: number;
  cellColor?: string;
  sectionColor?: string;
  /** line width in pixels */
  cellThickness?: number;
  sectionThickness?: number;
  /** distance (m) where the grid has faded out */
  fadeDistance?: number;
  y?: number;
};

const EXTENT = 600;

/**
 * Infinite editor grid on y = 0 (drei's <Grid> is a GLSL shader — this is the
 * TSL version for the WebGPU renderer): anti-aliased pixel-width lines for
 * cells and sections, fading with the distance from the camera.
 */
export function EditorGrid({
  cellSize,
  sectionSize,
  cellColor = "#5b6475",
  sectionColor = "#8892a6",
  cellThickness = 0.6,
  sectionThickness = 1,
  fadeDistance = 70,
  y = 0.004,
}: EditorGridProps) {
  const meshRef = useRef<Mesh>(null);

  const { material, u } = useMemo(() => {
    const u = {
      cell: uniform(1),
      section: uniform(4),
      cellColor: uniform(new Color()),
      sectionColor: uniform(new Color()),
      cellWidth: uniform(0.6),
      sectionWidth: uniform(1),
      fade: uniform(70),
    };
    const p = positionWorld.xz;
    // distance to the nearest line, in pixels
    const lineAlpha = (size: typeof u.cell, width: typeof u.cellWidth) => {
      const coord = p.div(size);
      const g = abs(fract(coord.sub(0.5)).sub(0.5)).div(fwidth(coord));
      const d = min(g.x, g.y);
      return float(1).sub(smoothstep(width.mul(0.5), width.mul(0.5).add(1), d));
    };
    const cellA = lineAlpha(u.cell, u.cellWidth);
    const sectionA = lineAlpha(u.section, u.sectionWidth);
    // Include camera height so the snap grid fades in plan view, too.
    const dist = positionWorld.sub(cameraPosition).length();
    const fade = float(1).sub(smoothstep(u.fade.mul(0.35), u.fade, dist));

    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    material.colorNode = mix(u.cellColor, u.sectionColor, sectionA);
    material.opacityNode = max(cellA.mul(0.8), sectionA).mul(fade);
    return { material, u };
  }, []);

  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    u.cell.value = cellSize;
    u.section.value = sectionSize;
    u.cellColor.value.set(cellColor);
    u.sectionColor.value.set(sectionColor);
    u.cellWidth.value = cellThickness;
    u.sectionWidth.value = sectionThickness;
    u.fade.value = fadeDistance;
  }, [u, cellSize, sectionSize, cellColor, sectionColor, cellThickness, sectionThickness, fadeDistance]);

  // follow the camera in steps of a section, so the plane is never left behind
  useFrame(({ camera }) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const step = Math.max(sectionSize, 1);
    mesh.position.set(Math.round(camera.position.x / step) * step, y, Math.round(camera.position.z / step) * step);
  });

  return (
    <mesh ref={meshRef} rotation-x={-Math.PI / 2} material={material} raycast={() => null} renderOrder={-1}>
      <planeGeometry args={[EXTENT, EXTENT]} />
    </mesh>
  );
}
