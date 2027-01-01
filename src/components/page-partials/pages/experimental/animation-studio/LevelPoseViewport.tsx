import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { Canvas, createPortal, useFrame, useLoader, useThree } from "@react-three/fiber";
import { Grid, OrbitControls, TransformControls, useGLTF } from "@react-three/drei";
import type { OrbitControls as Orbit } from "three-stdlib";
import { Group, Mesh, Object3D, Quaternion, SkeletonHelper, SkinnedMesh, Vector3 } from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import {
  degrees, GRIP, isProp, keyAt, offsetAt, setDegrees, ZERO,
  type Offset, type PoseId, type PoseSet, type Triple,
} from "../three-scenes/character-controller/character-animation/pose-corrections";
import { FLASHLIGHT_LENS_Z, FLASHLIGHT_URL } from "../three-scenes/character-controller/character-attachment/flashlight-model";
import { URLS } from "../three-scenes/character-controller/rifle/rifle-animation";
import { RIFLE_MODEL } from "../three-scenes/character-controller/rifle/rifle-config";
import { sciFiCharacterConfig } from "../three-scenes/demo-scenes/sci-fi/character/sci-fi.config";
import { useStableWalkAnimations } from "../three-scenes/demo-scenes/sci-fi/character/useStableWalkAnimations";
import { ThemePalette } from "@/config/theme-colors.config";
import { useThemeStore } from "@/storage/themeStore";
import { ENVIRONMENT_PRESETS } from "../three-scenes/games/level-kit/level-environment";
import { heroModels } from "../three-scenes/games/level-kit/components/hero-models";
import type { LevelHero } from "../three-scenes/games/level-kit/level.types";
import { dressRonin } from "../three-scenes/games/level-kit/inventory/ronin";
import { dressViter } from "../three-scenes/games/level-kit/inventory/viter";
import { wardrobeOf } from "../three-scenes/games/level-kit/inventory/inventory-store";
import { obriiPilotRig, pilotClips } from "../three-scenes/games/level-kit/components/obrii-pilot-rig";
import type { PlayCharacter } from "../three-scenes/games/level-kit/use-level-editor-store";
import type { LevelSfx } from "../three-scenes/games/level-kit/audio/level-sfx";
import { sampleHubConfig } from "../three-scenes/games/starter-hub/sample-hub.config";
import { ViewportBoundary, type Transport } from "./StudioViewport";
import FingerOverlay, { type ProjectFingers } from "./FingerOverlay";
import { gearOf, isFinger, type EditMode, type Focus, type Gear } from "./level-poses";
import { buildPreview } from "./level-preview";
import type { GeneratedMotion } from "../three-scenes/character-controller/character-animation/generated-motion";

const identity = new Quaternion();
const pack = sampleHubConfig.locomotionPack;
const IDLE = [encodeURI(pack.dir + "/" + pack.files.idle)];
const PILOT_STABLE = ["Walk", "Run", "Idle"];
type Props = {
  character: PlayCharacter;
  hero: LevelHero;
  pose: PoseId;
  motion?: GeneratedMotion;
  edits: PoseSet;
  selected: string;
  focus: { view: Focus };
  pitch: number;
  visible: boolean;
  attachment: Gear;
  skeleton: boolean;
  fingers: boolean;
  gizmo: boolean;
  mode: EditMode;
  value: Offset;
  keyed: boolean;
  transport: RefObject<Transport>;
  sound: RefObject<LevelSfx | null>;
  onGripLimited: (limited: boolean) => void;
  onDuration: (duration: number) => void;
  onTime: (time: number) => void;
  onSelect: (bone: string) => void;
  onPause: () => void;
  onChange: (value: Offset) => void;
};

