import type { BufferGeometry } from "three";

/** Share the generated buffers without copying them. R3F releases them on
 * detach, even when React replays effects while WebGPU is drawing the level. */
export function BatchGeometry({ source }: { source: BufferGeometry }) {
  return <bufferGeometry key={source.uuid} attributes={source.attributes} index={source.index} />;
}
