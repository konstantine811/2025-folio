import { Quaternion, Vector3, type Object3D } from "three";
import { placeElbow, rotateBoneWorld, setBoneWorldQuaternion } from "./ik-utils";

const shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3(), flat = new Quaternion(), swing = new Quaternion();
/** Put the wrist on the goal and keep the turn the hand has in the recording. */
export function plantWrist(arm: Object3D, fore: Object3D, hand: Object3D, goal: Vector3, out: Vector3) {
  hand.getWorldQuaternion(flat);
  arm.getWorldPosition(shoulder);
  fore.getWorldPosition(elbow);
  hand.getWorldPosition(wrist);
  placeElbow(arm, fore, hand, shoulder.distanceTo(elbow), elbow.distanceTo(wrist), goal, out, .5);
  fore.getWorldPosition(elbow);
  hand.getWorldPosition(wrist).sub(elbow).normalize();
  rotateBoneWorld(fore, swing.setFromUnitVectors(wrist, elbow.subVectors(goal, elbow).normalize()));
  setBoneWorldQuaternion(hand, flat);
}
