import { updateCableTube } from "./update-cable-tube";
import { EXIT_LENGTH, pinCableSocket, SOCKET_PINS, solveCableExit, swayCableExit } from "./cable-socket";
import { SciFiShipSpace } from "../../sci-fi-ship-space";
import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { useControls } from "leva";
import { RefObject, useContext, useEffect, useMemo, useRef } from "react";
import { CableRopeStateContext, type RopePoint, type RopeState } from "./cable-rope-state";
import type { CableWorld } from "./cable-world";
import {
  CatmullRomCurve3,
  type BufferGeometry,
  Color,
  Euler,
  type Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from "three";
import {
  cableNeonOrbDefaults,
  cableNeonOrbInstanceCount,
  cableNeonOrbMaxPerCable,
  getCableNeonOrbSizeFactor,
} from "./cable-neon-orbs.config";
import {
  pushPointOutOfBoxWithMotion,
  pushPointOutOfCapsule,
  pushSegmentOutOfBoxes,
  resolveCableProxyBoxes,
  resolveCableProxyCapsules,
  ResolvedCableProxyBox,
  ResolvedCableProxyCapsule,
} from "../sci-fi-cable-proxy-limbs";
import { appendSciFiVerletPropBoxes } from "../../sci-fi-verlet-prop-boxes";

type HelmetCableRopesProps = {
  head: Object3D;
  skeletonRoot?: Object3D;
  bodyProxyCollisionsEnabled?: boolean;
  helmetPosition: [number, number, number];
  helmetRotation: [number, number, number];
  helmetScale: number;
  /** Eight sockets in helmet coordinates when the asset includes its own mounts. */
  sockets?: readonly Vector3[];
  /** Optional light sample for adapting the running lights in unpowered rooms. */
  ambient?: Color;
  visible?: boolean;
  frozen?: boolean;
  cablesRef?: RefObject<Group | null>;
  radius?: number;
  /** Deck height under an individual rope particle, in world coordinates. */
  floorAt?: (z: number, x: number) => number;
  /** Static obstacles local to this scene, also active while Rapier is paused. */
  world?: CableWorld;
  /** Route the loose ends over a low seat back when the simulation starts. */
  backClearance?: number;
  /** A scene can hold the second end, then hand the same particles back to Verlet. */
  tether?: (index: number, points: RopePoint[], reset: boolean, dt: number, length: number) =>
    { locked: boolean; catchUp: number; length: number; recoil: number } | undefined;
  /** Optional plug model. The mating face is at the origin, pointed along +Y. */
  plug?: BufferGeometry;
  segments?: number;
};

type FloorScatterConfig = {
  sideSlope: number;
  backSlope: number;
  waveAmplitude: number;
  waveFrequency: number;
  wavePhase: number;
};

const defaultCableRadius = 0.015;
// The eight authored sockets are ~16 mm apart. Fan the bundle out before
// the jacket reaches full thickness, keeping the narrow ferrules seated.
const socketRadius = .0069;
const cableExitTilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.36);
const floorY = 0.057;
const gravity = new Vector3(0, -9.8, 0);
const flatFloor = () => floorY;
const segmentLength = 0.13;
const constraintIterations = 8;
const boxCollisionPasses = 3;
const damping = 0.91;
/** per-frame velocity kept by a released dock lead still in the air */
const releasedAirDrag = 0.985;
const floorFriction = 0.98;
// Heavy jacketed cable on the deck: it slides a little so a bend can open out,
// instead of the deck pinning every kink where it lands.
const releasedFloorFriction = 0.8;
// Released leads resist bending over several scales: [links apart, minimum
// chord as a share of their length along the cable, stiffness]. The longer
// spans stop the slack piling into tight curls; it lies in broad bends.
const releasedBends = [[2, .985, 1], [4, .95, .85], [8, .88, .65], [16, .76, .5], [28, .62, .35]] as const;
// Long-span stiffness only acts on links resting on the deck, and only in
// the deck plane: in the air it would prop the hanging drop up off the floor.
const releasedDeckSpan = 8;
const floorContactEpsilon = 0.03;
const pinnedArcPhysicsPointCount = 10;
const pinnedArcRenderPointCount = 30;
const pinnedArcStartOffset: [number, number, number] = [0, 0, 0];
const pinnedArcBackDistance = -0.112;
const pinnedArcLift = 0.015;
const pinnedArcEndDrop = 0.05;
const pinnedArcRoundness = 1.2;
const helmetColliderRadius = 0.16;
const helmetCollisionPlaneRadius = 0.12;
const initialFloorBackSlope = 0.18;
const initialFloorDirection = 1;
const helmetCenteredOrigin: [number, number, number] = [0, -2.067, -6.745];
const helmetCollisionPlanePosition: [number, number, number] = [
  -0.019, 1.58, 6.563,
];
const helmetCollisionPlaneRotation: [number, number, number] = [
  1.575, -0.025, -3.124,
];

