import { Mesh, Object3D, Object3DEventMap, Raycaster, Vector3 } from "three";

import { useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  getCameraCollisionMeshes,
  subscribeCameraCollisionMeshes,
} from "./camera-collision-registry";
import { cameraLook } from "./camera-look";

export type camListenerTargetType = "document" | "domElement";

interface Props {
  disableFollowCam: boolean;
  disableFollowCamPos?: Vector3 | null;
  disableFollowCamTarget?: Vector3 | null;
  camInitDis?: number;
  camMaxDis?: number;
  camMinDis?: number;
  camUpLimit?: number; // in rad
  camLowLimit?: number; // in rad
  camInitDir?: { x: number; y: number }; // in rad
  camMoveSpeed?: number;
  camZoomSpeed?: number;
  camCollisionOffset?: number; // percentage
  camCollisionMinDis?: number;
  camCollisionSpeedMult?: number;
  camListenerTarget?: camListenerTargetType;
  isEditMode?: boolean;
}

let isMouseDown = false;

// Browsers report the first mousemove after entering pointer lock relative to
// the cursor's old on-screen position, so it can carry hundreds of pixels and
// fling the camera to its pitch limit. Ignore movement for a moment after the
// lock starts, and drop single-event spikes no hand produces.
const LOCK_SETTLE_MS = 120;
const MAX_LOOK_STEP_PX = 250;
let lockedAt = -Infinity;
if (typeof document !== "undefined") {
  document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement) lockedAt = performance.now();
  });
}

