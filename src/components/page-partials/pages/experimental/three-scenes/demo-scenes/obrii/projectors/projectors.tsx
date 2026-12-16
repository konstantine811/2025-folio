import { useFrame } from "@react-three/fiber";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { chapterSkills, chapterTitle } from "../tour/portfolio-route";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  CanvasTexture, Group, InstancedMesh, LinearFilter, MathUtils,
  Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
} from "three";
import { CylinderCollider, RigidBody } from "@react-three/rapier";
import { starterHubCollision } from "../../../games/starter-hub/starter-hub-collision";
import { isSkillStationNearby } from "../../sci-fi/holograms/skill-stations.config";
import { projectionAmount, SYMBOL_HEIGHT, type Journey, type Station } from "../tour/journey";
import { PAD_HEIGHT, PAD_RADIUS, projectorGeometry, projectorMaterial } from "./projector-base";
import { projectionLight } from "./projection-light";
import { skillVolume } from "./skill-volume";

const excluded = { camExcludeCollision: true };
const RING_HEIGHT = .026;
const LABEL_WIDTH = 2.1;
const LABEL_HEIGHT = .94;

function skillLabel({ module }: Station, t: TFunction) {
  const title = chapterTitle(module, t);
  const skills = chapterSkills(module, t);
  const canvas = document.createElement("canvas");
  canvas.width = 528;
  canvas.height = 236;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(canvas.width / 768, canvas.height / 344);
  // Project the lettering itself onto the glass. The centre stays clear
  // around the symbol even where two projectors are visible in free play.
  ctx.textAlign = "center";
  ctx.shadowBlur = 6;
  ctx.shadowColor = "#000";
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = "#f4f4f5";
  ctx.font = "500 74px Oswald, 'Arial Narrow', sans-serif";
  ctx.fillText(module.id + "  /  " + title.toUpperCase(), 384, 80, 718);
  ctx.font = "500 42px 'JetBrains Mono', monospace";
  ctx.fillStyle = "#86efac";
  skills.forEach((skill, i) => ctx.fillText(skill, 384, 157 + i * 66, 718));
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  // Billboard occupies roughly the same screen area along the whole route.
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  return texture;
}

