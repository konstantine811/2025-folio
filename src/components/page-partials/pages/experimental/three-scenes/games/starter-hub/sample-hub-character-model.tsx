import type { PoseLayer } from "../../character-controller/character-animation/pose-corrections";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { useFrame } from "@react-three/fiber";
import { useAnimations, useFBX, useGLTF } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { type AnimationAction, type AnimationClip, type Bone, Group, MathUtils, Mesh, type Object3D, Vector3 } from "three";
import { adaptMixamoClip, spreadArms } from "../../character-controller/character-animation/adapt-mixamo-clip";
import { trackGroundSpeed } from "../../character-controller/character-animation/ground-speed";
import { createTurnClip, type TurnInPlaceDriver } from "../../character-controller/character-animation/turn-in-place";
import { type TurnClipSet, useTurnInPlace } from "../../character-controller/character-animation/use-turn-in-place";
import { hubHandClip, installHubFingers } from "./hub-fingers";
import { sampleHubConfig } from "./sample-hub.config";

type SampleHubCharacterModelProps = {
  corrections?: PoseLayer;
  isMoving: boolean;
  isSprinting: boolean;
  isGrounded: boolean;
  /** When provided, drive RUN by ground travel up to this speed (m/s). */
  sprintSpeed?: number;
  /** extra locomotion clip speed (e.g. slower walk up stairs) */
  animTimeScale?: number;
  /**
   * Turn in place with the Locomotion Pack clips (loaded on demand). While it
   * is set the pack's idle replaces the model's — its stance matches the
   * turns' first and last frames, so idle ⇄ turn blends without a pop.
   */
  turnDriver?: TurnInPlaceDriver;
};

type PackClips = { idle: AnimationClip; turns: TurnClipSet };

const PACK_IDLE = "PACK_IDLE";
/**
 * The pack's clips hold the arms ~7° from the body, this character's own idle
 * ~15° — with these proportions the hands would brush the thighs.
 */
const PACK_ARM_SPREAD = MathUtils.degToRad(8);
const packUrl = (file: string) => encodeURI(`${sampleHubConfig.locomotionPack.dir}/${file}`);

/**
 * The outline is a black shell a little larger than the body. A wall can push
 * the follow camera this close to a bone (m), often the raised right arm while
 * aiming over that shoulder. From inside the shell the view turns black. Up
 * close the outline is not needed, so it hides.
 */
const OUTLINE_HIDE = 0.4;
const OUTLINE_SHOW = 0.5;
/** fingers and toes sit inside the hands and feet: the limb bones are enough */
const SMALL_BONE = /thumb|index|middle|ring|pinky|toe|_end$|end$/i;
const camAt = new Vector3();
const boneAt = new Vector3();

/** Loads the Locomotion Pack FBX files and adapts them to this character. */
function LocomotionPackLoader({ target, onLoad }: { target: Object3D; onLoad: (clips: PackClips) => void }) {
  const { files } = sampleHubConfig.locomotionPack;
  const idleFbx = useFBX(packUrl(files.idle));
  const left90 = useFBX(packUrl(files.left90));
  const right90 = useFBX(packUrl(files.right90));
  const left180 = useFBX(packUrl(files.left180));
  const right180 = useFBX(packUrl(files.right180));

  const clips = useMemo<PackClips>(() => {
    const idle = adaptMixamoClip({ source: idleFbx, target, name: PACK_IDLE, skipMissingBones: true });
    const turn = (fbx: typeof left90, name: string) => {
      const t = createTurnClip(fbx, target, name, idle);
      spreadArms(t.clip, target, PACK_ARM_SPREAD);
      return { ...t, clip: hubHandClip(t.clip) };
    };
    const turns = {
      left90: turn(left90, "TURN_L90"),
      right90: turn(right90, "TURN_R90"),
      left180: turn(left180, "TURN_L180"),
      right180: turn(right180, "TURN_R180"),
    };
    spreadArms(idle, target, PACK_ARM_SPREAD); // after the turns: they rebase onto its first key
    return { idle: hubHandClip(idle), turns };
  }, [idleFbx, left90, right90, left180, right180, target]);

  useEffect(() => onLoad(clips), [clips, onLoad]);
  return null;
}

