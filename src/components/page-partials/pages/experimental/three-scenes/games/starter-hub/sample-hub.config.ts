/** Character from icurtis1/character-controller-sample-project (MIT). */
export const sampleHubConfig = {
  modelPath: "/3d-models/characters/sample-hub-character.glb",
  texturePath: "/textures/final-texture.png",
  groundSize: 30,
  /** Visual offset from capsule center (feet align to collider bottom ~−1.2). */
  modelOffsetY: -1.21,
  modelScale: 1.5,
  /** Metres per cycle at foot contact, measured at modelScale. */
  runTravel: 5.15,
  rifleTravel: { walk: 2.07, aimWalk: 2.77, run: 4, sprint: 4.6 },
  /** Ankle and toe joint above the sole in metres at modelScale. */
  footRest: { ankle: 0.141, toe: 0.011 },
  /** Mixamo Locomotion Pack (FBX) — turn in place + its idle. */
  locomotionPack: {
    dir: "/3d-models/animations-pack/Locomotion Pack",
    files: {
      idle: "idle.fbx",
      left90: "left turn 90.fbx",
      right90: "right turn 90.fbx",
      left180: "left turn.fbx",
      right180: "right turn.fbx",
    },
  },
  animationNames: {
    idle: "IDLE",
    run: "RUN",
    fall: "FALL",
    jump: "JUMPUP",
  },
  physics: {
    moveSpeed: 9,
    sprintMultiplier: 1.25,
    jumpForce: 2.5,
    airControl: 0.75,
    friction: 0.5,
    linearDamping: 1,
    angularDamping: 3,
    gravityScale: 3,
  },
  camera: {
    height: 4,
    distance: 6,
    smoothness: 0.1,
  },
} as const;
