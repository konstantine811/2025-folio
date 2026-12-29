import { Euler, MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import { RIFLE, RIFLE_POINTS } from "./rifle-config";

type Angles = [number, number, number];
type HandPose = {
  /** Wrist relative to the grip center, in the grip's axes (mm). */
  offset: [number, number, number];
  wrist: Angles;
  /** Local XYZ angles (degrees), from the first joint to the fingertip. */
  fingers: Record<string, [Angles, Angles, Angles]>;
};

// Fallback for the original two-chain armature without the rigid hand rig.
const TWO_RIGHT: HandPose = {
  offset: [-11, -58, -31], wrist: [0, -18, -14],
  fingers: {
    index: [[4, -3, -7], [80, -15, -9], [14, -2, -25]],
    thumb: [[30, 8, -30], [31, -9, 1], [15, -6, 39]],
  },
};
const TWO_LEFT: HandPose = {
  offset: [51, -63, -39], wrist: [-11, 26, 21],
  fingers: {
    index: [[33, 10, 19], [53, 8, 7], [-26, 30, 2]],
    thumb: [[40, -4, 25], [21, -10, 18], [8, 1, 1]],
  },
};

// The mannequin's shared bend is neutral while holding an item. Each hinge
// then uses an absolute angle fitted to its own length and the grip surface.
const HUB_RIGHT: HandPose = {
  offset: [3, -69, -34], wrist: [6, 0, 0],
  fingers: {
    index: [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
    fingerindex: [[5, 0, -28], [27, 0, 9], [58, 0, 14]],
    fingermiddle: [[59, 0, 0], [64, 0, 0], [56, 0, 0]],
    fingerring: [[55, 0, 0], [52, 0, 0], [50, 0, 0]],
    fingerpinky: [[49, 0, 0], [44, 0, 0], [46, 0, 0]],
    thumb: [[-56, 0, -5], [28, 0, -14], [35, 0, -14]],
  },
};
const HUB_LEFT: HandPose = {
  offset: [20, -65, -37], wrist: [5, 3, 0],
  fingers: {
    index: [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
    fingerindex: [[60, 0, 0], [27, 0, 0], [24, 0, 0]],
    fingermiddle: [[68, 0, 0], [22, 0, 0], [22, 0, 0]],
    fingerring: [[62, 0, 0], [26, 0, 0], [24, 0, 0]],
    fingerpinky: [[60, 0, 0], [22, 0, 0], [29, 0, 0]],
    thumb: [[-77, 0, -13], [8, 0, -8], [12, 0, -7]],
  },
};

// The pilot has longer palms and independent fingers. The right index
// reaches forward into the guard while the others curl around the handle.
const PILOT_RIGHT: HandPose = {
  offset: [-22, -109, -38], wrist: [9, 14, -11],
  fingers: {
    index: [[16, -7, 17], [25, -2, 9], [77, -1, 2]],
    middle: [[90, 7, 16], [17, 1, 2], [50, 0, -1]],
    ring: [[47, -3, 17], [64, 1, 4], [58, 0, 0]],
    pinky: [[50, -4, 16], [59, 1, 5], [34, 0, 0]],
    thumb: [[19, -3, -18], [26, 6, 30], [-12, -6, 43]],
  },
};
const PILOT_LEFT: HandPose = {
  offset: [65, -112, -30], wrist: [0, -5, 17],
  fingers: {
    index: [[33, 3, -14], [47, -1, -1], [36, 0, 2]],
    middle: [[90, -10, -12], [10, -1, 1], [5, 0, 3]],
    ring: [[90, -4, -8], [6, -1, -1], [22, 0, 1]],
    pinky: [[76, 0, -5], [11, 0, -3], [3, 0, 0]],
    thumb: [[36, -22, 21], [35, -15, -25], [-14, 0, -18]],
  },
};

const deg = MathUtils.degToRad;
const angles = ([x, y, z]: Angles) => new Quaternion().setFromEuler(new Euler(deg(x), deg(y), deg(z)));
// Grip axes: X across the knuckles, Y along the open fingers, Z into the palm.
// The Mixamo clips point the right hand's +Y down the barrel, +X up.
const TRIGGER_HAND = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(
  new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0),
));
export const HAND_TO_BARREL = TRIGGER_HAND.clone().invert();
const PISTOL_GRIP = angles([16, 0, 0]).multiply(TRIGGER_HAND);
const SUPPORT_GRIP = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(
  new Vector3(0, 0, -1), new Vector3(-1, 0, 0), new Vector3(0, 1, 0),
));
// Wrap the support hand around the front of the magazine. Its ribs slope
// forwards toward the base. Index above pinky, palm against the left side.
const TO_MAGAZINE = angles([-16, 0, 0]).multiply(SUPPORT_GRIP);

