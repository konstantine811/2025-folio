import { useImperativeHandle, useMemo, useRef, type CSSProperties, type RefObject } from "react";
import { Vector3, type Camera, type Object3D } from "three";
import type { Offset } from "../three-scenes/character-controller/character-animation/pose-corrections";
import { fingerRows, type EditMode, type HandSide } from "./level-poses";

export type ProjectFingers = (camera: Camera, size: { width: number; height: number }, nodes: Map<string, Object3D>) => void;

type Marker = {
  name: string;
  button: HTMLButtonElement | null;
  x: number;
  y: number;
  pivot: Vector3;
};

// Bent fingers can project onto one another. Separate only the buttons,
// keeping the lines and the 3D manipulator at the actual joint positions.
function separate(markers: Marker[], spacing: number) {
  for (let pass = 0; pass < 8; pass++) {
    let clear = true;
    for (let i = 0; i < markers.length; i++) {
      const a = markers[i];
      for (let j = 0; j < i; j++) {
        const b = markers[j];
        const dx = a.x - b.x, dy = a.y - b.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= spacing - 0.1) continue;
        const push = (spacing - distance) / 2;
        const x = distance ? dx / distance * push : push;
        const y = distance ? dy / distance * push : 0;
        a.x += x;
        a.y += y;
        b.x -= x;
        b.y -= y;
        clear = false;
      }
    }
    if (clear) return;
  }
}

type Props = {
  side: HandSide;
  pilot: boolean;
  selected: string;
  mode: EditMode;
  value: Offset;
  onChange: (next: Offset) => void;
  onSelect: (name: string) => void;
  project: RefObject<ProjectFingers | null>;
};

export default function FingerOverlay({ side, pilot, selected, onSelect, project, mode, value, onChange }: Props) {
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; start?: number; delta: number } | null>(null);
  const hand = useMemo(() => {
    const rows = fingerRows(side, pilot).map(({ label, color, joints }) => ({
      label, color, path: null as SVGPathElement | null,
      markers: joints.map((name): Marker => ({ name, button: null, pivot: new Vector3(), x: 0, y: 0 })),
    }));
    return { rows, markers: rows.flatMap(r => r.markers) };
  }, [side, pilot]);
  useImperativeHandle(project, () => (camera, { width, height }, nodes) => {
    if (!layer.current) return;
    for (const marker of hand.markers) {
      const bone = nodes.get(marker.name);
      if (!bone) {
        layer.current.hidden = true;
        return;
      }
      const p = marker.pivot.setFromMatrixPosition(bone.matrixWorld).project(camera);
      marker.x = p.x = (1 + p.x) * width / 2;
      marker.y = p.y = (1 - p.y) * height / 2;
    }
    separate(hand.markers, width < 480 ? 22 : 26);
    for (const { path, markers } of hand.rows) {
      let d = "";
      for (const { button, x, y, pivot: p } of markers) {
        if (!button) continue;
        button.hidden = Math.abs(p.z) > 1;
        button.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
        if (!button.hidden) d += `${d ? "L" : "M"}${p.x} ${p.y}`;
      }
      for (const { x, y, pivot: p } of markers) {
        if (Math.abs(p.z) <= 1 && Math.hypot(x - p.x, y - p.y) > 9) d += `M${p.x} ${p.y}L${x} ${y}`;
      }
      path?.setAttribute("d", d);
    }
    layer.current.hidden = false;
  }, [hand]);

  return <div ref={layer} className="ps-hand-overlay" role="group" aria-label="Суглоби пальців у 3D">
    <svg aria-hidden="true">
      {hand.rows.map(row => <path key={row.label} stroke={row.color}
        ref={el => { row.path = el; }} />)}
    </svg>
    {hand.rows.map(row => row.markers.map((marker, i) => {
      const label = row.label + " · " + (i + 1);
      const active = selected === marker.name || (!pilot && !marker.name.includes("thumb") && selected === side + "handindex" + (i + 1));
      return <button type="button" key={marker.name} hidden ref={el => { marker.button = el; }}
        data-label={label + " ↔ " + (active ? value[mode][0].toFixed(1) + (mode === "rotation" ? "°" : " мм") : mode === "rotation" ? "Згин" : "Зсув")}
        aria-label={"У 3D · " + label} aria-pressed={active}
        style={{ "--joint": row.color } as CSSProperties}
        onClick={e => { if (e.detail === 0) onSelect(marker.name); }}
        onKeyDown={e => { if (e.code === "Space") e.stopPropagation(); }}
        onPointerDown={e => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          onSelect(marker.name);
          drag.current = { id: e.pointerId, x: e.clientX, delta: 0 };
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId || selected !== marker.name) return;
          const dx = e.clientX - d.x;
          if (d.start === undefined && Math.abs(dx) < 4) return;
          // Read the newly selected track after pointerdown paused playback.
          d.start ??= value[mode][0];
          d.x = e.clientX;
          d.delta += dx * (mode === "rotation" ? 0.5 : 0.1) * (e.shiftKey ? 0.1 : 1);
          const [, y, z] = value[mode];
          onChange({ ...value, [mode]: [d.start + d.delta, y, z] });
        }}
        onLostPointerCapture={() => { drag.current = null; }}
      >{i + 1}</button>;
    }))}
  </div>;
}
