import { CuboidCollider, RigidBody, TrimeshCollider } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { Suspense, useMemo, useRef, useState, type ReactNode } from "react";
import { IndustrialFinish } from "./industrial-finish";
import { BatchGeometry } from "./batch-geometry";
import { DoubleSide, FogExp2, type Group } from "three";
import { SCENERY_GROUPS } from "../physics-layers";
import type { LevelObject, Vec3 } from "../level.types";
import { Batch, pond, randomSequence } from "./geometry";
import { banks, elevation, inYard, route, shoulders, VERGE } from "./terrain";
import { GATE_AT } from "./layout";
import { Spruce } from "../landscape/spruce";
import { WallLamp } from "../landscape/wall-lamp";
import { CragMesh } from "../landscape/crag-mesh";
import { TruckModel } from "../vehicle/truck-model";
import { landmarks, roadOffset, DEPTH, DEPTH_LANDMARKS, GROUND, GROVE_LENGTH, SHORE, SHAFT, YARD, type Landmark } from "./landmarks";
import { insideGorge } from "./chasm";
import { Chasm, GorgeFinish } from "./chasm-view";
import { usePlaySession } from "../play-session";
import { strata } from "./depths";
import type { Route } from "./route";
import { underground, type GreenhouseRun } from "./run";

const graphite = "#172d34", jade = "#31585a", pale = "#a1bfa9", copper = "#bf7442";
const tau = Math.PI * 2;
const OPEN = 20.9;
const greens = ["#2f5a43","#3f6e45","#527a3c","#2b4f4a","#6a8f48"];


function line(m: Batch, route: Route, from: number, to: number, deck = false) {
  for (let s = from; s < to; s += 1.25) {
    const length = Math.min(1.25,to-s);
    const { x, z, dx, dz } = route.at(s + length/2), yaw = Math.atan2(-dz, dx);
    m.box("#56473a", x, .017, z, .24, .035, 2.36, yaw);
    for (const side of [-.78,.78]) {
      const [rx, rz] = route.beside(s + length/2, side);
      m.box(graphite, rx, .044, rz, length+.014, .085, .16, yaw);
      m.box("#b5c6bf", rx, .091, rz, length+.014, .025, .119, yaw);
    }
  }
  // Ballast on land, a deck on piles over the water.
  for (let s = from; s < to; s += 5) {
    const length = Math.min(5,to-s), mid = s + length/2;
    const { x, z, dx, dz } = route.at(mid), yaw = Math.atan2(-dz, dx);
    if (deck) {
      m.box("#5f7373", x, -.2, z, length, .4, 4.4, yaw);
      for (const side of [-2.3,2.3]) {
        const [rx, rz] = route.beside(mid, side);
        m.box(copper, rx, .12, rz, length, .12, .12, yaw);
      }
      if (Math.round(s/5) % 3 === 0) for (const side of [-1.6,1.6]) {
        const [px, pz] = route.beside(mid, side);
        m.tube(jade, [px,-3.2,pz], [px,-.4,pz], .32);
      }
    } else {
      const overlap = dz ? .15 : 0;
      m.box("#6d6a5c", x, -.18, z, length+overlap, .36, 4.6, yaw);
      m.box("#59584c", x, GROUND/2 - .2, z, length+overlap, -GROUND - .3, from<GATE_AT ? 5.8 : 6.8, yaw);
    }
  }
}

function tree(m: Batch, x: number, z: number, size: number, random: () => number, ground = GROUND) {
  const lean = (random() - .5) * .9, top = ground + size * (3.6 + random() * 2.6);
  m.tube("#4b3f33", [x, ground - .3, z], [x + lean, top, z + lean * .5], .2 * size + .12, .08 * size + .05);
  const crowns = 2 + Math.floor(random() * 3);
  for (let j = 0; j < crowns; j++) {
    const r = size * (1.5 + random() * 1.5);
    m.oval(greens[Math.floor(random() * greens.length)],
      [x + lean + (random() - .5) * 2 * size, top - j * size * .9 + random(), z + lean * .5 + (random() - .5) * 2 * size],
      [r, r * (.75 + random() * .5), r]);
  }
}