function armGrip(bones: Map<string, Object3D>, side: "right" | "left") {
  const arm = bones.get(side + "arm"), fore = bones.get(side + "forearm"), hand = bones.get(side + "hand");
  if (!arm || !fore || !hand) return null;
  const right = side === "right";
  const full = bones.has(side + "handmiddle1");
  const palm = bones.has(side + "fingerindex1") ? bones.get(side + "handindex1")?.parent : null;
  const pose = palm ? (right ? HUB_RIGHT : HUB_LEFT)
    : full ? (right ? PILOT_RIGHT : PILOT_LEFT) : (right ? TWO_RIGHT : TWO_LEFT);
  const frame = right ? PISTOL_GRIP : SUPPORT_GRIP;
  const center = right ? RIFLE_POINTS.grip : RIFLE_POINTS.handguard;
  const wrist = new Vector3(...pose.offset).multiplyScalar(0.001).applyQuaternion(frame).add(center);
  const rotation = frame.clone().multiply(angles(pose.wrist));
  if (palm) rotation.multiply(palm.quaternion.clone().invert());
  const fingers = [];
  for (const [name, chain] of Object.entries(pose.fingers)) {
    const prefix = side + (name.startsWith("finger") ? name : "hand" + name);
    for (let i = 0; i < chain.length; i++) {
      const bone = bones.get(prefix + (i + 1));
      if (bone) fingers.push({ bone, rotation: angles(chain[i]), name, joint: i });
    }
  }
  const upper = arm.getWorldPosition(new Vector3()).distanceTo(fore.getWorldPosition(new Vector3()));
  const lower = fore.getWorldPosition(new Vector3()).distanceTo(hand.getWorldPosition(new Vector3()));
  return { shoulder: bones.get(side + "shoulder"), arm, fore, hand, upper, lower, wrist, rotation, fingers };
}

// Chainsword coordinates in metres. The knuckle guard is on +Y, the
// blade is +Z. Both hands close around the shaft inside the same guard.
const sawFrame = angles([90, 180, 0]);
const sawRight = sawFrame.clone().multiply(angles([0, 40, 0])).multiply(angles([-16, 0, 0]));
const sawLeft = sawFrame.clone().multiply(angles([0, -40, 0])).multiply(angles([0, 90, 0])).multiply(angles([-90, 0, 0]));
const SAW_SCALE = 0.86;

// The trigger finger also wraps the shaft. First and second hinge angles
// in degrees, retaining each rig's finger spread and thumb opposition.
const sawCurl: Record<string, Record<string, [number, number]>> = {
  robotRight: { index: [-6, 80], middle: [24, 52], ring: [29, 44], pinky: [28, 34] },
  robotLeft: { index: [47, 77], middle: [32, 65], ring: [32, 61], pinky: [30, 26] },
  pilotRight: { index: [18, 20], middle: [36, 22], ring: [9, 39], pinky: [-8, 34] },
  pilotLeft: { index: [7, 27], middle: [40, 15], ring: [36, 26], pinky: [14, 21] },
  hubRight: { index: [18, 55] },
  hubLeft: { index: [23, 28] },
};

function sawSocket(arm: NonNullable<ReturnType<typeof armGrip>>, right: boolean, robot: boolean) {
  const frame = right ? sawRight : sawLeft;
  const rotation = frame.clone().multiply(arm.rotation);
  // Measure across the knuckles in the hand's own space. The robot's
  // claws and the pilot's gloves have very different palm lengths.
  const knuckles = arm.fingers.filter(f => /hand(index|middle|ring|pinky)1$/i.test(f.bone.name));
  const centre = new Vector3();
  for (const { bone } of knuckles) centre.add(arm.hand.worldToLocal(bone.getWorldPosition(new Vector3())));
  const handScale = arm.hand.getWorldScale(new Vector3()).x;
  const modelScale = SAW_SCALE * (arm.upper + arm.lower) / RIFLE.referenceArmLength;
  centre.multiplyScalar(handScale / (modelScale * Math.max(1, knuckles.length))).applyQuaternion(rotation);
  const side = right ? 1 : -1;
  const wrist = knuckles.length > 1
    ? new Vector3(0.038 * side, 0.016, 0.06 * side)
    : new Vector3(0.05 * side, 0.008, 0.06 * side);
  const rig = robot ? "robot" : knuckles.length > 1 ? "pilot" : "hub";
  const curl = sawCurl[rig + (right ? "Right" : "Left")];
  const fingers = arm.fingers.map(f => {
    const bend = curl[f.name]?.[f.joint];
    if (bend === undefined) return f;
    const pose = new Euler().setFromQuaternion(f.rotation);
    pose.x = deg(bend);
    return { bone: f.bone, rotation: new Quaternion().setFromEuler(pose) };
  });
  return { wrist: wrist.sub(centre), rotation, fingers };
}

