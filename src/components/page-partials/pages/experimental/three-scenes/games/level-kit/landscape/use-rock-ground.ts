import { createContext, useContext, useLayoutEffect, useRef, type RefObject } from "react";
import type { Group, Mesh, Object3D } from "three";
import type { RockGround } from "./rock-ground";

export const RockGroundContext = createContext<RockGround | null>(null);

// Re-register when an async terrain tile or shape changes its geometry.
export function useGroundMesh(source: unknown) {
  const ground = useContext(RockGroundContext);
  const ref = useRef<Mesh>(null);
  useLayoutEffect(() => {
    if (ground && ref.current && source) return ground.addSurface(ref.current);
  }, [ground, source]);
  return ref;
}

export function useGroundModel(model: Object3D | null) {
  const ground = useContext(RockGroundContext);
  useLayoutEffect(() => {
    if (!ground || !model) return;
    const remove: (() => void)[] = [];
    model.traverseVisible(node => {
      if ((node as Mesh).isMesh) remove.push(ground.addSurface(node));
    });
    return () => remove.forEach(fn => fn());
  }, [ground, model]);
}

export function useGroundLayer(frame: RefObject<Group | null>, edge: number) {
  const ground = useContext(RockGroundContext);
  useLayoutEffect(() => {
    const area = frame.current?.parent;
    if (ground && area) return ground.addSurface(area, edge);
  }, [ground, frame, edge]);
}