function wreck(index: number) {
  const m = new Batch(), random = randomSequence(9124 + 4099 * index);
  const paint = ["#7c4a34","#6f6a58","#4d6468","#8b7a4a","#5c3f39"][Math.floor(random() * 5)];
  const long = index % 4 === 2, length = long ? 6.2 : 4.3;
  m.box(paint, 0, .75, 0, length, .7, 1.8);
  m.box("#2a3838", long ? .9 : -.2, 1.4, 0, long ? 3.6 : 2.2, long ? 1.2 : .6, 1.7);
  m.box(paint, long ? .9 : -.2, long ? 2.06 : 1.73, 0, long ? 3.8 : 2.35, .13, 1.8);
  if (long) m.box(paint, -.35, 1.4, 0, 1.4, 1.2, 1.74);
  for (const side of [-1,1]) {
    m.box(paint, .08, 1.4, .84*side, .13, .65, .1);
    m.box("#d9bc77", length/2, .85, .63*side, .08, .23, .34);
    m.box(graphite, side*length/2, .49, 0, .16, .18, 1.86);
    for (const a of [-length * .32, length * .32]) {
      m.tube("#1d2224", [a,.36,side*.88], [a,.36,side*1.02], .36);
      m.tube("#787463", [a,.36,side*1.02], [a,.36,side*1.04], .18);
    }
  }
  for (let j = 0; j < 4; j++) {
    m.oval(greens[j], [(random() - .5) * length * .5, long ? 2.1 : 1.8, (random() - .5) * 1.4],
      [.4 + random() * .48, .15 + random() * .32, .37 + random() * .4]);
  }
  return m.build();
}

function forest(index: number) {
  const m = new Batch(), random = randomSequence(2026 + index * 213);
  const from = SHORE + GROVE_LENGTH * index, to = Math.min(from + GROVE_LENGTH, GATE_AT + 204);
  for (let s = from; s < to; s += 3.1) {
    for (const side of [-1,1]) {
      const rows = s > GATE_AT + 58 ? 1 : 4;
      for (let k = 0; k < rows; k++) {
        const off = side * (10 + k * 11 + random() * 9 + (k ? random() * 14 : 0));
        if (s < GATE_AT - YARD - 15 && Math.abs(off - roadOffset(s)) < 4) continue;
        // Leave windows onto the road, and a longer view towards the tower.
        if (!k && (side * roadOffset(s) > 0 || s > GATE_AT - 205)) continue;
        const [x, z] = route.beside(s + random() * 3, off);
        const y = elevation(x,z);
        if (inYard(x,z) || y < GROUND - .45) continue;
        tree(m, x, z, .8 + random() * 1.55, random, y - .3);
      }
      const [x, z] = route.beside(s, side * (VERGE + random() * 1.6));
      if (inYard(x,z) || random() < .43) continue;
      m.oval(greens[Math.floor(random() * 5)], [x, GROUND + .3, z], [.9 + random(), .6 + random() * 1.1, .9 + random()]);
    }
  }
  return m.build();
}

// Masts and roads are aligned to the track. Vehicles and landmarks have their own pivots.
function roadside(m: Batch) {
  const random = randomSequence(283);
  let last: Vec3 | undefined;
  for (let s = SHORE + 20; s < route.length - 120; s += 32) {
    if (s > GATE_AT - YARD - 10 && s < GATE_AT + 12) { last = undefined; continue; }
    const [x, z] = route.beside(s, 4.6), lean = (random() - .5) * .8, top: Vec3 = [x + lean, 7.4, z + lean];
    m.tube(graphite, [x, GROUND, z], top, .16, .09);
    const [ax, az] = route.beside(s, 3.2);
    m.tube(graphite, top, [ax, 7.1, az], .06);
    if (last && random() > .25) {
      const mid: Vec3 = [(last[0] + top[0]) / 2, 5.9, (last[2] + top[2]) / 2];
      m.tube("#1b2325", last, mid, .03);
      m.tube("#1b2325", mid, top, .03);
    }
    last = top;
  }
  // The old road runs south of the line, then crosses it before the bend.
  const road = (s: number) => route.beside(s, roadOffset(s));
  for (let s = SHORE + 6; s < GATE_AT - YARD - 20; s += 6) {
    const [x, z] = road(s), [nx, nz] = road(s + 6);
    if (Math.abs(roadOffset(s)) > 3.5) {
      m.box("#575a55", (x + nx) / 2, GROUND + .03, (z + nz) / 2, Math.hypot(nx - x, nz - z) + .4, .06, 5.4, Math.atan2(-(nz - z), nx - x));
    }
  }
}