// Glove joints fitted to the 22 mm wrap, with each thumb opposed to
// its index finger. The mannequin uses its own shared finger hinge.
const swordFingers: Record<string, [Angles, Angles, Angles]>[] = [
  {
    index: [[12,-8,17],[12,-2,10],[64,-1,2]],
    middle: [[26,3,25],[31,0,7],[55,0,1]],
    ring: [[7,-5,20],[52,0,6],[62,0,1]],
    pinky: [[-4,-7,16],[50,0,7],[43,0,1]],
    thumb: [[9,6,-2],[18,6,13],[-8,-3,35]],
  }, {
    index: [[4,6,-16],[24,0,-6],[46,0,1]],
    middle: [[32,-6,-26],[33,-1,-4],[27,0,3]],
    ring: [[36,-3,-21],[42,-2,-5],[38,0,3]],
    pinky: [[23,2,-13],[40,0,-7],[17,0,0]],
    thumb: [[15,-36,7],[4,-5,-15],[-19,2,-25]],
  },
];

// The sword sits diagonally across the palm. Bring the wrist behind the
// hilt, pivoting around the curled fingers rather than the wrist joint.
function bladeSocket(arm: NonNullable<ReturnType<typeof armGrip>>, socket: ReturnType<typeof sawSocket>, right: boolean) {
  const side = right ? 1 : -1;
  const centre = new Vector3(0,0,side*.06);
  const palm = new Vector3(0,1,0).applyQuaternion(socket.rotation);
  const tilt = new Vector3(palm.y,-palm.x,0).normalize();
  const fit = angles([0,0,side*84]).multiply(new Quaternion().setFromAxisAngle(tilt,.34));
  const rotation = fit.clone().multiply(socket.rotation);
  const wrist = socket.wrist.clone().sub(centre).applyQuaternion(fit).add(centre);
  const pose = swordFingers[right ? 0 : 1];
  const fingers = arm.fingers.some(f=>f.name==="middle")
    ? arm.fingers.map(f=>({bone:f.bone,rotation:angles(pose[f.name][f.joint])}))
    : socket.fingers;
  return { wrist, rotation, fingers };
}

function handMount(wrist: Vector3, rotation: Quaternion, scale: number) {
  const inverse = rotation.clone().invert();
  return new Matrix4().compose(wrist.clone().applyQuaternion(inverse).multiplyScalar(-scale),
    inverse, new Vector3().setScalar(scale));
}

export function buildRifleGrip(bones: Map<string, Object3D>, rig: "player" | "robot" = "player") {
  const right = armGrip(bones, "right"), left = armGrip(bones, "left");
  if (!right || !left) return null;
  // The FBXs can finish loading mid-stride. A moving pelvis would change
  // the scale and slide the fingers off the handle between sessions.
  const scale = (right.upper + right.lower) / RIFLE.referenceArmLength;
  const localScale = scale / right.hand.getWorldScale(new Vector3()).x;
  // Invert the wrist socket once. The gun, flash and light remain children
  // of the right hand even while the left hand is free during a reload.
  const holder = handMount(right.wrist, right.rotation, localScale);
  const front = sawSocket(right, true, rig === "robot");
  const saw = {
    right: front, left: sawSocket(left, false, rig === "robot"), scale: scale * SAW_SCALE,
    holder: handMount(front.wrist, front.rotation, localScale * SAW_SCALE),
  };
  const lead = bladeSocket(right,saw.right,true);
  const blade = {
    right:lead, left:bladeSocket(left,saw.left,false), scale:saw.scale,
    holder:handMount(lead.wrist,lead.rotation,localScale*SAW_SCALE),
  };
  // A short blade is gripped at its own origin, with the support hand
  // mirrored on a separate hilt instead of sharing the long sword's shaft.
  const offhand = handMount(blade.left.wrist.clone().add(new Vector3(0,0,.06)),
    blade.left.rotation,localScale*SAW_SCALE);
  const magazine = {
    wrist: left.wrist.clone().sub(RIFLE_POINTS.handguard).applyQuaternion(TO_MAGAZINE)
      .add(new Vector3(0.005, 0.032, -0.018)),
    rotation: TO_MAGAZINE.clone().multiply(left.rotation),
    // The magazine is wider than the fore-end. Move the thumb behind
    // its back edge. The pilot and mannequin have opposite thumb axes.
    thumb: bones.has("lefthandmiddle1") ? angles([60, -22, 27])
      : bones.has("leftfingerindex1") ? angles([-103, 0, -13]) : undefined,
  };
  /** Share of a lying body: its pouch points along the ground. */
  const lying: number = 0;
  return { right, left, scale, holder, saw, blade, offhand, magazine, lying, hips: bones.get("hips"), head: bones.get("head"), chest: bones.get("spine2") ?? bones.get("spine1") };
}

export type RifleGrip = NonNullable<ReturnType<typeof buildRifleGrip>>;