function PoseRig(props: Props & { project: RefObject<ProjectFingers | null> }) {
  const { character, attachment, pose, pitch, edits, selected, focus, transport, onDuration, onTime } = props;
  const gear = gearOf(pose);
  const theme = useThemeStore(s => s.selectedTheme);
  const asset = useGLTF(heroModels[props.hero]);
  const [prop] = useGLTF(attachment === "free" ? [] : [attachment === "rifle" ? RIFLE_MODEL : FLASHLIGHT_URL]);
  const pilotRun = character === "obrii" && gear !== "rifle" && pose.endsWith(".run");
  const fbxs = useLoader(FBXLoader, gear === "rifle" ? URLS : pilotRun ? [obriiPilotRig.runClip] : IDLE) as Group[];
  const animations = useMemo(() => pilotRun ? pilotClips(asset.scene, asset.animations, fbxs[0]) : asset.animations,
    [pilotRun, asset, fbxs]);
  const stable = useStableWalkAnimations({
    animations, walkAnimationNames: PILOT_STABLE, stableBoneTracks: sciFiCharacterConfig.stableWalkBoneTracks,
  });
  const rig = useMemo(() => buildPreview(character, pose, asset.scene,
    character === "hub" ? asset.animations : stable, fbxs, prop?.scene, attachment, props.motion),
  [character, pose, asset, stable, fbxs, prop, attachment, props.motion]);
  useLayoutEffect(() => {
    if (props.hero === "ronin") return dressRonin(rig.model, wardrobeOf("ronin").worn);
    if (props.hero === "viter") return dressViter(rig.model, wardrobeOf("viter").worn);
  }, [props.hero, rig]);
  const invalidate = useThree(state => state.invalidate);
  useLayoutEffect(() => { invalidate(); });
  const helper = useMemo(() => new SkeletonHelper(rig.stage), [rig]);
  const orbit = useRef<Orbit>(null);
  const joints = useMemo(() => new Map<string, Mesh>(), []);
  const active = useRef<Mesh>(null);
  const handle = useMemo(() => new Object3D(), []);
  const drag = useRef<{ start: Vector3; original: Quaternion; value: Offset; base: Quaternion; key: Quaternion } | null>(null);
  const frame = useMemo(() => ({
    point: new Vector3(), handCenter: new Vector3(), delta: new Vector3(), previous: new Vector3(), q: new Quaternion(), fit: 1, reset: true, limited: false,
  }), []);
  useLayoutEffect(() => { frame.reset = true; }, [focus, rig, frame]);
  useLayoutEffect(() => { onDuration(rig.duration); }, [onDuration, rig]);
  useEffect(() => () => {
    helper.dispose();
    rig.model.traverse(node => { if (node instanceof SkinnedMesh) node.skeleton.dispose(); });
  }, [rig, helper]);

  useFrame(({ camera, size, invalidate }, dt) => {
    const t = transport.current;
    const before = t.time;
    const landed = rig.magazineLanded;
    if (t.playing) {
      t.time = (t.time + Math.min(dt, 0.1) * t.speed) % rig.duration;
      onTime(t.time);
      invalidate();
    }
    const phase = Math.min(t.time / rig.duration, 1);
    const amount = rig.sample(phase, pitch, edits);
    // Timeline seeks also sample the rig. Only audible forward playback
    // crosses cue points, including the wrap to frame zero.
    const sfx = props.sound.current;
    if (t.playing && sfx) {
      const wrapped = t.time < before;
      if (pose === "rifle.reload") {
        sfx.reload(wrapped ? -1 : before / rig.duration, phase);
        if (rig.magazineLanded && !landed) sfx.magazine("floor");
      } else if (pose === "rifle.fire" && ((before === 0 && t.time > 0) || wrapped)) {
        sfx.shot(true);
        sfx.casing("floor", undefined, 0.62 / t.speed);
      }
    }
    if (frame.limited !== (amount < 1)) {
      frame.limited = amount < 1;
      props.onGripLimited(frame.limited);
    }
    rig.item.visible = props.visible;
    const picked = rig.nodes.get(selected);
    if (picked && !drag.current) {
      picked.getWorldPosition(handle.position);
      picked.getWorldQuaternion(handle.quaternion);
      if (props.mode === "shift" || (selected === GRIP && amount < 1)) {
        offsetAt(edits[pose]?.[selected], phase, frame.q, frame.delta);
        // The grip may be reach-limited. Start a drag in the original local
        // axes even if the rig could only realize part of the requested turn.
        if (props.mode === "shift") {
          if (selected === GRIP && amount < 1) frame.q.slerp(identity, 1 - amount);
          handle.quaternion.multiply(frame.q.invert());
        } else handle.quaternion.multiply(frame.q.slerp(identity, amount));
      }
      handle.updateMatrixWorld(true);
    }
    const view = focus.view;
    const hand = view === "right" || view === "left";
    const reload = view === "upper" && pose === "rifle.reload";
    const h = character === "hub" ? 2.47 : 1.8;
    // Leave room for raised hands above the head, below the viewport controls.
    const fullMotion = view === "body" && props.motion;
    if (hand) {
      const wrist = rig.nodes.get(view + "hand")!;
      // Focus on the actual folded hand. Keep that point in wrist space so
      // rotating a finger doesn't move the camera under the pointer.
      if (frame.reset) {
        const middle = rig.nodes.get(view + "fingermiddle2");
        const knuckle = middle ?? rig.nodes.get(view + "handindex2") ?? wrist;
        const fraction = middle ? 0.84 : view === "left" ? 0.96 : 0.82;
        wrist.worldToLocal(knuckle.getWorldPosition(frame.handCenter)).multiplyScalar(fraction);
      }
      wrist.localToWorld(frame.point.copy(frame.handCenter));
    }
    else if (fullMotion) frame.point.set(0, h * .55, 0);
    else if (reload) frame.point.set(h * 0.05, h * 0.735, h * 0.14);
    else frame.point.set(0, h * (view === "body" ? 0.49 : 0.75), view === "body" ? 0 : h * (attachment === "rifle" ? 0.165 : 0.09));
    const controls = orbit.current;
    if (controls && !drag.current) {
      // Keep the chosen orbit and zoom while resizing the editor panes.
      const aspect = size.width / Math.max(1, size.height);
      const fit = Math.max(1, (hand ? 1.08 : view === "body" ? 0.78 : 1.36) / Math.max(0.1, aspect));
      if (frame.reset) {
        controls.target.copy(frame.point);
        const close = character === "hub" && gear === "rifle" && view === "left" && pose !== "rifle.reload";
        const distance = (hand ? (close ? 0.38 : 0.435) : h * (fullMotion ? 2.30 : view === "body" ? 1.98 : reload ? 1.04 : 0.78)) * fit;
        if (reload) {
          // Frame the whole exchange from the side with the spare magazine.
          camera.position.set(1, 0.14, 0.68);
        } else if (hand && gear === "rifle") {
          // Look at the four fingers on the near side of the handguard.
          camera.position.set(-1, 0.12, view === "left" ? 0.6 : 1.1);
        } else if (view === "right" && character === "hub" && pose.startsWith("lit.")) {
          camera.position.set(1, 0.34, 0.31);
        } else camera.position.set(view === "left" ? 1 : -1, hand ? 0.25 : 0.22, hand ? 0.57 : 0.85);
        camera.position.normalize().multiplyScalar(distance).add(frame.point);
        frame.reset = false;
      } else {
        if (hand) {
          frame.delta.subVectors(frame.point, frame.previous);
          controls.target.add(frame.delta);
          camera.position.add(frame.delta);
        }
        if (fit !== frame.fit) camera.position.sub(controls.target).multiplyScalar(fit / frame.fit).add(controls.target);
      }
      frame.fit = fit;
      controls.update();
      frame.previous.copy(frame.point);
    }
    if (props.project.current) {
      camera.updateMatrixWorld();
      props.project.current(camera, size, rig.nodes);
    }
    const unit = camera.position.distanceTo(handle.position) / Math.max(220, size.height);
    if (active.current) {
      active.current.position.copy(handle.position);
      active.current.scale.setScalar(unit * 3.6);
    }
    for (const [name, dot] of joints) {
      rig.nodes.get(name)?.getWorldPosition(dot.position);
      dot.scale.setScalar(unit * 2.9);
    }
  });

  // A unit-scale proxy avoids parent scaling (Mixamo cm vs pilot m). Convert
  // back through the unedited joint frame, never through a changing camera.
  const begin = () => {
    props.onPause();
    const track = edits[pose]?.[selected];
    const base = track?.base ?? ZERO, key = keyAt(track?.keys ?? [], transport.current.time / rig.duration);
    const original = handle.quaternion.clone();
    const baseQ = setDegrees(new Quaternion(), base.rotation);
    const keyQ = setDegrees(new Quaternion(), key.rotation);
    if (props.mode === "rotation") original.multiply(keyQ.clone().invert()).multiply(baseQ.clone().invert());
    drag.current = { original: original.invert(), start: handle.position.clone(), value: props.keyed ? key : base, base: baseQ, key: keyQ };
  };
  const change = () => {
    const d = drag.current;
    if (!d) return;
    if (props.mode === "shift") {
      const delta = handle.position.clone().sub(d.start).applyQuaternion(d.original).multiplyScalar(1000);
      const shift = d.value.shift.map((v, i) => v + delta.getComponent(i)) as Triple;
      props.onChange({ ...d.value, shift });
    } else {
      const q = d.original.clone().multiply(handle.quaternion);
      if (props.keyed) q.premultiply(d.base.clone().invert());
      else q.multiply(d.key.clone().invert());
      props.onChange({ ...d.value, rotation: degrees(q) });
    }
  };
  const show = props.gizmo && rig.nodes.has(selected);
  return <>
    <OrbitControls ref={orbit} makeDefault minDistance={0.06} maxDistance={12} enableDamping={false} />
    <primitive object={rig.stage} dispose={null} />
    {attachment === "torch" && pose.startsWith("lit.") && createPortal(
      <group position-z={FLASHLIGHT_LENS_Z}>
        <mesh>
          <circleGeometry args={[0.029, 32]} />
          <meshBasicMaterial color="#ffefc0" toneMapped={false} />
        </mesh>
        <mesh position-z={0.38} rotation-x={-Math.PI / 2}>
          <coneGeometry args={[0.23, 0.76, 32, 1, true]} />
          <shaderMaterial transparent depthWrite={false}
            vertexShader="varying float fade; void main(){fade=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}"
            fragmentShader="varying float fade; void main(){gl_FragColor=vec4(1.,.92,.72,.18*fade*fade);}" />
        </mesh>
      </group>, rig.item
    )}
    <primitive object={helper} visible={props.skeleton} dispose={null} />
    <primitive object={handle} />
    {props.skeleton && Array.from(rig.nodes.keys()).filter(name => !isProp(name) && !(props.fingers && isFinger(name))).map(name =>
      <mesh key={name} ref={node => { if (node) joints.set(name, node); else joints.delete(name); }}
        onClick={event => { if (event.delta < 4) { event.stopPropagation(); props.onSelect(name); } }} renderOrder={21}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshBasicMaterial color="#99d9ff" transparent depthTest={false} depthWrite={false} toneMapped={false} />
      </mesh>)}
    {rig.nodes.has(selected) && !(props.fingers && isFinger(selected)) && <mesh ref={active} renderOrder={22}>
      <sphereGeometry args={[1, 16, 10]} />
      <meshBasicMaterial color={ThemePalette[theme].primary} transparent depthTest={false} depthWrite={false} toneMapped={false} />
    </mesh>}
    {show && <TransformControls object={handle} mode={props.mode === "rotation" ? "rotate" : "translate"}
      size={0.68} space="local" onMouseDown={begin} onObjectChange={change} onMouseUp={() => { drag.current = null; }} />}
  </>;
}