function gantry() {
  const m = new Batch();
  const gate = route.at(GATE_AT);
  for (const side of [-5.2,5.2]) {
    m.box(graphite, gate.x, 4.5, gate.z + side, 1.1, 9, 1.1);
    m.box(copper, gate.x, 1, gate.z + side, 1.16, 2, 1.16);
  }
  m.box(graphite, gate.x, 9.3, gate.z, 1.3, 1.4, 12.6);
  for (let i = -2; i <= 2; i++) m.box(i ? pale : "#ff982a", gate.x - .7, 9.3, gate.z + i * 2.2, .1, .7, 1.2);
  return m.build();
}

function tower() {
  const m = new Batch(), gate = route.at(GATE_AT);
  const tx = gate.x + 26, tz = gate.z + 19;
  for (let i = 0; i < 6; i++) {
    const a = tau * i / 6, b = tau * (i + 1) / 6;
    m.tube(jade, [tx + 7 * Math.cos(a), GROUND, tz + 7 * Math.sin(a)], [tx + 4.6 * Math.cos(a), 34, tz + 4.6 * Math.sin(a)], .5, .34);
    for (const y of [9, 20, 31]) {
      const r = 7 - 2.4 * (y - GROUND) / 35;
      m.tube(pale, [tx + r * Math.cos(a), y, tz + r * Math.sin(a)], [tx + r * Math.cos(b), y, tz + r * Math.sin(b)], .16);
    }
  }
  m.tube("#3c666a", [tx, 34, tz], [tx, 45, tz], 9, 9);
  m.tube(copper, [tx, 44.6, tz], [tx, 46, tz], 9.4, 7);
  m.tube(copper, [tx, 33.4, tz], [tx, 34.4, tz], 9.3);
  m.tube(graphite, [tx, 46, tz], [tx, 56, tz], .22, .08);
  m.oval("#ffb347", [tx, 56.4, tz], [.9, .9, .9]);
  for (let j = 0; j < 9; j++) {
    const a = j * 2.4;
    m.oval(greens[j % 5], [tx + 8.4 * Math.cos(a), 30 + (j % 4) * 3.4, tz + 8.4 * Math.sin(a)], [2.6, 3.4 + j % 3, 2.6]);
  }
  return m.build();
}

function portal() {
  const m = new Batch();
  // Beyond the bars: the line, a lit portal and the cutting it enters.
  const portal = route.at(GATE_AT + 52), yaw = Math.atan2(-portal.dz, portal.dx);
  for (const side of [-4.4,4.4]) {
    const [px, pz] = route.beside(GATE_AT + 52, side);
    m.box(graphite, px, 3.4, pz, 1, 9, 1, yaw);
  }
  m.box(graphite, portal.x, 7.5, portal.z, 1.1, 1.3, 9.8, yaw);
  m.box("#ffd98a", portal.x - .6, 7.5, portal.z, .08, .7, 6.4, yaw);
  return m.build();
}

// Rock walls hide Greenhouse 10 until the car leaves the bend.
function cutting() {
  const m = new Batch(), random = randomSequence(902);
  for (let s = GATE_AT + 58; s < GATE_AT + 205; s += 5.5) {
    for (const side of [-1,1]) for (let k = 0; k < 2; k++) {
      const h = (side > 0 ? 15 : 10) + random() * 9 - k * 3;
      const [x, z] = route.beside(s + random() * 4, side * (12.5 + k * 9 + random() * 4));
      m.oval(k ? "#4d5c57" : (random() > .5 ? "#5d6a62" : "#66705f"), [x, GROUND + h * .32, z], [6.5 + random() * 3, h, 6.5 + random() * 3]);
      if (random() > .45) m.oval(greens[Math.floor(random() * 5)], [x + random() * 3, GROUND + h * 1.2, z + random() * 3], [3 + random() * 2, 1.6, 3 + random() * 2]);
    }
  }
  return m.build();
}