const connectorLocalPositions: [number, number, number][] = [
  [-0.107, 2.159, 6.636],
  [-0.101, 2.145, 6.595],
  [-0.055, 2.163, 6.587],
  [-0.001, 2.165, 6.582],
  [0.059, 2.164, 6.589],
  [0.09, 2.169, 6.605],
  [0.107, 2.163, 6.684],
  [-0.116, 2.138, 6.712],
];

const floorScatterConfigs: FloorScatterConfig[] = [
  {
    sideSlope: -0.52,
    backSlope: 0.72,
    waveAmplitude: 0.18,
    waveFrequency: 1.4,
    wavePhase: 0.2,
  },
  {
    sideSlope: -0.34,
    backSlope: 0.94,
    waveAmplitude: 0.22,
    waveFrequency: 1.8,
    wavePhase: 1.1,
  },
  {
    sideSlope: -0.16,
    backSlope: 0.58,
    waveAmplitude: 0.14,
    waveFrequency: 2.2,
    wavePhase: 2.4,
  },
  {
    sideSlope: 0.06,
    backSlope: 1.08,
    waveAmplitude: 0.2,
    waveFrequency: 1.6,
    wavePhase: 3.2,
  },
  {
    sideSlope: 0.22,
    backSlope: 0.66,
    waveAmplitude: 0.16,
    waveFrequency: 2,
    wavePhase: 4.1,
  },
  {
    sideSlope: 0.42,
    backSlope: 0.9,
    waveAmplitude: 0.24,
    waveFrequency: 1.5,
    wavePhase: 5,
  },
  {
    sideSlope: 0.58,
    backSlope: 0.5,
    waveAmplitude: 0.2,
    waveFrequency: 1.9,
    wavePhase: 5.8,
  },
  {
    sideSlope: -0.7,
    backSlope: 0.44,
    waveAmplitude: 0.26,
    waveFrequency: 1.7,
    wavePhase: 2.9,
  },
];

const tmpHeadCenter = new Vector3();
const tmpAnchor = new Vector3();
const tmpAnchorDelta = new Vector3();
const tmpFollowDelta = new Vector3();
const tmpDelta = new Vector3();
const tmpDirection = new Vector3();
const tmpPlanePoint = new Vector3();
const tmpPlaneNormal = new Vector3();
const tmpArcPoint = new Vector3();
const tmpQuat = new Quaternion();
const tmpPlaneQuat = new Quaternion();
const tmpScale = new Vector3();
const tmpOrbPosition = new Vector3();
const tmpOrbMatrix = new Matrix4();
const tmpOrbQuaternion = new Quaternion();
const plugAxis = new Vector3(0, 1, 0);

const smoothStep = (value: number) => value * value * (3 - 2 * value);

const getOrbVisibility = (
  curveT: number,
  spawnFade: number,
  absorbFade: number,
) => {
  const spawn = smoothStep(Math.min((1 - curveT) / spawnFade, 1));
  const absorb = smoothStep(Math.min(curveT / absorbFade, 1));
  return spawn * absorb;
};

const getFloorScatterOffset = (ropeIndex: number, floorDistance: number) => {
  const config = floorScatterConfigs[ropeIndex % floorScatterConfigs.length];
  const wave =
    Math.sin(floorDistance * config.waveFrequency + config.wavePhase) *
    config.waveAmplitude;

  return {
    x: floorDistance * config.sideSlope + wave,
    z: floorDistance * config.backSlope,
  };
};

const getPinnedArcLocalPoint = (t: number, ropeIndex: number) => {
  const lane = ropeIndex - (connectorLocalPositions.length - 1) / 2;
  const ropeSpread = lane * 0.012;
  const easedT = smoothStep(t);
  const roundT = Math.sin(t * Math.PI) * pinnedArcRoundness;

  return tmpArcPoint.set(
    pinnedArcStartOffset[0] + ropeSpread * roundT,
    pinnedArcStartOffset[1] +
      roundT * pinnedArcLift -
      easedT * pinnedArcEndDrop,
    pinnedArcStartOffset[2] + easedT * pinnedArcBackDistance,
  );
};

