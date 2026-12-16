import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { CylinderCollider, RigidBody, useBeforePhysicsStep, type RapierRigidBody } from "@react-three/rapier";
import { useEffect, useMemo, useRef } from "react";
import { MathUtils, type Group, type MeshStandardMaterial, type SkinnedMesh, type Vector3 } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { starterHubCollision } from "../../games/starter-hub/starter-hub-collision";
import { playerIntent, usePlayerPositionStore } from "../../character-controller/physics-world/usePlayerPositionStore";
import type { DeckCableWorld } from "./cable-colliders";
import type { PikLink } from "./pik-dialogue";
import { shipPulse, useShipLife } from "./ship-life";
import { windowShot } from "./ship-view";
import { contactMap } from "./contact-map";
import { breakerPost, CompanionTrail, companionBody, dock } from "./expedition";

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
    shader.fragmentShader = "uniform float power, blink, speech, alert;\n" + shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `if (vMapUv.y < .375 && vMapUv.x > .5) {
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

export function Companion({ player, cableWorld, online, link, hatchClosed }: {
  player: Vector3; cableWorld: DeckCableWorld; online: boolean; link: PikLink; hatchClosed: boolean;
}) {
  const source = useGLTF("/3d-models/obrii/pik.glb");
  const rig = useMemo(() => prepare(source.scene), [source]);
  const root = useRef<Group>(null);
  const body = useRef<RapierRigidBody>(null);
  const motion = useMemo(() => ({ path: new CompanionTrail(), time: 0, poseTime: 0, point: 0 }), []);
  useEffect(() => () => {
    rig.material.dispose();
    rig.patch.dispose();
    rig.body.skeleton.dispose();
  }, [rig]);

  // Drive each fixed step, including when a slow frame contains several steps.
  useBeforePhysicsStep(world => {
    if (!body.current) return;
    if (!online) {
      if (motion.time > 0) {
        motion.path.park();
        body.current.setNextKinematicTranslation(motion.path);
        motion.time = 0;
      }
      return;
    }
    const pilot = usePlayerPositionStore.getState().position ?? player;
    motion.time += world.timestep;
    // An alarm switches PIK from following to leading the pilot to the breaker.
    motion.path.goal = useShipLife.getState().alarm ? breakerPost : undefined;
    motion.path.follow(pilot.x, pilot.z, world.timestep, motion.time, hatchClosed, playerIntent.x, playerIntent.z);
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
    root.current!.rotation.y = path.yaw;
    root.current!.visible = windowShot.mix < .35;
    rig.speech.value = online ? link.level : 0;
    rig.power.value = MathUtils.smoothstep(t, .13, .56);
    rig.blink.value = Math.min(MathUtils.smoothstep(t, .37, .76),
      MathUtils.smoothstep(Math.abs((t + 1.45) % 3.85 - 1.93), .014, .125));
    rig.frame.position.y = .337 + walk * (.016 * Math.abs(Math.cos(phase)) - .007) + boot * Math.sin(t * 2.8) * .003;
    rig.frame.rotation.z = .042 * Math.cos(phase) * walk;
    rig.frame.rotation.x = .115 * walk;
    const toPilot = Math.atan2(player.x - path.x, player.z - path.z) - path.yaw;
    rig.head.rotation.y = boot * MathUtils.clamp(Math.atan2(Math.sin(toPilot), Math.cos(toPilot)), -.8, .8);
    rig.head.rotation.x = .205 * (1 - boot) - boot * (.22 - .065 * walk) - .15 * Math.sin(boot * Math.PI)
      + Math.sin(phase * 2) * walk * .025;
    rig.head.rotation.z = boot * (.04 * Math.sin(t * 1.6) + .09 * Math.exp(-((t - 1.18) ** 2) * 4));
    for (const [i, leg] of rig.legs.entries()) {
      const swing = phase + i * Math.PI;
      leg.hip.rotation.x = walk * (-.48 * Math.sin(swing) - .14);
      leg.knee.rotation.x = walk * (.12 + .72 * Math.max(0, Math.cos(swing)));
      leg.foot.rotation.x = -leg.hip.rotation.x - leg.knee.rotation.x - rig.frame.rotation.x;
      leg.arm.rotation.x = walk * .46 * Math.sin(swing) - .075;
      leg.arm.rotation.z = (i ? -1 : 1) * (.075 + .07 * walk + .035 * Math.sin(t * 3));
    }
    // Alarm: the visor pulses red; at the breaker PIK points at the panel.
    const alarm = online && useShipLife.getState().alarm;
    rig.alert.value = alarm ? .55 + .45 * Math.sin(performance.now() / 1000 * 6.3) : Math.max(0, rig.alert.value - delta * 2);
    motion.point += ((alarm && path.arrived ? 1 : 0) - motion.point) * (1 - Math.exp(-6 * delta));
    if (motion.point > .001 && shipPulse.breaker) {
      // The arm on the panel's side lifts towards it; the visor glances over.
      const toPanel = Math.atan2(shipPulse.breaker.x - path.x, shipPulse.breaker.z - path.z) - path.yaw;
      const side = Math.sin(toPanel) > 0 ? 0 : 1;
      const arm = rig.legs[side].arm;
      arm.rotation.x += motion.point * (-1.25 - .08 * Math.sin(t * 5));
      arm.rotation.z += motion.point * (side ? -1 : 1) * .35;
      rig.head.rotation.y = MathUtils.lerp(rig.head.rotation.y, MathUtils.clamp(Math.atan2(Math.sin(toPanel), Math.cos(toPanel)), -.8, .8), motion.point * (.5 + .5 * Math.sin(t * 1.3)));
    }
    // pik.dance() from the bridge terminal: bounce, sway and wave both arms.
    const party = online ? Math.max(0, Math.min(1, shipPulse.danceUntil - performance.now() / 1000, (performance.now() / 1000 - shipPulse.danceUntil + 6) * 3)) : 0;
    if (party > 0) {
      const beat = t * 7.6;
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