// The overgrown arch at the exit and the embankment across the lagoon.
function arch() {
  const m = new Batch(), random = randomSequence(311);
  const s = 44, { x, z } = route.at(s), span = 15, rise = 27;
  let before: Vec3 | undefined, inner: Vec3 | undefined;
  for (let i = 0; i <= 18; i++) {
    const a = Math.PI * i / 18;
    const outer: Vec3 = [x, -3 + rise * Math.sin(a) + 3, z + span * Math.cos(a)];
    const lower: Vec3 = [x, -3 + (rise - 4) * Math.sin(a) + 3, z + (span - 3) * Math.cos(a)];
    if (before && inner) {
      for (const dx of [-2.2,2.2]) {
        m.tube(jade, [before[0] + dx, before[1], before[2]], [outer[0] + dx, outer[1], outer[2]], 1.05);
        m.tube(pale, [inner[0] + dx, inner[1], inner[2]], [lower[0] + dx, lower[1], lower[2]], .5);
      }
      m.tube(copper, before, outer, .6);
    }
    for (const dx of [-2.2,2.2]) m.tube(i % 2 ? pale : jade, [outer[0] + dx, outer[1], outer[2]], [lower[0] - dx, lower[1], lower[2]], .22);
    // Growth on the crown and vines hanging into the opening.
    if (i > 1 && i < 17) {
      for (let j = 0; j < 3; j++) {
        m.oval(greens[(i + j) % 5], [x + (random() - .5) * 7, outer[1] + .6 + random() * 1.6, outer[2] + (random() - .5) * 3],
          [2.2 + random() * 2.4, 1.2 + random() * 1.4, 2.2 + random() * 2]);
      }
      const drop = 3 + random() * (i > 5 && i < 13 ? 11 : 6);
      const vx = x + (random() - .5) * 4.4;
      m.tube(i % 2 ? "#3f6e45" : "#5c7d3a", [vx, lower[1], lower[2]], [vx + (random() - .5), lower[1] - drop, lower[2] + (random() - .5)], .09, .03);
      if (i % 2) m.oval("#6a8f48", [vx, lower[1] - drop, lower[2]], [.5, .9, .5]);
    }
    before = outer;
    inner = lower;
  }
  for (const side of [-1,1]) {
    m.tube(jade, [x, -3, z + side * span], [x, 3, z + side * span], 3.4, 2.6);
    m.tube(copper, [x, 2.4, z + side * span], [x, 3.4, z + side * span], 3.1);
  }
  return m.build();
}

// Greenhouse 10 across the basin: a broken dome with a tree grown through it.
function dome() {
  const m = new Batch(), random = randomSequence(1009);
  const end = route.at(route.length);
  const cx = end.x + end.dx * 235, cz = end.z + end.dz * 235, R = 86, H = 74;
  const rib = (a: number, b: number): Vec3 => [cx + R * Math.cos(a) * Math.cos(b), -2 + H * Math.sin(b), cz + R * Math.sin(a) * Math.cos(b)];
  for (let i = 0; i < 26; i++) {
    const a = tau * i / 26, next = tau * (i + 1) / 26;
    // A third of the shell has fallen in. The rest stops at different heights.
    const broken = i > 5 && i < 12, reach = broken ? 1 + (i * 7) % 3 : 7;
    for (let k = 0; k < reach; k++) {
      const b = k * .2;
      m.tube(i % 2 ? pale : jade, rib(a, b), rib(a, b + .2), i % 2 ? .7 : 1.3);
      if (!broken || k < reach - 1) m.tube(k ? pale : jade, rib(a, b), rib(next, b), k ? .45 : 1.6);
    }
    m.tube(jade, [rib(a, 0)[0], -6, rib(a, 0)[2]], rib(a, 0), 2.2);
  }
  for (let i = 0; i < 26; i++) if (!(i > 5 && i < 12)) m.tube(copper, rib(tau * i / 26, 1.4), rib(tau * (i + 1) / 26, 1.4), 1.6);
  // The tree: a braided trunk, boughs through the gap and a crown above the oculus.
  for (let j = 0; j < 5; j++) {
    const a = j * 1.26;
    m.tube("#4a3d31", [cx + 9 * Math.cos(a), -4, cz + 9 * Math.sin(a)], [cx + 3 * Math.cos(a + 2), 62, cz + 3 * Math.sin(a + 2)], 6.5, 3.4);
  }
  m.tube("#4a3d31", [cx, 55, cz], [cx + 6, 104, cz - 4], 6.4, 2.6);
  for (let j = 0; j < 9; j++) {
    const a = j * 2.4 + .4, r = 26 + random() * 30, y = 62 + random() * 34;
    const tip: Vec3 = [cx + r * Math.cos(a), y, cz + r * Math.sin(a)];
    m.tube("#54463a", [cx + 2 * Math.cos(a), 50 + j * 4.5, cz + 2 * Math.sin(a)], tip, 2.2, .8);
    for (let k = 0; k < 3; k++) {
      m.oval(greens[(j + k) % 5], [tip[0] + (random() - .5) * 18, tip[1] + 4 + random() * 10, tip[2] + (random() - .5) * 18],
        [15 + random() * 12, 9 + random() * 7, 15 + random() * 12]);
    }
  }
  m.oval("#3f6e45", [cx + 5, 112, cz - 3], [34, 17, 34]);
  m.oval("#527a3c", [cx - 12, 101, cz + 10], [26, 13, 24]);
  return m.build();
}

