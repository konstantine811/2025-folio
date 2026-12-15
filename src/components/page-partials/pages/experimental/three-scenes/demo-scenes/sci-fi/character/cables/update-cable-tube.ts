import { Curve, Quaternion, TubeGeometry, Vector3 } from "three";

const point = new Vector3();
const normal = new Vector3();
const tangent = new Vector3();
const turn = new Quaternion();

/** Deform existing GPU buffers; indices and UVs do not change as ropes move. */
export function updateCableTube(geometry: TubeGeometry, curve: Curve<Vector3>, socketRadius = geometry.parameters.radius) {
  const { tubularSegments, radialSegments, radius } = geometry.parameters;
  // Spend eight existing rings on the first 24 cm of the tapered cable.
  // The remainder keeps uniform spacing, including the very last ring.
  const length = curve.getLength();
  const rings = socketRadius !== radius ? Math.min(8, tubularSegments - 1) : 0;
  const collar = Math.min(.24 / length, rings / tubularSegments);
  const frames = rings ? geometry : curve.computeFrenetFrames(tubularSegments, false);
  const positions = geometry.getAttribute("position");
  const normals = geometry.getAttribute("normal");

  for (let i = 0; i <= tubularSegments; i++) {
    const u = i < rings
      ? collar * (i / rings)
      : collar + (1 - collar) * ((i - rings) / (tubularSegments - rings));
    curve.getPointAt(u, point);
    const r = socketRadius + (radius - socketRadius) * Math.min(1, u * length / .15);
    const n = frames.normals[i];
    const b = frames.binormals[i];
    if (rings) {
      // Transport the cross-section at the same non-uniform samples. For
      // ring zero retain the previous frame's orientation as the head turns.
      const prev = Math.max(0, i - 1);
      curve.getTangentAt(u, tangent);
      if (tangent.lengthSq() === 0) tangent.copy(frames.tangents[prev]);
      turn.setFromUnitVectors(frames.tangents[prev], tangent);
      n.copy(frames.normals[prev]).applyQuaternion(turn);
      b.crossVectors(tangent, n).normalize();
      n.crossVectors(b, tangent);
      frames.tangents[i].copy(tangent);
    }
    for (let j = 0; j <= radialSegments; j++) {
      const angle = j / radialSegments * Math.PI * 2;
      const cosine = -Math.cos(angle);
      const sine = Math.sin(angle);
      normal.set(
        cosine * n.x + sine * b.x,
        cosine * n.y + sine * b.y,
        cosine * n.z + sine * b.z,
      ).normalize();
      const index = i * (radialSegments + 1) + j;
      normals.setXYZ(index, normal.x, normal.y, normal.z);
      positions.setXYZ(index,
        point.x + r * normal.x,
        point.y + r * normal.y,
        point.z + r * normal.z,
      );
    }
  }
  positions.needsUpdate = true;
  normals.needsUpdate = true;
}
