import { RefObject, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { RELOAD_S, useProcessedStore, weaponRuntime } from "../store";
import { Bone, Camera, Group, Material, Object3D, PerspectiveCamera, Quaternion, SkinnedMesh, Vector3 } from "three";

/**
 * First-person arms taken from the character model itself, on top of the shared
 * controller's first-person camera. In first person a shader discards every vertex that is
 * not skinned to an arm bone, so only the character's own arms render. The camera sits at
 * the eyes (walking bob comes from the walk animation), the body turns with the view, and
 * the arms are pulled into a "hands in front" pose so they stay in frame.
 *
 * Runs at useFrame priority 1 — after the controller placed the camera and after the
 * animation mixer posed the skeleton — and therefore renders the frame itself.
 */

/**
 * Local arm/forearm rotations: hands shoulder-width apart, ~33° below the view centre,
 * elbows down at the sides. Solved offline from walk_man.glb's bind pose: the left arm by
 * search, the right arm as its exact world-space mirror (the rig's local axes aren't mirrored).
 */
const ARM_POSE: Record<string, Quaternion> = {
  LeftArm: new Quaternion(-0.1042, 0.4894, -0.4623, 0.7321).normalize(),
  LeftForeArm: new Quaternion(0.7491, 0.0127, -0.0052, 0.6623).normalize(),
  RightArm: new Quaternion(0.315, 0.7922, 0.3541, -0.3845).normalize(),
  RightForeArm: new Quaternion(0.0802, 0.0075, -0.7448, -0.6624).normalize(),
};
/** Bones whose skinned vertices stay visible in first person. */
const ARM_BONE = /^(Left|Right)(Arm|ForeArm|Hand)/;
const MAX_BONES = 64;
const X_AXIS = new Vector3(1, 0, 0);
/** How strongly the pose overrides the animation (the rest keeps a little arm swing). */
const POSE_WEIGHT = 0.85;
/** Eye position relative to the head bone, in model units (scaled at runtime). */
const EYE_UP = 0.1;
const EYE_FORWARD = 0.06;

type ArmsOnly = { value: number };
type Bones = { head: Bone; neck: Bone; hand: Bone; arms: [Bone, Quaternion][]; armsOnly: ArmsOnly };

/**
 * Gives each skinned mesh its own material copy that can hide everything but the arms.
 * Per vertex: sum of skin weights on arm bones; fragments below 0.5 are discarded.
 */
function installArmsOnlyMask(root: Object3D): ArmsOnly {
  const armsOnly: ArmsOnly = { value: 0 };
  root.traverse((object) => {
    if (!(object instanceof SkinnedMesh) || object.userData.armsOnlyMask) return;
    const mask = new Array<number>(MAX_BONES).fill(0);
    object.skeleton.bones.forEach((bone, i) => { if (i < MAX_BONES && ARM_BONE.test(bone.name)) mask[i] = 1; });
    const patch = (source: Material) => {
      const material = source.clone();
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uArmsOnly = armsOnly;
        shader.uniforms.uArmMask = { value: mask };
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", `#include <common>\nuniform float uArmMask[${MAX_BONES}];\nvarying float vArmWeight;`)
          .replace("#include <skinbase_vertex>", `#include <skinbase_vertex>
            vArmWeight = dot(skinWeight, vec4(uArmMask[int(skinIndex.x)], uArmMask[int(skinIndex.y)],
              uArmMask[int(skinIndex.z)], uArmMask[int(skinIndex.w)]));`);
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform float uArmsOnly;\nvarying float vArmWeight;")
          .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (uArmsOnly > 0.5 && vArmWeight < 0.5) discard;");
      };
      material.customProgramCacheKey = () => "processed-arms-only";
      return material;
    };
    object.material = Array.isArray(object.material) ? object.material.map(patch) : patch(object.material);
    object.userData.armsOnlyMask = true;
  });
  return armsOnly;
}

function findBones(root: Object3D): Bones | null {
  const head = root.getObjectByName("Head");
  const neck = root.getObjectByName("Neck");
  const hand = root.getObjectByName("RightHand");
  if (!(head instanceof Bone) || !(neck instanceof Bone) || !(hand instanceof Bone)) return null;
  const arms: [Bone, Quaternion][] = [];
  // Armed with a pistol: only the right arm takes the aiming pose; the left keeps the animation.
  for (const [name, pose] of Object.entries(ARM_POSE).filter(([n]) => n.startsWith("Right"))) {
    const bone = root.getObjectByName(name);
    if (bone instanceof Bone) arms.push([bone, pose]);
  }
  return { head, neck, hand, arms, armsOnly: installArmsOnlyMask(root) };
}