function basin(m: Batch) {
  const random = randomSequence(274);
  const [cx, cz] = route.beside(route.length + 235, 0);
  // Islands and reeds frame the viaduct.
  for (let i = 0; i < 26; i++) {
    const s = route.length - 60 + random() * 330, side = (random() > .5 ? 1 : -1) * (26 + random() * 120);
    const [x, z] = route.beside(s, side);
    if (Math.hypot(x - cx, z - cz) < 98) continue;
    const h = 3 + random() * 9;
    m.oval(i % 2 ? "#456362" : "#4d6a58", [x, -2.3, z], [9 + random() * 14, h, 9 + random() * 12]);
    for (let j = 0; j < 4; j++) tree(m, x + (random() - .5) * 12, z + (random() - .5) * 12, 1 + random() * 1.6, random, -2.3 + h * .8);
  }
}

const anchors = new Map(landmarks(route, GATE_AT).map(item => [item.landmark, item.position]));

function buildLandmark(kind?: Landmark, glow = false) {
  const anchor = anchors.get(kind);
  if (!kind || !anchor) return null;
  if (kind.startsWith("wreck-")) return wreck(Number(kind.slice(6)));
  if (DEPTH_LANDMARKS.includes(kind)) return strata(kind)[glow ? "glow" : "solid"]?.translate(-anchor[0], -anchor[1], -anchor[2]) ?? null;
  if (glow) return null;
  const geometry = kind === "arch" ? arch() : kind === "gantry" ? gantry() : kind === "tower" ? tower() :
    kind === "portal" ? portal() : kind === "cutting" ? cutting() : kind === "dome" ? dome() :
    forest(Number(kind.slice(6)));
  return geometry?.translate(-anchor[0], -anchor[1], -anchor[2]);
}

const ignore = () => {};

/** The world above ground. From inside the gorge only the roots of its hills
 * would show, so it rests between the first metres of the climb and the last. */
export function SurfaceWorld({ run, blackout, children }: { run?: GreenhouseRun; blackout: boolean; children: ReactNode }) {
  const group = useRef<Group>(null);
  useFrame(() => {
    if (group.current) group.current.visible = !blackout && !(run?.stage === "ascent" && run.lift > 1.5 && run.lift < 60);
  });
  return <group ref={group} visible={!blackout}>{children}</group>;
}

// This scenery is well above the closed bunker. Let the player start
// before requesting the relief map or building the walls and spray.
function ShaftVista() {
  const ready=usePlaySession(s=>s.playStatus==="ready");
  return ready ? <Suspense fallback={null}><Chasm /></Suspense> : null;
}

/** From above the editor shows the plan of the level. Once its camera is in the
 * bunker or in the gorge, everything there looks as in Play, and the hills
 * above, whose roots reach down here, go. */
export function useDepthsView(enabled: boolean, objects: LevelObject[]) {
  const [inside,setInside] = useState(false);
  const floors = useMemo(() => objects.filter(o => o.greenhouse==="cell" || o.greenhouse==="vault"), [objects]);
  useFrame(({ camera: { position: p } }) => setInside(enabled && (insideGorge(p.x-SHAFT[0], p.y+DEPTH, p.z-SHAFT[1])
    || floors.some(({ position: [x,y,z], scale: [w,,d] }) => Math.abs(p.x-x)<w/2+1.2 && Math.abs(p.z-z)<d/2+1.2 && p.y>y-.5 && p.y<y+8.8))));
  return inside;
}

/** `selected` is given by the editor only, `gorge` when its camera is down there. */
export function LandmarkMesh({ variant, color, ...props }: { landmark?: Landmark; variant?: number; color?: string; selected?: boolean; gorge?: boolean }) {
  if (props.landmark === "cliff") return <CragMesh selected={props.selected} variant={variant} />;
  if (props.landmark === "lamp") return <WallLamp selected={props.selected} variant={variant} color={color} />;
  if (props.landmark === "truck") return <TruckModel selected={props.selected} />;
  return props.landmark === "spruce" ? <Spruce selected={props.selected} variant={variant} /> : <TrackLandmark {...props} />;
}