const useFollowCamera = ({
  disableFollowCam = false,
  disableFollowCamPos = null,
  disableFollowCamTarget = null,
  camInitDis = -5,
  camMaxDis = -7,
  camMinDis = -0.7,
  camUpLimit = 1.5, // in rad
  camLowLimit = -1.3, // in rad
  camInitDir = { x: 0, y: 0 }, // in rad
  camMoveSpeed = 1,
  camZoomSpeed = 1,
  camCollisionOffset = 0.7, // percentage
  camCollisionMinDis = camMinDis,
  camCollisionSpeedMult = 4,
  camListenerTarget = "domElement",
  isEditMode = false,
}: Props) => {
  const { scene, camera, gl } = useThree();
  // const { rapier, world } = useRapier();
  const camRayCastRef = useRef(new Raycaster());
  const previousTouch1 = useRef<Touch | null>(null);
  const previousTouch2 = useRef<Touch | null>(null);

  const originZDis = useRef<number>(camInitDis ?? -5);
  const pivot = useMemo(() => {
    const nextPivot = new Object3D();
    nextPivot.rotation.y = camInitDir.y;
    return nextPivot;
  }, [camInitDir.y]);
  const followCam = useMemo(() => {
    const origin = new Object3D();
    origin.position.set(
      0,
      originZDis.current * Math.sin(-camInitDir.x),
      originZDis.current * Math.cos(-camInitDir.x),
    );
    origin.rotation.x = camInitDir.x;
    return origin;
  }, [camInitDir.x, camInitDir.y]);

  /** Camera collison detect setups */
  let smallestDistance = null;
  const cameraDistance = useRef<number | null>(null);
  const intersectObjects = useRef<Object3D[]>([]);
  const cameraRayDir = useMemo(() => new Vector3(), []);
  const cameraRayOrigin = useMemo(() => new Vector3(), []);
  const cameraPosition = useMemo(() => new Vector3(), []);
  const camLerpingPoint = useMemo(() => new Vector3(), []);

  const addIntersectObject = useCallback((object: Object3D) => {
    if (intersectObjects.current.some((item) => item.uuid === object.uuid)) {
      return;
    }
    intersectObjects.current.push(object);
  }, []);
  // Rapier ray setup (optional)
  // const rayCast = new rapier.Ray(cameraRayOrigin, cameraRayDir);
  // let rayLength = null;
  // let rayHit = null;

  // Mouse move event
  const onDocumentMouseMove = useCallback(
    (e: MouseEvent) => {
      if (document.pointerLockElement && (performance.now() - lockedAt < LOCK_SETTLE_MS
        || Math.abs(e.movementX) > MAX_LOOK_STEP_PX || Math.abs(e.movementY) > MAX_LOOK_STEP_PX)) return false;
      if (document.pointerLockElement || isMouseDown) {
        const speed = 0.002 * camMoveSpeed * cameraLook.scale;
        pivot.rotation.y -= e.movementX * speed;
        const vy = followCam.rotation.x + e.movementY * speed;

        cameraDistance.current = followCam.position.length();

        if (vy >= camLowLimit && vy <= camUpLimit) {
          followCam.rotation.x = vy;
          followCam.position.y = -cameraDistance.current * Math.sin(-vy);
          followCam.position.z = -cameraDistance.current * Math.cos(-vy);
        }
      }
      return false;
    },
    [camMoveSpeed, camLowLimit, camUpLimit, followCam, pivot],
  );

  // Mouse scroll event
  const onDocumentMouseWheel = useCallback(
    (e: Event) => {
      const vz =
        originZDis.current - (e as WheelEvent).deltaY * 0.002 * camZoomSpeed;
      const vy = followCam.rotation.x;

      if (vz >= camMaxDis && vz <= camMinDis) {
        originZDis.current = vz;
        followCam.position.z = originZDis.current * Math.cos(-vy);
        followCam.position.y = originZDis.current * Math.sin(-vy);
      }
      return false;
    },
    [originZDis, followCam, camMaxDis, camMinDis, camZoomSpeed],
  );

  /**
   * Touch events
   */
  // Touch end event
  const onTouchEnd = useCallback(() => {
    previousTouch1.current = null;
    previousTouch2.current = null;
  }, []);

  // Touch move event
  const onTouchMove = useCallback(
    (e: TouchEvent) => {
      // prevent swipe to navigate gesture
      e.preventDefault();
      e.stopImmediatePropagation();

      const touch1 = e.targetTouches[0];
      const touch2 = e.targetTouches[1];

      // One finger touch to rotate camera
      if (previousTouch1.current && !previousTouch2.current) {
        const touch1MovementX = touch1.pageX - previousTouch1.current.pageX;
        const touch1MovementY = touch1.pageY - previousTouch1.current.pageY;

        pivot.rotation.y -= touch1MovementX * 0.005 * camMoveSpeed * cameraLook.scale;
        const vy =
          followCam.rotation.x + touch1MovementY * 0.005 * camMoveSpeed * cameraLook.scale;

        cameraDistance.current = followCam.position.length();

        if (vy >= camLowLimit && vy <= camUpLimit) {
          followCam.rotation.x = vy;
          followCam.position.y = -cameraDistance.current * Math.sin(-vy);
          followCam.position.z = -cameraDistance.current * Math.cos(-vy);
        }
      }

      // Two fingers touch to zoom in/out camera
      if (previousTouch1.current && previousTouch2.current) {
        const prePinchDis = Math.hypot(
          previousTouch1.current.pageX - previousTouch2.current.pageX,
          previousTouch1.current.pageY - previousTouch2.current.pageY,
        );
        const pinchDis = Math.hypot(
          e.touches[0].pageX - e.touches[1].pageX,
          e.touches[0].pageY - e.touches[1].pageY,
        );

        const vz =
          originZDis.current - (prePinchDis - pinchDis) * 0.01 * camZoomSpeed;
        const vy = followCam.rotation.x;

        if (vz >= camMaxDis && vz <= camMinDis) {
          originZDis.current = vz;
          followCam.position.z = originZDis.current * Math.cos(-vy);
          followCam.position.y = originZDis.current * Math.sin(-vy);
        }
      }

      previousTouch1.current = touch1;
      previousTouch2.current = touch2;
    },
    [
      camLowLimit,
      camUpLimit,
      camZoomSpeed,
      followCam,
      originZDis,
      previousTouch1,
      previousTouch2,
      camMaxDis,
      camMinDis,
      camMoveSpeed,
      pivot.rotation,
    ],
  );

  /**
   * Custom traverse function
   */
  // Prepare intersect objects for camera collision
  const customTraverseAdd = useCallback(
    (object: Object3D) => {
      if (object.userData?.camExcludeCollision === true) {
        return;
      }

      const mesh = object as Mesh;
      const includeExplicitly = object.userData?.camIncludeCollision === true;

      if (mesh.isMesh && (includeExplicitly || mesh.visible)) {
        addIntersectObject(mesh);
      }

      object.children.forEach((child) => {
        customTraverseAdd(child);
      });
    },
    [addIntersectObject],
  );

  const rebuildIntersectObjects = useCallback(() => {
    intersectObjects.current = [];
    scene.children.forEach((child) => customTraverseAdd(child));
    getCameraCollisionMeshes().forEach((mesh) => addIntersectObject(mesh));
  }, [addIntersectObject, customTraverseAdd, scene]);

  // Remove intersect objects from camera collision array
  const customTraverseRemove = useCallback((object: Object3D) => {
    intersectObjects.current = intersectObjects.current.filter(
      (item) => item.uuid !== object.uuid, // Keep all items except the one to remove
    );

    // Recursively traverse child objects
    object.children.forEach((child) => {
      customTraverseRemove(child); // Continue the traversal for all child objects
    });
  }, []);

  /**
   * Camera collision detection function
   */
  const cameraCollisionDetect = (delta: number) => {
    if (isEditMode || !camera) return;
    // Update collision detect ray origin and pointing direction
    // Which is from pivot point to camera position
    cameraRayOrigin.copy(pivot.position);
    camera.getWorldPosition(cameraPosition);
    cameraRayDir.subVectors(cameraPosition, pivot.position).normalize();

    const ray = camRayCastRef.current;
    ray.camera = camera; // <<< КЛЮЧОВО ДЛЯ LineSegments2
    ray.ray.origin.copy(cameraRayOrigin);
    ray.ray.direction.copy(cameraRayDir);
    ray.near = 0;
    ray.far = -camMaxDis; // твій максимум дистанції

    const hits = ray.intersectObjects(intersectObjects.current, true);
    if (hits.length && hits[0].distance <= -originZDis.current) {
      smallestDistance = Math.min(
        -hits[0].distance * camCollisionOffset,
        camCollisionMinDis,
      );
    } else {
      smallestDistance = originZDis.current;
    }

    // Rapier ray hit setup (optional)
    // rayHit = world.castRay(rayCast, rayLength + 1, true, null, null, character);
    // if (rayHit && rayHit.toi && rayHit.toi > originZDis) {
    //   smallestDistance = -rayHit.toi + 0.5;
    // } else if (rayHit == null) {
    //   smallestDistance = originZDis;
    // }

    // Update camera next lerping position, and lerp the camera
    camLerpingPoint.set(
      followCam.position.x,
      smallestDistance * Math.sin(-followCam.rotation.x),
      smallestDistance * Math.cos(-followCam.rotation.x),
    );

    followCam.position.lerp(
      camLerpingPoint,
      1 - Math.exp(-camCollisionSpeedMult * delta),
    ); // delta * 2 for rapier ray setup
  };

  const onMouseDown = useCallback(() => {
    isMouseDown = true;
  }, []);

  const onMouseUp = useCallback(() => {
    isMouseDown = false;
  }, []);

  useEffect(() => {
    // Initialize camera facing direction
    pivot.rotation.y = camInitDir.y;
    followCam.rotation.x = camInitDir.x;
    rebuildIntersectObjects();
    const unsubscribeRegistry = subscribeCameraCollisionMeshes(
      rebuildIntersectObjects,
    );

    // Prepare for followCam and pivot point
    pivot.add(followCam);
    scene.add(pivot);

    const onRemove = () => {
      if (camListenerTarget === "domElement") {
        gl.domElement.removeEventListener("mousedown", onMouseDown);
        gl.domElement.removeEventListener("mouseup", onMouseUp);
        gl.domElement.removeEventListener("mousemove", onDocumentMouseMove);
        gl.domElement.removeEventListener("mousewheel", onDocumentMouseWheel);
        // Touch event
        gl.domElement.removeEventListener("touchend", onTouchEnd);
        gl.domElement.removeEventListener("touchmove", onTouchMove);
      } else if (camListenerTarget === "document") {
        document.removeEventListener("mousedown", onMouseDown);
        document.removeEventListener("mouseup", onMouseUp);
        document.removeEventListener("mousemove", onDocumentMouseMove);
        document.removeEventListener("mousewheel", onDocumentMouseWheel);
        // Touch event
        document.removeEventListener("touchend", onTouchEnd);
        document.removeEventListener("touchmove", onTouchMove);
      }
    };

    if (camListenerTarget === "domElement" && !isEditMode) {
      gl.domElement.addEventListener("mousedown", onMouseDown);
      gl.domElement.addEventListener("mouseup", onMouseUp);
      gl.domElement.addEventListener("mousemove", onDocumentMouseMove);
      gl.domElement.addEventListener("mousewheel", onDocumentMouseWheel);
      // Touch event
      gl.domElement.addEventListener("touchend", onTouchEnd);
      gl.domElement.addEventListener("touchmove", onTouchMove, {
        passive: false,
      });
    } else if (camListenerTarget === "document") {
      document.addEventListener("mousedown", onMouseDown);
      document.addEventListener("mouseup", onMouseUp);
      document.addEventListener("mousemove", onDocumentMouseMove);
      document.addEventListener("mousewheel", onDocumentMouseWheel);
      // Touch event
      document.addEventListener("touchend", onTouchEnd);
      document.addEventListener("touchmove", onTouchMove, { passive: false });
    } else {
      onRemove();
      scene.remove(pivot);
    }

    return () => {
      onRemove();
      unsubscribeRegistry();
      scene.remove(pivot);
    };
  }, [isEditMode]);

  // If followCam is disabled set to disableFollowCamPos, target to disableFollowCamTarget
  useEffect(() => {
    if (disableFollowCam && camera) {
      if (disableFollowCamPos)
        camera.position.set(
          disableFollowCamPos.x,
          disableFollowCamPos.y,
          disableFollowCamPos.z,
        );
      if (disableFollowCamTarget)
        camera.lookAt(
          new Vector3(
            disableFollowCamTarget.x,
            disableFollowCamTarget.y,
            disableFollowCamTarget.z,
          ),
        );
    }
  }, [disableFollowCam, camera, disableFollowCamPos, disableFollowCamTarget]);

  // Handle scene add/remove objects events
  useEffect(() => {
    const onObjectAdded = (e: Object3DEventMap["childadded"]) =>
      customTraverseAdd(e.child);
    const onObjectRemoved = (e: Object3DEventMap["childadded"]) =>
      customTraverseRemove(e.child);
    scene.addEventListener("childadded", onObjectAdded);
    scene.addEventListener("childremoved", onObjectRemoved);
    return () => {
      scene.removeEventListener("childadded", onObjectAdded);
      scene.removeEventListener("childremoved", onObjectRemoved);
    };
  }, [scene, customTraverseAdd, customTraverseRemove, rebuildIntersectObjects]);

  return { pivot, followCam, cameraCollisionDetect };
};

export default useFollowCamera;
