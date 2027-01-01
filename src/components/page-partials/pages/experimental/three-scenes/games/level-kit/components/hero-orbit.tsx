import { Minus, Plus, Rotate3D, X } from "lucide-react";
import { useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { MathUtils, PerspectiveCamera, Vector3, type Camera, type Group } from "three";
import { stance } from "../../../character-controller/stance/stance";

/** One review session. Dragging and zooming never overwrite the gameplay camera. */
export class HeroOrbit {
  yaw = -1.16;
  elevation = -.035;
  zoom = 0;

  frame(model: RefObject<Group | null>) {
    const up = new Vector3(0, 1, 0), facing = new Vector3(), face = new Vector3();
    return (camera: Camera, target: Vector3) => {
      const root = model.current;
      if (!root || !(camera instanceof PerspectiveCamera)) return;
      root.getWorldPosition(target);
      target.y += .89 - .62 * stance.drop;
      const head = root.parent?.getObjectByName("mixamorigHead");
      if (head) {
        head.getWorldPosition(face);
        face.y += .09;
        target.lerp(face, this.zoom);
      }
      const halfHeight = MathUtils.lerp(1.23, .25, this.zoom);
      const distance = halfHeight / Math.tan(MathUtils.degToRad(camera.getEffectiveFOV()) / 2) / Math.min(1, camera.aspect * 1.55);
      const elevation = this.elevation - .07 * this.zoom;
      root.getWorldDirection(facing).setY(0).normalize().applyAxisAngle(up, this.yaw);
      facing.multiplyScalar(Math.cos(elevation)).setY(Math.sin(elevation));
      camera.position.copy(target).addScaledVector(facing, distance);
    };
  }

  closer(delta: number) {
    this.zoom = MathUtils.clamp(this.zoom + delta, 0, 1);
  }
}

export function HeroOrbitControls({ orbit, close, top }: { orbit: HeroOrbit; close: () => void; top: number }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const button = "cursor-pointer rounded-full p-2 hover:bg-white/15 focus-visible:outline";
  return createPortal(
    <div role="dialog" aria-label={t("inventory.inspect")} aria-modal="true" data-lenis-prevent
      className="fixed inset-x-0 bottom-0 z-[60] grid cursor-grab touch-none place-items-end justify-center pb-4 active:cursor-grabbing" style={{ top }}
      onPointerDown={e => {
        if (e.target !== e.currentTarget || e.button !== 0) return;
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e => {
        const prev = drag.current;
        if (prev?.id !== e.pointerId) return;
        orbit.yaw -= (e.clientX - prev.x) * .009;
        orbit.elevation = MathUtils.clamp(orbit.elevation + (e.clientY - prev.y) * .005, -.34, .68);
        prev.x = e.clientX;
        prev.y = e.clientY;
      }}
      onLostPointerCapture={() => { drag.current = null; }}
      onWheel={e => orbit.closer(-e.deltaY * .0012)}>
      <div className="flex cursor-default items-center gap-1 rounded-full border border-white/15 bg-black/80 px-2 py-1 font-mono text-xs text-white backdrop-blur-md">
        <Rotate3D className="ml-2" size={16} />
        <span className="mx-2 hidden sm:inline">{t("inventory.turn")}</span>
        <button type="button" className={button} onClick={() => orbit.closer(-.25)} aria-label={t("inventory.zoomOut")}><Minus size={16} /></button>
        <button type="button" className={button} onClick={() => orbit.closer(.25)} aria-label={t("inventory.zoomIn")}><Plus size={16} /></button>
        <button type="button" autoFocus className={button + " flex items-center gap-2"} onClick={close}>
          <X size={16} />{t("close")} <kbd className="rounded bg-white/15 px-1">P</kbd>
        </button>
      </div>
    </div>, document.body);
}