const pinArcPoints = (
  points: RopePoint[],
  anchorWorldMatrix: Matrix4,
  ropeIndex: number,
  world?: CableWorld,
) => {
  for (let index = 0; index < pinnedArcPhysicsPointCount; index += 1) {
    const t = index / (pinnedArcPhysicsPointCount - 1);
    const point = points[index];
    const arcPoint = getPinnedArcLocalPoint(t, ropeIndex).applyMatrix4(
      anchorWorldMatrix,
    );

    point.current.copy(arcPoint);
    if (world && index > 0) world.constrain(points[index - 1].current, point.current);
    point.previous.copy(point.current);
  }
};

const resetDynamicTail = (
  points: RopePoint[], start: number, ropeIndex: number, floorY: number, backClearance: number, cableRadius: number,
  world?: CableWorld,
) => {
  const tailAnchor = points[start - 1].current;
  const spread = (ropeIndex - (connectorLocalPositions.length - 1) / 2) * 0.035;
  const floorPointY = floorY + cableRadius;
  const dropDistance = Math.max(tailAnchor.y - floorPointY, 0);

  for (let index = start; index < points.length; index++) {
    const distanceAlongCable = segmentLength * (index - start + 1);
    const isOnFloor = distanceAlongCable > dropDistance;
    const floorDistance = Math.max(distanceAlongCable - dropDistance, 0);
    const floorScatter = getFloorScatterOffset(ropeIndex, floorDistance);
    const drop = Math.min(distanceAlongCable, dropDistance);
    // Spread the loose ends on the deck without kinking the first hanging link.
    const offset = world
      ? spread * Math.min(1, drop / .8) + floorScatter.x * Math.min(1, floorDistance / .45)
      : spread + floorScatter.x;
    const point = tmpDirection.set(
      tailAnchor.x + offset,
      isOnFloor ? floorPointY : tailAnchor.y - distanceAlongCable,
      tailAnchor.z +
        (initialFloorBackSlope * drop + Math.min(drop * 1.35, backClearance)) *
          initialFloorDirection +
        floorScatter.z,
    );

    if (world) {
      // After a reset a ledge can stop the drop early. Lay out one link at
      // a time so the floor scatter cannot pull the next point past a wall.
      const leader = points[index - 1].current;
      point.sub(leader).clampLength(0, segmentLength).add(leader);
      world.constrain(leader, point);
    }
    points[index].current.copy(point);
    points[index].previous.copy(point);
  }
};

// Reuse the spline and read the tail directly from the simulation.
function syncCurve(
  curve: CatmullRomCurve3, anchorWorldMatrix: Matrix4, ropeIndex: number, points: RopePoint[],
  world?: CableWorld,
) {
  if (curve.points.length === points.length) {
    for (let i = 0; i < points.length; i++) curve.points[i] = points[i].current;
    curve.updateArcLengths();
    return;
  }
  for (let i = 0; i < pinnedArcRenderPointCount; i++) {
    const t = i / (pinnedArcRenderPointCount - 1);
    if (world) {
      // The first socket stays fixed. Follow the deflected exit near a wall.
      const u = t * (pinnedArcPhysicsPointCount - 1);
      const j = Math.min(Math.floor(u), pinnedArcPhysicsPointCount - 2);
      curve.points[i].lerpVectors(points[j].current, points[j + 1].current, u - j);
    } else {
      curve.points[i].copy(getPinnedArcLocalPoint(t, ropeIndex)).applyMatrix4(anchorWorldMatrix);
    }
  }
  for (let i = pinnedArcPhysicsPointCount; i < points.length; i++) {
    curve.points[pinnedArcRenderPointCount + i - pinnedArcPhysicsPointCount] = points[i].current;
  }
  curve.updateArcLengths();
}

type HelmetTransform = {
  position: Vector3;
  quaternion: Quaternion;
  scale: number;
  centeredOrigin: Vector3;
  connectorLocals: readonly Vector3[];
  exitTilt?: Quaternion;
  collisionPlaneLocal: Vector3;
  collisionPlaneRotation: Euler;
};

const syncConnectorTransform = (
  head: Object3D,
  connectorLocal: Vector3,
  helmet: HelmetTransform,
  outPosition: Vector3,
  outMatrix: Matrix4,
) => {
  head.updateWorldMatrix(true, false);

  outPosition
    .copy(helmet.centeredOrigin)
    .add(connectorLocal)
    .multiplyScalar(helmet.scale)
    .applyQuaternion(helmet.quaternion)
    .add(helmet.position);
  head.localToWorld(outPosition);

  head.getWorldQuaternion(tmpQuat);
  tmpQuat.multiply(helmet.quaternion);
  if (helmet.exitTilt) tmpQuat.multiply(helmet.exitTilt);
  outMatrix.compose(outPosition, tmpQuat, tmpScale.set(1, 1, 1));
};

