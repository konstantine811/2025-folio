import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { CylinderCollider, RigidBody, useBeforePhysicsStep, type RapierRigidBody } from "@react-three/rapier";
import { useEffect, useMemo, useRef } from "react";
import { MathUtils, type Group, type MeshStandardMaterial, type SkinnedMesh, type Vector3 } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { starterHubCollision } from "../../../games/starter-hub/starter-hub-collision";
import { playerIntent, usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import type { DeckCableWorld } from "../cables/cable-colliders";
import type { PikLink } from "./pik-dialogue";
import { remark, shipPulse, useShipLife } from "../ship/ship-life";
import { consoles, windowShot } from "../ship/ship-view";
import { contactMap } from "../deck/contact-map";
import { torchBeam } from "../deck/equipment";
import { PikBrain } from "./pik-brain";
import { gameMenu } from "../../../character-controller/hud/use-game-menu";
import { type Expedition, companionBody, dock } from "../ship/expedition";
import { CompanionTrail } from "./companion-trail";

// The same cone and falloff as the deck's torchLight().
const torchShade = /* glsl */ `
  uniform vec4 torchPos;
  uniform vec4 torchDir;
  varying vec3 vTorchWorld, vTorchNormal;
  vec3 torchLight() {
    if (torchPos.w <= 0.) return vec3(0.);
    vec3 d = vTorchWorld - torchPos.xyz;
    float r2 = max(dot(d, d), 1e-4);
    vec3 l = d * inversesqrt(r2);
    float cone = smoothstep(torchDir.w, mix(torchDir.w, 1., .55), dot(l, torchDir.xyz));
    float facing = max(0., dot(normalize(vTorchNormal), -l));
    float reach = max(0., 1. - r2 / 196.);
    return vec3(1., .94, .82) * torchPos.w * cone * facing * reach * reach / (.35 + r2);
  }
`;

function prepare(source: Group) {
  const model = clone(source);
  const body = model.getObjectByName("PIK") as SkinnedMesh;
  const material = (body.material as MeshStandardMaterial).clone();
  body.material = material;
  body.userData.camExcludeCollision = true;
  const power = { value: 0 }, blink = { value: 1 }, speech = { value: 0 }, alert = { value: 0 };
  // The top half of the atlas contains the same glass with and without
  // phosphors. Only display fragments read a second texel during a blink.
  material.onBeforeCompile = shader => {
    shader.uniforms.power = power;
    shader.uniforms.blink = blink;
    shader.uniforms.speech = speech;
    shader.uniforms.alert = alert;
    shader.uniforms.torchPos = { value: torchBeam.position };
    shader.uniforms.torchDir = { value: torchBeam.direction };
    // The pilot's flashlight has no three.js light: the deck shades its beam
    // itself (equipment.ts). Light PIK with the same cone, on its skinned normals.
    shader.vertexShader = "varying vec3 vTorchWorld, vTorchNormal;\n" + shader.vertexShader.replace(
      "#include <skinning_vertex>",
      `#include <skinning_vertex>
      vTorchWorld = (modelMatrix * vec4(transformed, 1.)).xyz;
      vTorchNormal = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = "uniform float power, blink, speech, alert;\n" + torchShade + shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `outgoingLight += diffuseColor.rgb * torchLight();
      if (vMapUv.y < .375 && vMapUv.x > .5) {
        vec2 p = (vMapUv * 1024. - vec2(516., 4.)) / vec2(504., 376.);
        vec3 glass = diffuseColor.rgb;
        if (power < 1. || blink < 1.) {
          float eye = length((abs(p - vec2(.5, .582)) - vec2(.29, 0.)) / vec2(.08, .118));
          float lid = smoothstep(blink * .159, blink * .159 + .017, abs(p.y - .582));
          lid *= (1. - smoothstep(1.1, 1.7, eye)) * (1. - smoothstep(.74, 1., blink));
          glass = mix(texture2D(map, vMapUv - vec2(.5, 0.)).rgb, glass, power * (1. - lid));
        }
        // Audio envelope drives the little equaliser on the visor.
        if (speech > .001 && abs(p.x - .5) < .115) {
          float band = floor((p.x - .5) * 40. + .5);
          float meter = .006 + speech * (.029 + .045 * cos(band * .36));
          float bar = (1. - smoothstep(meter, meter + .006, abs(p.y - .746))) *
            (1. - smoothstep(.005,.01,abs((p.x - .5) - band * .025)));
          glass = mix(glass, vec3(.4,.8,1.),bar);
        }
        float standby = (1. - power) * (1. - smoothstep(.038, .046, length((p - vec2(.5,.79)) * vec2(1.,7.))));
        outgoingLight = glass * (.7 + 1.08 * power + .26 * speech) + vec3(.08,.28,.98) * standby;
        // Alarm: the visor phosphors run red.
        outgoingLight = mix(outgoingLight, vec3(1., .16, .08) * (.35 + 1.6 * dot(outgoingLight, vec3(.3, .55, .15))), alert * power);
      }
      #include <opaque_fragment>`,
    );
  };
  const bone = (name: string) => body.skeleton.getBoneByName(name)!;
  const legs = ["L", "R"].map(s => ({
    arm: bone("Arm" + s), hip: bone("Hip" + s), knee: bone("Knee" + s), foot: bone("Foot" + s),
  }));
  return { model, body, legs, frame: bone("Frame"), head: bone("Visor"), power, blink, speech, alert, material, patch: contactMap() };
}

export function Companion({ player, cableWorld, expedition, link }: {
  player: Vector3; cableWorld: DeckCableWorld; expedition: Expedition; link: PikLink;
}) {
  const { online } = expedition;
  const source = useGLTF("/3d-models/obrii/pik.glb");
  const rig = useMemo(() => prepare(source.scene), [source]);
  const root = useRef<Group>(null);
  const body = useRef<RapierRigidBody>(null);
  const motion = useMemo(() => ({ path: new CompanionTrail(), brain: new PikBrain(), lastObservation: "", time: 0, poseTime: 0, point: 0, turn: 0, side: 0, angle: 0 }), []);
  useEffect(() => () => {
    rig.material.dispose();
    rig.patch.dispose();
    rig.body.skeleton.dispose();
  }, [rig]);

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    let dispose: (() => void) | undefined;
    import("./pik-navigation").then(module => module.loadNavigation(controller.signal)).then(nav => {
      if (controller.signal.aborted) return nav.dispose();
      motion.path.plan = nav.plan;
      dispose = nav.dispose;
    }).catch(error => {
      if (!controller.signal.aborted) console.warn("PIK is using the pilot trail", error);
    });
    return () => {
      controller.abort();
      motion.path.plan = undefined;
      dispose?.();
    };
  }, [motion, online]);

  // Drive each fixed step, including when a slow frame contains several steps.
  useBeforePhysicsStep(world => {
    if (!body.current) return;
    if (!online) {
      if (motion.time > 0) {
        motion.path.park();
        motion.brain = new PikBrain();
        body.current.setNextKinematicTranslation(motion.path);
        motion.time = 0;
      }
      return;
    }
    const pilot = usePlayerPositionStore.getState().position ?? player;
    motion.time += world.timestep;
    const life = useShipLife.getState();
    const busy = gameMenu.open || life.console || life.viewing || link.choosingTopic || link.speaking ||
      shipPulse.danceUntil > performance.now() / 1000;
    const inspecting = motion.brain.step === "inspect";
    motion.brain.update(motion.time, pilot, motion.path, expedition, life.alarm, busy, world.timestep, playerIntent, link.learning);
    const outing = motion.brain.life.outing;
    if (!inspecting && motion.brain.step === "inspect" && outing && link.learning?.personality !== "reserved"
      && !link.cue && life.lights !== "off" && outing.cue !== motion.lastObservation) {
      motion.lastObservation = outing.cue;
      remark(outing.cue);
    }
    body.current.setNextKinematicTranslation(motion.path);
  });

  useFrame((_, delta) => {
    const { path } = motion;
    // Reverse the wake-up pose while the parked body still blocks the pilot and cables.
    motion.poseTime = online ? motion.time : Math.max(0, Math.min(.82, motion.poseTime) - delta * 1.6);
    const t = motion.poseTime;
    const boot = MathUtils.smoothstep(t, 0, .82);
    const walk = MathUtils.smoothstep(path.speed, .04, 1.9);
    const phase = path.phase;
    const target = online ? motion.brain.target : undefined;
    const direction = target ? Math.atan2(target.x - path.x, target.z - path.z) - path.yaw : 0;
    const turn = Math.atan2(Math.sin(direction), Math.cos(direction));
    motion.turn = MathUtils.damp(motion.turn, turn * .8, 6, delta);
    const yaw = path.yaw + motion.turn;
    root.current!.rotation.y = yaw;
    root.current!.visible = windowShot.mix < .35;
    rig.speech.value = online ? link.level : 0;
    rig.power.value = MathUtils.smoothstep(t, .13, .56);
    rig.blink.value = Math.min(MathUtils.smoothstep(t, .37, .76),
      MathUtils.smoothstep(Math.abs((t + 1.45) % 3.85 - 1.93), .014, .125));
    rig.frame.position.y = .337 + walk * (.016 * Math.abs(Math.cos(phase)) - .007) + boot * Math.sin(t * 2.8) * .003;
    rig.frame.rotation.z = .042 * Math.cos(phase) * walk;
    rig.frame.rotation.x = .115 * walk;
    const gaze = motion.brain.step === "inspect" && target ? target : player;
    const toPilot = Math.atan2(gaze.x - path.x, gaze.z - path.z) - yaw;
    rig.head.rotation.y = boot * MathUtils.clamp(Math.atan2(Math.sin(toPilot), Math.cos(toPilot)), -.8, .8);
    rig.head.rotation.x = .205 * (1 - boot) - boot * (.22 - .065 * walk) - .15 * Math.sin(boot * Math.PI)
      + Math.sin(phase * 2) * walk * .025;
    const alarm = online && useShipLife.getState().alarm;
    const energy = alarm ? 1 : link.learning?.traits.energy ?? 1;
    rig.head.rotation.z = boot * energy * (.04 * Math.sin(t * 1.6) + .09 * Math.exp(-((t - 1.18) ** 2) * 4));
    for (const [i, leg] of rig.legs.entries()) {
      const swing = phase + i * Math.PI;
      leg.hip.rotation.x = walk * (-.48 * Math.sin(swing) - .14);
      leg.knee.rotation.x = walk * (.12 + .72 * Math.max(0, Math.cos(swing)));
      leg.foot.rotation.x = -leg.hip.rotation.x - leg.knee.rotation.x - rig.frame.rotation.x;
      leg.arm.rotation.x = walk * .46 * Math.sin(swing) - .075;
      leg.arm.rotation.z = (i ? -1 : 1) * (.075 + .07 * walk + .035 * energy * Math.sin(t * 3));
    }
    // Alarm: the visor pulses red; at its post PIK points at that side's terminal.
    rig.alert.value = alarm ? .55 + .45 * Math.sin(performance.now() / 1000 * 6.3) : Math.max(0, rig.alert.value - delta * 2);
    const pointing = online && (motion.brain.step === "point" || motion.brain.step === "terminal");
    if (pointing) {
      const [x, z] = consoles[path.x < 0 ? 0 : 1];
      const angle = Math.atan2((target?.x ?? x) - path.x, (target?.z ?? z) - path.z) - yaw;
      motion.angle = Math.atan2(Math.sin(angle), Math.cos(angle));
      if (motion.point < .05) motion.side = Math.sin(angle) > 0 ? 0 : 1;
    }
    motion.point = MathUtils.damp(motion.point, pointing ? 1 : 0, 6, delta);
    if (motion.point > .001) {
      const side = motion.side;
      const arm = rig.legs[side].arm;
      arm.rotation.x += motion.point * (-1.25 - .08 * Math.sin(t * 5));
      arm.rotation.z += motion.point * (side ? -1 : 1) * .35;
      rig.head.rotation.y = MathUtils.lerp(rig.head.rotation.y, MathUtils.clamp(motion.angle, -.8, .8), motion.point * (.5 + .5 * Math.sin(t * 1.3)));
    }
    // A returning pilot gets a brief greeting once PIK wakes up.
    const profile = link.learning;
    if (profile && online && !alarm && !target && t > .85 && t < 2.55 &&
        (profile.talks.creatorTalks + profile.talks.pikTalks + profile.counts.readerSolo + profile.counts.readerHint > 0)) {
      const u = (t - .85) / 1.7;
      const wave = Math.sin(Math.PI * u) ** 2 * (1 - walk);
      rig.head.rotation.x += wave * .14 * Math.sin(u * Math.PI * 4);
      if (profile.personality !== "reserved") {
        rig.legs[0].arm.rotation.x -= wave * 1.8;
        rig.legs[0].arm.rotation.z += wave * (.4 + .18 * energy * Math.sin(u * Math.PI * 6));
      }
    }
    // pik.dance() from the bridge terminal: bounce, sway and wave both arms.
    const party = online && !alarm ? Math.max(0, Math.min(1, shipPulse.danceUntil - performance.now() / 1000, (performance.now() / 1000 - shipPulse.danceUntil + 6) * 3)) : 0;
    if (party > 0) {
      const beat = t * 7.6 * (profile?.rhythm ?? 1);
      rig.frame.position.y += party * .035 * Math.abs(Math.sin(beat));
      rig.frame.rotation.z += party * .16 * Math.sin(beat / 2);
      rig.head.rotation.y += party * .45 * Math.sin(beat / 2);
      rig.head.rotation.z += party * .12 * Math.sin(beat);
      for (const [i, leg] of rig.legs.entries()) {
        leg.arm.rotation.x += party * (-1.5 + .5 * Math.sin(beat + i * Math.PI));
        leg.arm.rotation.z += party * (i ? -1 : 1) * .3;
      }
    }
    // Update after Rapier's interpolation (-.25) and before helmet ropes (0).
    rig.head.updateWorldMatrix(true, false);
    cableWorld.moveChassis(root.current!.matrixWorld);
    cableWorld.moveVisor(rig.head.matrixWorld);
    link.position.setFromMatrixPosition(root.current!.matrixWorld);
    link.head.set(0, .24, .01).applyMatrix4(rig.head.matrixWorld);
    link.motion = online ? path : undefined;
    link.brain = online ? motion.brain : undefined;
    link.neckYaw = rig.head.rotation.y;
    link.neckPitch = rig.head.rotation.x;
  }, -.1);

  return <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[dock.x, 0, dock.z]}>
    <CylinderCollider args={[companionBody.halfHeight, companionBody.radius]}
      position={[0, companionBody.halfHeight, 0]} friction={0} collisionGroups={starterHubCollision.world} />
    <group ref={root} userData={{ camExcludeCollision: true }}>
      <primitive object={rig.model} dispose={null} />
      <mesh position-y={.018} rotation-x={-Math.PI / 2} userData={{ camExcludeCollision: true }}>
        <planeGeometry args={[1.05, .81]} />
        <meshBasicMaterial color="#080908" map={rig.patch} transparent opacity={.79} depthWrite={false} />
      </mesh>
    </group>
  </RigidBody>;
}
