/** Character from icurtis1/character-controller-sample-project (MIT). */
export const sampleHubConfig = {
  modelPath: "/3d-models/characters/sample-hub-character.glb",
  texturePath: "/textures/final-texture.png",
  groundSize: 30,
  /** Visual offset from capsule center (feet align to collider bottom ~−1.2). */
  modelOffsetY: -1.21,
  modelScale: 1.5,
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