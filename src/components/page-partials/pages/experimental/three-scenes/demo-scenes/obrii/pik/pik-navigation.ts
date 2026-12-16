import { importNavMesh, init, NavMeshQuery } from "recast-navigation";
import { companionBody, hatch } from "../ship/expedition";
import { deckHeight } from "../tour/journey";

type Point = { x: number; z: number };
const search = { halfExtents: { x: .75, y: .38, z: .75 } };
const floor = ({ x, z }: Point) => ({ x, y: deckHeight(z, x), z });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

/** The hatch is the only connection between the two parts of the ship.
 * The baked mesh includes the opening. Close it without rebuilding the mesh. */
export function planPath(query: NavMeshQuery, from: Point, to: Point, closed: boolean, leading: boolean) {
  const side = from.z < hatch.z ? -1 : 1;
  const clear = (p: Point) => !closed || (p.z - hatch.z) * side >= hatch.half[2] + companionBody.radius;
  if (!clear(to)) return [];
  const start = query.findNearestPoly(floor(from), search);
  const end = query.findNearestPoly(floor(to), search);
  // The pilot can stand closer to furniture than PIK. Project that target
  // onto walkable ground, but never snap the robot across an obstruction.
  if (!start.nearestRef || !end.nearestRef || distance(start.nearestPoint, from) > .2 ||
      distance(end.nearestPoint, to) > (leading ? .05 : .72)) return [];
  const { path, success } = query.computePath(start.nearestPoint, end.nearestPoint, search);
  // Detour may return a partial corridor even when the query succeeds.
  if (!success || !path.length || distance(path[path.length - 1], end.nearestPoint) > .03 ||
      !path.every(clear)) return [];
  if (path.length > 1 && distance(from, path[0]) < .005) path.shift();
  return path;
}

export async function loadNavigation(signal: AbortSignal) {
  const [data] = await Promise.all([
    fetch("/3d-models/obrii/pik.navbin", { signal }).then(response => {
      if (!response.ok) throw new Error(`PIK NavMesh HTTP ${response.status}`);
      return response.arrayBuffer();
    }),
    init(),
  ]);
  signal.throwIfAborted();
  // A static host may answer a missing asset with the HTML app shell.
  if (data.byteLength < 40 || new DataView(data).getUint32(0, true) !== 0x4d534554) {
    throw new Error("Invalid PIK NavMesh");
  }
  const { navMesh } = importNavMesh(new Uint8Array(data));
  const query = new NavMeshQuery(navMesh);
  return {
    plan: (from: Point, to: Point, closed: boolean, leading: boolean) => planPath(query, from, to, closed, leading),
    dispose() { query.destroy(); navMesh.destroy(); },
  };
}