export default function LevelPoseViewport(props: Props) {
  const project = useRef<ProjectFingers | null>(null);
  const view = props.focus.view;
  return <ViewportBoundary>
    <Canvas frameloop="demand" dpr={[1, 1.6]} camera={{ fov: 37, near: 0.008, far: 90 }} style={{ touchAction: "none" }}>
      <hemisphereLight args={["#e0efff", "#bb967b", 1.8]} />
      <directionalLight position={[-4, 6, 3]} intensity={2.9} />
      <directionalLight position={[3, 3, -4]} intensity={3.8} color="#b3d8ff" />
      <directionalLight position={[3, 0, 2]} intensity={1.2} color="#ffe0bf" />
      <color attach="background" args={[ENVIRONMENT_PRESETS.day.env.skyColor]} />
      <Grid args={[40, 40]} position-y={-0.02} fadeDistance={13} fadeStrength={1.5}
        cellSize={0.25} sectionSize={1} cellColor="#5b6475" sectionColor="#8892a6"
        cellThickness={0.65} sectionThickness={1} />
      <Suspense fallback={null}>
        <PoseRig {...props} project={project} />
      </Suspense>
    </Canvas>
    {props.fingers && (view === "right" || view === "left") && <FingerOverlay side={view} pilot={props.character === "obrii"}
      selected={props.selected} project={project} onSelect={props.onSelect} mode={props.mode}
      value={props.value} onChange={props.onChange} />}
  </ViewportBoundary>;
}
