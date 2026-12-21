import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { MathUtils, PerspectiveCamera } from "three";
import { cameraLook } from "@/components/common/hooks/camera/camera-look";
import { RIFLE } from "./rifle-config";
import { useRifle } from "./rifle-store";

/** The vertical fov that magnifies the middle of the view `zoom` times. */
function zoomedFov(fov: number, zoom: number) {
  return MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(fov) / 2) / zoom));
}

/**
 * Aiming (right button with the rifle out) narrows the view. The look slows by
 * the same factor, so moving the mouse moves the picture about as far as
 * before. The view comes back when the aim ends or this unmounts.
 */
export function useAimZoom() {
  const camera = useThree((s) => s.camera);
  const zoom = useMemo(() => ({ base: 0, current: 1 }), []);

  useEffect(() => () => {
    if (zoom.current !== 1 && camera instanceof PerspectiveCamera) {
      camera.fov = zoom.base;
      camera.updateProjectionMatrix();
    }
    zoom.current = 1;
    cameraLook.scale = 1;
  }, [camera, zoom]);

  useFrame((_, delta) => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const { armed, aiming } = useRifle.getState();
    const target = armed && aiming ? RIFLE.aimZoom : 1;
    if (zoom.current === target) return;
    // whatever the fov is when the aim starts is the one to come back to
    if (zoom.current === 1) zoom.base = camera.fov;
    zoom.current = Math.abs(target - zoom.current) < 1e-3 ? target : MathUtils.damp(zoom.current, target, RIFLE.aimZoomRate, delta);
    camera.fov = zoomedFov(zoom.base, zoom.current);
    camera.updateProjectionMatrix();
    cameraLook.scale = 1 / zoom.current;
  });
}