export function SampleHubCharacterModel({
  isMoving,
  isSprinting,
  isGrounded,
  sprintSpeed,
  animTimeScale = 1,
  turnDriver,
  corrections,
}: SampleHubCharacterModelProps) {
  const group = useRef<Group>(null);
  const activeClip = useRef<string | null>(null);
  const { scene: source, animations } = useGLTF(sampleHubConfig.modelPath);
  const scene = useMemo(() => {
    const model = clone(source);
    installHubFingers(model);
    return model;
  }, [source]);
  const clips = useMemo(() => animations.map(hubHandClip), [animations]);
  const { actions, mixer } = useAnimations(clips, group);
  const [pack, setPack] = useState<PackClips | null>(null);

  const packIdle = useMemo(() => (pack ? mixer.clipAction(pack.idle, scene) : null), [pack, mixer, scene]);
  const action = (name: string): AnimationAction | null =>
    name === PACK_IDLE ? packIdle : (actions[name] ?? null);

  useEffect(() => {
    scene.traverse((child) => {
      if (child instanceof Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
  }, [scene]);

  // by material: some body parts carry "outline" in their mesh name
  const outline = useMemo(() => {
    const meshes: Mesh[] = [];
    const bones: Object3D[] = [];
    scene.traverse((o) => {
      if (o instanceof Mesh && !Array.isArray(o.material) && o.material.name.startsWith("outline")) meshes.push(o);
      if ((o as Bone).isBone && !SMALL_BONE.test(o.name)) bones.push(o);
    });
    return { meshes, bones, shown: true };
  }, [scene]);
  useFrame(({ camera }) => {
    if (!outline.bones.length || !outline.meshes.length) return;
    camera.getWorldPosition(camAt);
    let nearest = Infinity;
    for (const bone of outline.bones) nearest = Math.min(nearest, camAt.distanceToSquared(bone.getWorldPosition(boneAt)));
    const show = Math.sqrt(nearest) > (outline.shown ? OUTLINE_HIDE : OUTLINE_SHOW);
    if (show === outline.shown) return;
    outline.shown = show;
    for (const mesh of outline.meshes) mesh.visible = show;
  });

  useEffect(() => {
    let targetAnimation: string = packIdle ? PACK_IDLE : sampleHubConfig.animationNames.idle;
    if (!isGrounded) {
      targetAnimation = sampleHubConfig.animationNames.fall;
    } else if (isMoving) {
      targetAnimation = sampleHubConfig.animationNames.run;
    }

    const runSpeed = (isMoving && isSprinting ? 1.25 : 1) * (isMoving ? animTimeScale : 1);

    if (activeClip.current === targetAnimation) {
      const current = action(targetAnimation);
      if (current) current.timeScale = runSpeed;
      return;
    }

    const nextAction = action(targetAnimation);
    if (!nextAction) return;

    const prevName = activeClip.current;
    if (!prevName) {
      nextAction.reset().fadeIn(0.12).play();
      nextAction.timeScale = runSpeed;
      activeClip.current = targetAnimation;
      return;
    }

    const prevAction = action(prevName);
    if (prevAction) {
      nextAction.reset().fadeIn(0.15).play();
      nextAction.timeScale = runSpeed;
      prevAction.crossFadeTo(nextAction, 0.15, sprintSpeed === undefined);
    } else {
      nextAction.reset().fadeIn(0.12).play();
      nextAction.timeScale = runSpeed;
    }
    activeClip.current = targetAnimation;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `action` only reads actions / packIdle
  }, [actions, packIdle, isGrounded, isMoving, isSprinting, animTimeScale, sprintSpeed]);

  const groundSpeed = useMemo(trackGroundSpeed, []);
  useFrame((_, dt) => {
    if (sprintSpeed === undefined) return;
    const speed = groundSpeed(scene, dt, sprintSpeed);
    const run = actions[sampleHubConfig.animationNames.run];
    if (run) run.setEffectiveTimeScale(speed * run.getClip().duration / sampleHubConfig.runTravel);
  }, -1);

  useFrame(() => {
    if (corrections && activeClip.current) corrections.follow(action(activeClip.current));
  });

  useTurnInPlace({
    driver: turnDriver,
    mixer,
    root: scene,
    clips: pack?.turns ?? null,
    idle: packIdle,
    isMoving,
    isGrounded,
  });

  return (
    <>
      <primitive ref={group} object={scene} dispose={null} />
      {turnDriver && (
        <Suspense fallback={null}>
          <LocomotionPackLoader target={scene} onLoad={setPack} />
        </Suspense>
      )}
    </>
  );
}