export function FirstPersonRig({ playerRef, enabled }: { playerRef: RefObject<Group | null>; enabled: boolean }) {
  const bones = useRef<Bones | null>(null);
  const eye = useMemo(() => new Vector3(), []);
  const scale = useMemo(() => new Vector3(), []);
  const rotated = useMemo(() => new Vector3(), []);
  const pitch = useMemo(() => new Quaternion(), []);
  const aim = useMemo(() => new Vector3(), []);
  const pistol = useRef<Group>(null);
  const camera = useThree((three) => three.camera);

  // Wider FOV in first person so the hands and the room both fit.
  useEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    camera.fov = enabled ? 72 : 58;
    camera.updateProjectionMatrix();
  }, [camera, enabled]);

  // Show the whole body again when leaving first person.
  useEffect(() => {
    if (enabled) return;
    if (bones.current) bones.current.armsOnly.value = 0;
    playerRef.current?.position.set(0, 0, 0);
    playerRef.current?.quaternion.identity();
  }, [enabled, playerRef]);

  useFrame(({ gl, scene, camera }, delta) => {
    applyRig(camera, Math.min(delta, 0.05));
    gl.render(scene, camera);
  }, 1);

  function applyRig(camera: Camera, dt: number) {
    const root = playerRef.current;
    if (!root) return;
    if (!bones.current || !bones.current.head.parent) bones.current = findBones(root);
    const b = bones.current;
    const body = root.parent; // the controller's modelRef group
    if (!b || !body) return;

    // Armed: the body always faces the aim direction (camera yaw), in both camera modes.
    camera.getWorldDirection(aim);
    const yaw = Math.atan2(aim.x, aim.z);
    body.rotation.y = yaw;
    for (const [bone, pose] of b.arms) bone.quaternion.slerp(pose, POSE_WEIGHT);

    if (enabled) {
      b.armsOnly.value = 1;
      // Eye point in the model's own space (independent of the pitch transform applied below).
      b.head.updateWorldMatrix(true, false);
      root.worldToLocal(b.head.getWorldPosition(eye));
      const s = b.neck.getWorldScale(scale).y;
      eye.y += EYE_UP * s;
      eye.z += EYE_FORWARD * s;
      // Pitch the whole (hidden) model around the eye so the arms stay fixed in the frame.
      // YXZ camera from the controller: looking down = negative x.
      pitch.setFromAxisAngle(X_AXIS, -camera.rotation.x);
      root.quaternion.copy(pitch);
      root.position.copy(eye).sub(rotated.copy(eye).applyQuaternion(pitch));
      body.updateWorldMatrix(true, false);
      camera.position.copy(body.localToWorld(rotated.copy(eye)));
    }

    // Recoil: kick the view up a little (the controller re-sets rotation every frame).
    const w = weaponRuntime;
    w.kick *= Math.exp(-14 * dt);
    camera.rotateX(w.kick * 0.035);
    camera.getWorldDirection(w.aim);

    // Pistol in the right hand, barrel along the view; dips and rolls while reloading.
    const gun = pistol.current;
    if (!gun) return;
    b.hand.updateWorldMatrix(true, false);
    b.hand.getWorldPosition(gun.position);
    gun.quaternion.copy(camera.quaternion);
    const { reloadingUntil } = useProcessedStore.getState();
    const reload = reloadingUntil > 0 ? Math.sin(Math.PI * Math.min(1, 1 - (reloadingUntil - performance.now()) / (RELOAD_S * 1000))) : 0;
    gun.translateY(0.03 - reload * 0.14);
    gun.translateZ(w.kick * 0.06);
    gun.rotateX(w.kick * 0.6);
    gun.rotateZ(reload * 0.9);
    gun.updateMatrixWorld();
    gun.localToWorld(w.muzzle.copy(MUZZLE));
  }

  return <group ref={pistol} userData={{ camExcludeCollision: true }} scale={1.3}>
    <Pistol />
  </group>;
}

/** Low-poly Makarov-style pistol, barrel along -Z (camera forward), grip at the origin. */
const MUZZLE = new Vector3(0, 0.05, -0.16);
function Pistol() {
  return <group>
    <mesh position={[0, 0.05, -0.055]}><boxGeometry args={[0.03, 0.034, 0.17]} /><meshLambertMaterial color="#2a2c2e" flatShading /></mesh>
    <mesh position={[0, 0.026, -0.05]}><boxGeometry args={[0.027, 0.018, 0.15]} /><meshLambertMaterial color="#1e2022" flatShading /></mesh>
    <mesh position={[0, -0.02, 0.012]} rotation={[0.28, 0, 0]}><boxGeometry args={[0.028, 0.095, 0.04]} /><meshLambertMaterial color="#4a3020" flatShading /></mesh>
    <mesh position={[0, 0.006, -0.035]}><boxGeometry args={[0.012, 0.022, 0.05]} /><meshLambertMaterial color="#1e2022" flatShading /></mesh>
    <mesh position={[0, 0.071, 0.02]}><boxGeometry args={[0.012, 0.01, 0.012]} /><meshLambertMaterial color="#111" /></mesh>
  </group>;
}