function Projection({ station, index, t, actor, playing, inspecting, trip }: {
  station: Station; index: number; t: TFunction; actor: Vector3; playing: boolean; inspecting: boolean; trip: Journey;
}) {
  const lift = useRef<Group>(null);
  const symbol = useRef<Group>(null);
  const caption = useRef<Mesh<PlaneGeometry, MeshBasicMaterial>>(null);
  const nearby = useRef(false);
  const amount = useRef(0);
  const { x, distance, module: { kind } } = station;
  // Scroll mode has an accessible HTML caption. Allocate texture labels
  // only when the player can walk up to a projector independently.
  const labelMap = useMemo(() => playing ? skillLabel(station, t) : null, [playing, station, t]);
  useEffect(() => () => labelMap?.dispose(), [labelMap]);
  const resources = useMemo(() => {
    const time = { value: 0 }, light = { value: 0 };
    return {
      time, light, centre: skillVolume(kind, time, light, PAD_HEIGHT + RING_HEIGHT),
      rings: projectionLight(time, true, light), rays: projectionLight(time, false, light),
    };
  }, [kind]);

  useEffect(() => () => {
    const { centre, rings, rays } = resources;
    centre.dispose();
    rings.dispose(); rays.dispose();
  }, [resources]);

  useFrame(({ camera, size, gl }, dt) => {
    const dz = actor.z + distance;
    const group = lift.current!;
    if (inspecting) {
      if (group.visible) trip.audio?.project(index, 0, 0, 0);
      group.visible = false;
      return;
    }
    const viewDistance = playing ? Math.hypot(camera.position.x - x, camera.position.z + distance) : 0;
    if (playing) {
      nearby.current = isSkillStationNearby((actor.x - x) ** 2 + dz * dz, nearby.current);
      const target = nearby.current && viewDistance > 2.85;
      amount.current = MathUtils.damp(amount.current, Number(target), target ? 9 : 12, dt);
    } else {
      nearby.current = false;
      amount.current = projectionAmount(station, trip.progress);
    }
    group.visible = amount.current > (playing ? .01 : 0);
    // Start on the same cue as the caption, then finish even if scrolling stops.
    const previous = resources.centre.gather.value;
    const phase = resources.centre.updateGather(group.visible, dt);
    if (trip.audio && phase !== previous) {
      const right = camera.matrixWorld.elements;
      const pan = ((x - actor.x) * right[0] - dz * right[8]) / Math.max(1, Math.hypot(x - actor.x, dz));
      trip.audio.project(index, pan, phase, amount.current);
    }
    if (!group.visible) return;
    resources.light.value = amount.current;
    group.scale.y = playing ? amount.current : 1;
    const label = caption.current;
    if (label) label.visible = amount.current > .55;
    if (label?.visible) {
      const scale = MathUtils.clamp(viewDistance / 8.65, .34, 1);
      label.material.opacity = MathUtils.smoothstep(amount.current, .55, .94);
      label.scale.set(scale, scale / amount.current, 1);
      label.position.y = (1.492 + LABEL_HEIGHT * .5 * scale) / amount.current;
    }
    group.rotation.y = Math.atan2(camera.position.x - x, camera.position.z + distance);
    // Plot widths are in 8 mm units. Scale point sprites with the drawing buffer.
    resources.centre.pixels.value = size.height * gl.getPixelRatio() * .004;
    resources.time.value += Math.min(.08, dt);
    const time = resources.time.value;
    if (kind === "frontend") symbol.current!.rotation.z = -.18 * time;
    else if (kind === "terrain") symbol.current!.rotation.y = -.35 + .27 * Math.sin(time * .32);
    else if (kind === "telemetry" || kind === "gamepad") symbol.current!.rotation.y = .25 * Math.sin(time * .6);
    else if (kind === "dna") symbol.current!.rotation.set(.17, .39 + time * .55, -.42, "ZXY");
    else symbol.current!.rotation.y = .39 + time * .26;
    symbol.current!.position.y = SYMBOL_HEIGHT + Math.sin(time * 1.5) * .023;
  });

  return (
    <group ref={lift} position={[x, PAD_HEIGHT, -distance]} visible={false} userData={excluded}>
      <group ref={symbol} position-y={SYMBOL_HEIGHT}
        rotation-x={kind === "terrain" ? .46 : kind === "telemetry" ? .2 : 0}
        rotation-z={kind === "globe" ? -.29 : 0}>
        <primitive object={resources.centre.group} />
      </group>
      <mesh position-y={RING_HEIGHT} rotation-x={-Math.PI / 2} material={resources.rings} renderOrder={1}>
        <planeGeometry args={[1.04, 1.04]} />
      </mesh>
      <mesh position-y={.78} material={resources.rays} renderOrder={1}>
        <planeGeometry args={[1.71, 1.7]} />
      </mesh>
      {labelMap && (
        <mesh ref={caption} renderOrder={3}>
          <planeGeometry args={[LABEL_WIDTH, LABEL_HEIGHT]} />
          <meshBasicMaterial map={labelMap} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

export function Projectors({ stations, trip, actor, playing, inspecting }: {
  stations: Station[]; trip: Journey; actor: Vector3; playing: boolean; inspecting: boolean;
}) {
  const { t } = useTranslation();
  const geometry = useMemo(projectorGeometry, []);
  const material = useMemo(() => projectorMaterial(actor), [actor]);
  const bases = useRef<InstancedMesh>(null);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);

  useLayoutEffect(() => {
    const matrix = new Matrix4();
    const pads = bases.current!;
    stations.forEach(({ x, distance }, i) => pads.setMatrixAt(i, matrix.makeTranslation(x, 0, -distance)));
    pads.instanceMatrix.needsUpdate = true;
    pads.computeBoundingSphere();
  }, [stations]);

  return (
    <group userData={excluded}>
      <instancedMesh ref={bases} args={[geometry, material, stations.length]} userData={excluded} />
      {stations.map((station, index) => (
        <Projection key={station.module.id} trip={trip} station={station} index={index} t={t}
          actor={actor} playing={playing} inspecting={inspecting} />
      ))}
      {playing && (
        <RigidBody type="fixed" colliders={false} collisionGroups={starterHubCollision.world}>
          {stations.map(({ x, distance, module }) => (
            <CylinderCollider key={module.id} args={[PAD_HEIGHT / 2, PAD_RADIUS]} position={[x, PAD_HEIGHT / 2, -distance]} />
          ))}
        </RigidBody>
      )}
    </group>
  );
}