const syncCollisionPlane = (
  head: Object3D,
  helmet: HelmetTransform,
  outPoint: Vector3,
  outNormal: Vector3,
) => {
  head.updateWorldMatrix(true, false);

  outPoint
    .copy(helmet.centeredOrigin)
    .add(helmet.collisionPlaneLocal)
    .multiplyScalar(helmet.scale)
    .applyQuaternion(helmet.quaternion)
    .add(helmet.position);
  head.localToWorld(outPoint);

  head.getWorldQuaternion(tmpQuat);
  tmpQuat.multiply(helmet.quaternion);
  tmpPlaneQuat.setFromEuler(helmet.collisionPlaneRotation);
  tmpQuat.multiply(tmpPlaneQuat);
  outNormal.set(0, 0, 1).applyQuaternion(tmpQuat);
};

const satisfyDistance = (
  a: RopePoint,
  b: RopePoint,
  targetDistance: number,
  share: number,
) => {
  tmpDelta.subVectors(b.current, a.current);
  const distance = tmpDelta.length();

  if (distance === 0) {
    return;
  }

  const correction = (distance - targetDistance) / distance;
  a.current.addScaledVector(tmpDelta, correction * share);
  b.current.addScaledVector(tmpDelta, -correction * (1 - share));
};

export function HelmetCableRopes({
  head,
  skeletonRoot,
  bodyProxyCollisionsEnabled = false,
  helmetPosition,
  helmetRotation,
  helmetScale,
  sockets,
  ambient,
  visible = true,
  frozen = false,
  cablesRef,
  radius: cableRadius = defaultCableRadius,
  floorAt = flatFloor,
  world,
  backClearance = 0,
  tether,
  plug,
  segments = 94,
}: HelmetCableRopesProps) {
  const { scene, clock } = useThree();
  // Add the increase in diameter plus 2 mm of clearance between neighbours.
  const socketSpread = Math.max(0, cableRadius - socketRadius) * 2 + .002;
  const firstFree = sockets ? SOCKET_PINS : pinnedArcPhysicsPointCount;
  const firstLength = sockets ? EXIT_LENGTH : segmentLength;
  const shipSpace = useContext(SciFiShipSpace);
  const meshRefs = useRef<(Mesh | null)[]>([]);
  const plugs = useRef<InstancedMesh>(null);
  const orbMeshRef = useRef<InstancedMesh>(null);
  const neonMaterialColor = useRef(new Color(cableNeonOrbDefaults.color));

  const {
    neonOrbsEnabled,
    neonOrbsPerCable,
    neonOrbSpeed,
    neonOrbRadius,
    neonOrbColor,
    neonOrbEmissive,
    neonOrbSpawnFade,
    neonOrbAbsorbFade,
  } = useControls("Cable neon orbs", {
    neonOrbsEnabled: {
      value: cableNeonOrbDefaults.enabled,
      label: "Enabled",
    },
    neonOrbsPerCable: {
      value: cableNeonOrbDefaults.orbsPerCable,
      min: 1,
      max: cableNeonOrbMaxPerCable,
      step: 1,
      label: "Orbs per cable",
    },
    neonOrbSpeed: {
      value: cableNeonOrbDefaults.speed,
      min: 0.03,
      max: 0.5,
      step: 0.01,
      label: "Flow speed",
    },
    neonOrbRadius: {
      value: cableNeonOrbDefaults.radius,
      min: 0.01,
      max: 0.05,
      step: 0.001,
      label: "Orb radius",
    },
    neonOrbColor: {
      value: cableNeonOrbDefaults.color,
      label: "Color",
    },
    neonOrbEmissive: {
      value: cableNeonOrbDefaults.emissiveIntensity,
      min: 1,
      max: 12,
      step: 0.1,
      label: "Emissive",
    },
    neonOrbSpawnFade: {
      value: cableNeonOrbDefaults.spawnFade,
      min: 0.02,
      max: 0.2,
      step: 0.01,
      label: "Floor spawn fade",
    },
    neonOrbAbsorbFade: {
      value: cableNeonOrbDefaults.absorbFade,
      min: 0.02,
      max: 0.2,
      step: 0.01,
      label: "Helmet absorb fade",
    },
  });
  const bodyCapsules = useRef<ResolvedCableProxyCapsule[]>([]);
  const bodyBoxes = useRef<ResolvedCableProxyBox[]>([]);
  const propBoxes = useRef<ResolvedCableProxyBox[]>([]);

  const resolvePropBoxCollisions = (
    point: RopePoint,
    boxes: readonly ResolvedCableProxyBox[],
  ) => {
    for (const box of boxes) {
      pushPointOutOfBoxWithMotion(
        point.current,
        point.previous,
        box,
        cableRadius,
      );
    }
  };
  const anchorWorldMatrices = useRef(
    connectorLocalPositions.map(() => new Matrix4()),
  );
  const persistentRopeStates = useContext(CableRopeStateContext);
  const localRopeStates = useRef<RopeState[]>(
    connectorLocalPositions.map(() => ({
      initialized: false,
      points: [],
      previousAnchor: new Vector3(),
    })),
  );
  if (persistentRopeStates && persistentRopeStates.current === null) {
    persistentRopeStates.current = localRopeStates.current;
  }
  const ropeStates = persistentRopeStates as RefObject<RopeState[]> | null ?? localRopeStates;
  const helmetTransform = useMemo((): HelmetTransform => {
    const position = new Vector3(...helmetPosition);
    const quaternion = new Quaternion().setFromEuler(
      new Euler(...helmetRotation),
    );
    if (sockets) {
      if (sockets.length !== connectorLocalPositions.length) throw new Error("Expected eight helmet sockets");
      return {
        position, quaternion, scale: helmetScale, centeredOrigin: new Vector3(),
        connectorLocals: sockets, exitTilt: cableExitTilt,
        collisionPlaneLocal: new Vector3(0, 0.09, -0.126),
        collisionPlaneRotation: new Euler(0, Math.PI, 0),
      };
    }
    const centeredOrigin = new Vector3(...helmetCenteredOrigin);
    const connectorLocals = connectorLocalPositions.map(
      (position) => new Vector3(...position),
    );
    const collisionPlaneLocal = new Vector3(...helmetCollisionPlanePosition);
    const collisionPlaneRotationEuler = new Euler(
      ...helmetCollisionPlaneRotation,
    );

    return {
      position,
      quaternion,
      scale: helmetScale,
      centeredOrigin,
      connectorLocals,
      collisionPlaneLocal,
      collisionPlaneRotation: collisionPlaneRotationEuler,
    };
  }, [helmetPosition, helmetRotation, helmetScale, sockets]);
  const material = useMemo(
    () =>
      new MeshStandardMaterial({
        color: "#101217",
        roughness: 0.85,
        metalness: 0.15,
      }),
    [],
  );
  const lowPoly = segments < 94;
  const orbGeometry = useMemo(() => {
    if (tether) return null;
    return lowPoly ? new SphereGeometry(1, 7, 5) : new SphereGeometry(1, 12, 12);
  }, [lowPoly, tether]);
  const orbMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        color: cableNeonOrbDefaults.color,
        emissive: cableNeonOrbDefaults.color,
        emissiveIntensity: cableNeonOrbDefaults.emissiveIntensity,
        toneMapped: false,
        transparent: true,
        opacity: 1,
      }),
    [],
  );
  const curveSize = sockets ? segments : pinnedArcRenderPointCount + segments - pinnedArcPhysicsPointCount;
  const curves = useMemo(
    () => connectorLocalPositions.map(() => new CatmullRomCurve3(
      Array.from({ length: curveSize }, () => new Vector3()),
    )), [curveSize],
  );
  const tubes = useMemo(
    () =>
      connectorLocalPositions.map(
        () =>
          new TubeGeometry(
            new CatmullRomCurve3([new Vector3(), new Vector3(0, -0.01, 0)]),
            lowPoly ? 64 : 80,
            cableRadius,
            lowPoly ? 5 : 7,
          ),
      ),
    [lowPoly, cableRadius],
  );

  // These shared resources are passed by reference, outside the declarative geometry tree.
  useEffect(() => () => {
    for (const tube of tubes) tube.dispose();
    material.dispose();
    orbGeometry?.dispose();
    orbMaterial.dispose();
  }, [tubes, material, orbGeometry, orbMaterial]);

  useFrame((_, delta) => {
    if (!visible || frozen) return;
    const dt = Math.min(delta, 1 / 30);

    head.getWorldPosition(tmpHeadCenter);
    syncCollisionPlane(head, helmetTransform, tmpPlanePoint, tmpPlaneNormal);

    if (bodyProxyCollisionsEnabled && skeletonRoot) {
      resolveCableProxyCapsules(skeletonRoot, undefined, bodyCapsules.current);
      resolveCableProxyBoxes(skeletonRoot, undefined, bodyBoxes.current);
    } else {
      bodyCapsules.current.length = 0;
      bodyBoxes.current.length = 0;
    }

    propBoxes.current.length = 0;
    propBoxes.current.push(...bodyBoxes.current);
    if (!world) appendSciFiVerletPropBoxes(propBoxes.current);

    const simulate = (ropeIndex: number) => {
      const anchorWorldMatrix = anchorWorldMatrices.current[ropeIndex];
      syncConnectorTransform(
        head,
        helmetTransform.connectorLocals[ropeIndex],
        helmetTransform,
        tmpAnchor,
        anchorWorldMatrix,
      );

      const rope = ropeStates.current[ropeIndex];

      const reset = !rope.initialized || rope.points.length !== segments || tmpAnchor.distanceToSquared(rope.previousAnchor) > 2.25;
      if (rope.points.length !== segments) {
        rope.points = Array.from({ length: segments }, () => ({
          current: new Vector3(), previous: new Vector3(),
        }));
      }
      const { points } = rope;
      const lane = ropeIndex - (connectorLocalPositions.length - 1) / 2;
      if (sockets) pinCableSocket(points[0], anchorWorldMatrix);
      else pinArcPoints(points, anchorWorldMatrix, ropeIndex, world);
      const spool = tether?.(ropeIndex, points, reset, delta, segmentLength);
      // The dock stops feeding a lead 1.1 s after release; the cable stays
      // heavy and stiff on the deck from then on, not slack string.
      if (spool) rope.loose = !spool.locked;
      const heavy = !!spool || !!rope.loose;
      if (spool?.locked) {
        if (world && spool.catchUp < 1) world.resolveChain(points, firstFree);
        rope.previousAnchor.copy(tmpAnchor);
        rope.initialized = true;
        return;
      }
      const length = spool?.length ?? segmentLength;
      const recoil = spool?.recoil ?? 0;
      // A released dock lead keeps full damping and grips the deck, so it
      // falls and settles where it lands instead of sliding apart.
      const drag = damping;
      const friction = heavy ? releasedFloorFriction : floorFriction;
      if (reset) {
        const deck = floorAt(tmpAnchor.z, tmpAnchor.x);
        if (sockets) {
          // Initial pose only. From here on the entire chain can pivot at the port.
          const joint = points[firstFree];
          joint.current.set(lane * socketSpread, -.052, -.105).applyMatrix4(anchorWorldMatrix);
          joint.current.y -= .036;
          joint.current.sub(tmpAnchor).setLength(firstLength).add(tmpAnchor);
          world?.constrain(tmpAnchor, joint.current);
          joint.previous.copy(joint.current);
        }
        resetDynamicTail(points, sockets ? firstFree + 1 : firstFree, ropeIndex, deck, backClearance, cableRadius, world);
        rope.previousAnchor.copy(tmpAnchor);
        rope.initialized = true;
      } else {
        world?.sweepMoving(points, firstFree);
      }

      tmpAnchorDelta.subVectors(tmpAnchor, rope.previousAnchor);
      const movementSq = tmpAnchorDelta.lengthSq();
      if (movementSq > 0) {
        points.forEach((point, pointIndex) => {
          if (pointIndex < firstFree) return;
          const isOnFloor =
            point.current.y <= floorAt(point.current.z, point.current.x) + cableRadius + floorContactEpsilon;

          if (isOnFloor) return;
          tmpFollowDelta.copy(tmpAnchorDelta);
          // Allow the hanging section to lag behind a moving port. Keep
          // full transport on abrupt seeks and below the shoulders.
          const link = pointIndex - firstFree;
          if (sockets && link < 6 && movementSq < .04) {
            tmpFollowDelta.multiplyScalar(1 - .5 * (1 - link / 6));
          }
          if (recoil) tmpFollowDelta.multiplyScalar(1 - recoil * pointIndex / points.length);
          if (world) {
            // Anchor transport moves both Verlet positions. Sweep before
            // applying it so a sprint cannot carry them past a thin wall.
            tmpFollowDelta.add(point.current);
            world.constrain(point.current, tmpFollowDelta);
            tmpFollowDelta.sub(point.current);
          }
          point.current.add(tmpFollowDelta);
          point.previous.add(tmpFollowDelta);
        });

        rope.previousAnchor.copy(tmpAnchor);
      }

      for (let index = firstFree; index < points.length; index++) {
        const point = points[index];
        // A released lead in the air falls like heavy cable: the per-frame
        // damping alone capped its fall at ~1.8 m/s, so it seemed to float down.
        const falling = !!spool && point.current.y > floorAt(point.current.z, point.current.x) + cableRadius + 2 * floorContactEpsilon;
        const velocity = tmpDelta
          .subVectors(point.current, point.previous)
          .multiplyScalar(falling ? releasedAirDrag : drag);

        point.previous.copy(point.current);
        point.current.add(velocity).addScaledVector(gravity, dt * dt);
      }
      if (sockets) swayCableExit(points[firstFree], anchorWorldMatrix, lane, socketSpread, clock.elapsedTime, dt);

      const grounded = heavy ? (rope.grounded ??= []) : undefined;
      if (grounded) {
        grounded.length = points.length;
        for (let index = 0; index < points.length; index++) {
          const { current } = points[index];
          grounded[index] = current.y <= floorAt(current.z, current.x) + cableRadius + 2 * floorContactEpsilon;
        }
      }
      for (
        let iteration = 0;
        iteration < constraintIterations;
        iteration += 1
      ) {
        satisfyDistance(points[firstFree - 1], points[firstFree], firstLength, 0);
        for (let index = firstFree; index < points.length - 1; index++) {
          satisfyDistance(points[index], points[index + 1], length, .5);
        }
        // Released dock leads are stiff cable, not cloth.
        // Alternate the sweep direction so the solve cannot bias every lead
        // into curling the same way.
        if (grounded) {
          const backward = iteration % 2 === 1;
          for (const [step, straightness, stiffness] of releasedBends) {
            const span = step * length * straightness;
            const flat = step >= releasedDeckSpan;
            for (let k = firstFree; k < points.length - step; k++) {
              const index = backward ? points.length - step - 1 - (k - firstFree) : k;
              if (flat && !(grounded[index] && grounded[index + step])) continue;
              const a = points[index].current, b = points[index + step].current;
              tmpDelta.subVectors(b, a);
              if (flat) tmpDelta.y = 0;
              const distance = tmpDelta.length();
              if (distance === 0 || distance >= span) continue;
              const push = (distance - span) / distance * .5 * stiffness;
              a.addScaledVector(tmpDelta, push);
              b.addScaledVector(tmpDelta, -push);
            }
          }
        }
        if (sockets) solveCableExit(points, length);

        for (
          let index = firstFree;
          index < points.length;
          index += 1
        ) {
          const point = points[index];
          const floorPointY = floorAt(point.current.z, point.current.x) + cableRadius;

          if (point.current.y < floorPointY) {
            tmpDelta.subVectors(point.current, point.previous);
            tmpDelta.x *= friction;
            tmpDelta.z *= friction;

            point.current.y = floorPointY;
            point.previous.set(
              point.current.x - tmpDelta.x,
              floorPointY,
              point.current.z - tmpDelta.z,
            );
          }

          tmpDirection.subVectors(point.current, tmpHeadCenter);
          const helmetDistance = tmpDirection.length();

          if (
            helmetDistance > 0 &&
            helmetDistance < helmetColliderRadius + cableRadius
          ) {
            tmpDirection.multiplyScalar(
              (helmetColliderRadius + cableRadius) / helmetDistance,
            );
            point.current.copy(tmpHeadCenter).add(tmpDirection);
          }

          tmpDirection.subVectors(point.current, tmpPlanePoint);
          const planeDistance = tmpDirection.dot(tmpPlaneNormal);
          const radialDistance = tmpDirection.length();

          if (
            (radialDistance < helmetCollisionPlaneRadius || (sockets && index === firstFree)) &&
            planeDistance < cableRadius
          ) {
            point.current.addScaledVector(
              tmpPlaneNormal,
              cableRadius - planeDistance,
            );
          }

          for (const capsule of bodyCapsules.current) {
            pushPointOutOfCapsule(point.current, capsule, cableRadius);
          }

          resolvePropBoxCollisions(point, propBoxes.current);
        }

        for (
          let index = firstFree;
          index < points.length - 1;
          index += 1
        ) {
          pushSegmentOutOfBoxes(
            points[index].current,
            points[index + 1].current,
            propBoxes.current,
            cableRadius,
          );
        }
        world?.resolveChain(points, firstFree);
      }

      for (let pass = 0; pass < boxCollisionPasses; pass += 1) {
        for (
          let index = firstFree;
          index < points.length;
          index += 1
        ) {
          resolvePropBoxCollisions(points[index], propBoxes.current);
        }

        for (
          let index = firstFree;
          index < points.length - 1;
          index += 1
        ) {
          pushSegmentOutOfBoxes(
            points[index].current,
            points[index + 1].current,
            propBoxes.current,
            cableRadius,
          );
        }
        world?.resolveChain(points, firstFree);
      }

      // A moving foot can press a cable below the deck on the last pass.
      // Finish from the fixed end so a corner cannot push a solved link
      // through a neighbouring solid (e.g. the backrest meets the seat).
      if (world) {
        for (let i = firstFree; i < points.length; i++) {
          const { current, previous } = points[i];
          const y = floorAt(current.z, current.x) + cableRadius;
          if (current.y < y) current.y = previous.y = y;
          world.constrain(points[i - 1].current, current, previous);
        }
      }
    };

    connectorLocalPositions.forEach((_, ropeIndex) => {
      const mesh = meshRefs.current[ropeIndex];
      if (!mesh) return;
      simulate(ropeIndex);
      const anchorWorldMatrix = anchorWorldMatrices.current[ropeIndex];
      const { points } = ropeStates.current[ropeIndex];
      const curve = curves[ropeIndex];
      syncCurve(curve, anchorWorldMatrix, ropeIndex, points, world);
      updateCableTube(tubes[ropeIndex], curve, sockets ? socketRadius : cableRadius);

      if (plugs.current) {
        const tip = points[points.length - 1].current;
        tmpDirection.subVectors(tip, points[points.length - 2].current).normalize();
        tmpQuat.setFromUnitVectors(plugAxis, tmpDirection);
        tmpOrbMatrix.compose(tip, tmpQuat, tmpScale.setScalar(1));
        plugs.current.setMatrixAt(ropeIndex, tmpOrbMatrix);
      }
      const orbMesh = orbMeshRef.current;
      if (!neonOrbsEnabled || !orbMesh) return;

      neonMaterialColor.current.set(neonOrbColor);
      orbMaterial.color.copy(neonMaterialColor.current);
      orbMaterial.emissive.copy(neonMaterialColor.current);
      const exposure = ambient ? Math.min(1, Math.max(ambient.r,ambient.g,ambient.b)*2) : 1;
      orbMaterial.emissiveIntensity = neonOrbEmissive * exposure;

      for (let orbIndex = 0; orbIndex < neonOrbsPerCable; orbIndex += 1) {
        const instanceIndex = ropeIndex * neonOrbsPerCable + orbIndex;

        const phase = orbIndex / neonOrbsPerCable + ropeIndex * 0.137;
        const progress = (clock.elapsedTime * neonOrbSpeed + phase) % 1;
        const curveT = 1 - progress;

        curve.getPointAt(curveT, tmpOrbPosition);

        const visibility = getOrbVisibility(
          curveT,
          neonOrbSpawnFade,
          neonOrbAbsorbFade,
        );
        const sizeFactor = getCableNeonOrbSizeFactor(orbIndex);
        const scale = neonOrbRadius * sizeFactor * visibility * (cableRadius / defaultCableRadius);

        tmpOrbMatrix.compose(
          tmpOrbPosition,
          tmpOrbQuaternion.identity(),
          tmpScale.set(scale, scale, scale),
        );
        orbMesh.setMatrixAt(instanceIndex, tmpOrbMatrix);
      }
    });

    if (plugs.current) plugs.current.instanceMatrix.needsUpdate = true;
    const orbMesh = orbMeshRef.current;
    if (orbMesh) {
      orbMesh.count = connectorLocalPositions.length * neonOrbsPerCable;
      orbMesh.instanceMatrix.needsUpdate = true;
      orbMesh.visible = neonOrbsEnabled;
    }
  });

  return createPortal(
    <group visible={visible} ref={cablesRef}>
      {connectorLocalPositions.map((_, index) => (
        <mesh
          key={index}
          ref={(mesh) => {
            meshRefs.current[index] = mesh;
          }}
          castShadow
          receiveShadow
          frustumCulled={false}
          geometry={tubes[index]}
          material={material}
          userData={{ camExcludeCollision: true }}
        />
      ))}
      {/* The ceiling dock renders its own signals while the plugs are seated. */}
      {orbGeometry && <instancedMesh
        ref={orbMeshRef}
        args={[orbGeometry, orbMaterial, cableNeonOrbInstanceCount]}
        frustumCulled={false}
        visible={neonOrbsEnabled}
        userData={{ camExcludeCollision: true }}
      />}
      {plug && <instancedMesh ref={plugs} args={[plug, undefined, connectorLocalPositions.length]}
        frustumCulled={false} userData={{ camExcludeCollision: true }}>
        <meshStandardMaterial vertexColors roughness={.54} metalness={.19} />
      </instancedMesh>}
    </group>,
    shipSpace ?? scene,
  );
}