function TrackLandmark({ landmark, selected, gorge=selected===undefined }: { landmark?: Landmark; selected?: boolean; gorge?: boolean }) {
  const geometry = useMemo(() => buildLandmark(landmark), [landmark]);
  // Fungus, portholes and crystals light themselves in the dark of the shaft.
  const lights = useMemo(() => buildLandmark(landmark, true), [landmark]);
  if (!geometry) return null;
  const buried = landmark && DEPTH_LANDMARKS.includes(landmark);
  return <>
    {landmark==="shaft" && gorge && (selected===undefined ? <ShaftVista /> : <Suspense fallback={null}><Chasm roam /></Suspense>)}
    {lights && <mesh raycast={ignore}>
      <BatchGeometry source={lights} />
      <meshBasicMaterial vertexColors toneMapped={false} />
    </mesh>}
    <mesh receiveShadow castShadow={!landmark?.startsWith("grove-")} {...(selected === undefined && { raycast: ignore })}>
      {landmark==="shaft" && selected===undefined ? <IndustrialFinish source={geometry} station /> : <>
        <BatchGeometry source={geometry} />
        {buried && gorge && !selected ? <GorgeFinish /> : <meshStandardMaterial vertexColors roughness={.86} metalness={.06}
          emissive={selected ? "#9c581a" : "#000000"} side={landmark === "arch" ? DoubleSide : undefined} />}
      </>}
    </mesh>
  </>;
}

// Keep the fixed track in short sections for frustum culling.
function buildLine() {
  const coast = new Batch();
  pond(coast, "#386d70", 550, -2.6, -300, 2140, .35, 1960, SHAFT);
  basin(coast);
  roadside(coast);
  const chunks = [banks(), coast.build()];
  for (const [start,end,deck] of [[OPEN,SHORE,true], [SHORE,GATE_AT-YARD,false],
    [GATE_AT,GATE_AT+210,false], [GATE_AT+210,route.length+140,true]] as const) {
    for (let s = start; s < end; s += 100) {
      const m = new Batch();
      line(m, route, s, Math.min(s+100,end), deck);
      chunks.push(m.build());
    }
  }
  return chunks;
}

export function GreenhouseOutland({ run, fog }: { run?: GreenhouseRun; fog?: number }) {
  const chunks = useMemo(buildLine, []);
  const slope = useMemo(shoulders, []);
  const triangles = useMemo(() => new Uint32Array(slope.index!.array), [slope]);
  useFrame(({ scene }, dt) => {
    // Below ground the bunker owns the haze.
    if (!run || !fog || !(scene.fog instanceof FogExp2) || underground(run.stage)) return;
    const open = !run.laden ? 1 : run.distance > GATE_AT + 165 ? .38 : .52;
    scene.fog.density += (fog * open - scene.fog.density) * Math.min(1, dt * .5);
  });
  const beds = useMemo(() => {
    const list: { position: Vec3; rotation: Vec3; args: Vec3 }[] = [];
    for (let s = OPEN; s < route.length; s += 10) {
      const { x, z, dx, dz } = route.at(s + 5);
      list.push({ position: [x, -.25, z], rotation: [0, Math.atan2(-dz, dx), 0], args: [5.2, .25, 2.3] });
    }
    return list;
  }, []);
  return <group userData={{ camExcludeCollision: true }}>
    <mesh raycast={ignore} receiveShadow>
      <BatchGeometry source={slope} />
      <meshStandardMaterial vertexColors roughness={.98} />
    </mesh>
    {chunks.map((geometry, i) => geometry && <mesh key={i} raycast={ignore} receiveShadow>
      <BatchGeometry source={geometry} />
      <meshStandardMaterial vertexColors roughness={.82} metalness={.08} />
    </mesh>)}
    {run && <RigidBody type="fixed" colliders={false}>
      <TrimeshCollider args={[slope.attributes.position.array as Float32Array, triangles]} collisionGroups={SCENERY_GROUPS} />
      {beds.map((bed, i) => <CuboidCollider key={i} {...bed} collisionGroups={SCENERY_GROUPS} />)}
    </RigidBody>}
  </group>;
}
