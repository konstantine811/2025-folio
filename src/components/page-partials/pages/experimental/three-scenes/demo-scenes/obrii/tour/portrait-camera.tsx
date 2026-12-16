import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { MathUtils, PerspectiveCamera, Vector3, type Object3D } from "three";

export type Inspection = "helmet" | "face";

// Inspect the actual animated head in place, with no second WebGL canvas.
export function PortraitCamera({ head, mode }: { head: Object3D; mode: Inspection }) {
  const canvas = useThree(s => s.gl.domElement);
  const orbit = useMemo(() => ({
    yaw: mode === "helmet" ? 1.44 : 0.12, pitch: 0.045, direction: new Vector3(), focus: new Vector3(),
  }), [mode]);

  useEffect(() => {
    let pointer: number | null = null;
    let x = 0, y = 0;
    function down(e: PointerEvent) {
      if (pointer !== null || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      pointer = e.pointerId;
      x = e.clientX;
      y = e.clientY;
    }
    function move(e: PointerEvent) {
      if (e.pointerId !== pointer) return;
      orbit.yaw -= (e.clientX - x) * 5 / Math.min(canvas.clientWidth, canvas.clientHeight);
      orbit.pitch = MathUtils.clamp(orbit.pitch + (e.clientY - y) * 0.004, -0.29, 0.48);
      x = e.clientX;
      y = e.clientY;
    }
    function up(e: PointerEvent) {
      if (e.pointerId === pointer) pointer = null;
    }
    function key(e: KeyboardEvent) {
      if (e.code === "ArrowLeft" || e.code === "ArrowRight") {
        orbit.yaw += (e.code === "ArrowRight" ? 1 : -1) * Math.PI / 12;
        e.preventDefault();
      }
    }
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("lostpointercapture", up);
    window.addEventListener("keydown", key);
    return () => {
      if (pointer !== null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("lostpointercapture", up);
      window.removeEventListener("keydown", key);
    };
  }, [canvas, orbit]);

  useFrame(({ camera, size }) => {
    const { focus, direction, yaw, pitch } = orbit;
    head.localToWorld(focus.set(0, 0.076, 0.067));
    head.getWorldDirection(direction);
    const distance = Math.max(0.96, 0.85 * size.height / size.width);
    direction.setFromSphericalCoords(distance, Math.PI / 2 - pitch, Math.atan2(direction.x, direction.z) + yaw);
    if (camera instanceof PerspectiveCamera && camera.fov !== 32) {
      camera.fov = 32;
      camera.updateProjectionMatrix();
    }
    camera.position.copy(focus).add(direction);
    camera.lookAt(focus);
  });
  return null;
}
