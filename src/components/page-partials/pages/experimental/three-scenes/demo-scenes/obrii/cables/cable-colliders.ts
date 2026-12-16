import { Quaternion, Vector3 } from "three";
import { CableWorld } from "../../sci-fi/character/cables/cable-world";
import { deckBarriers } from "../deck/glazing";
import { deckHeight, SEAT, type Station } from "../tour/journey";
import { PAD_HEIGHT, PAD_RADIUS } from "../projectors/projector-base";
import { hatch, reader } from "../ship/expedition";
import { cycleRack, dockSupports, receiverMount } from "../deck/deck-layout";

export const CABLE_RADIUS = .016;
// A 13 cm link needs to start rising slightly before the tread. Otherwise
// both particles clear the stairs while the visible tube cuts the nosing.
const lip = .095;

// Walkable surfaces let a trailing link ride up a step rather than snagging
// at its vertical face. The floor decals and projector light spills are flat.
export function cableFloorAt(z: number, x: number, stations: readonly Station[]) {
  const side = Math.abs(x);
  if (z < -46) return deckHeight(z - lip, side + lip);
  if (z > 10.4) return deckHeight(z + (z < 20 ? lip : -lip), Math.max(0, side - lip));
  if (Math.abs(side - 3.1) <= PAD_RADIUS) {
    for (const stop of stations) {
      const dz = z + stop.distance;
      if (Math.abs(dz) > PAD_RADIUS) continue;
      const r = Math.hypot(x - stop.x, dz);
      if (r < PAD_RADIUS) return r < .32 ? .05 : PAD_HEIGHT;
    }
  }
  return 0;
}

export class DeckCableWorld extends CableWorld {
  // PIK's feet can swing out from the body. The lower box continues under
  // the deck so the robot sweeps loose cables aside instead of pinning them.
  readonly moveChassis = this.movingBox(new Vector3(0, .13, 0), new Vector3(.33, .64, .26));
  // Visor pivots at the neck, 24 cm below the centre of the display.
  readonly moveVisor = this.movingBox(new Vector3(0, .24, .01), new Vector3(.315, .245, .26));
}

// Sizes in deck.glb metres, centred on each solid. Grounded solids extend
// below the floor so a trapped point cannot pop out through the underside.
export function createDeckCableWorld(shut = false) {
  // The rendered spline can bow out by nearly 2 cm between particles at a sharp turn.
  const world = new DeckCableWorld(CABLE_RADIUS + .02);
  const box = world.addBox.bind(world);
  function solid(x: number, z: number, w: number, top: number, d: number) {
    box(x, (top - .5) / 2, z, w, top + .5, d);
  }
  const pitch = (angle: number) => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle);
  const roll = (angle: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle);
  const yaw = (angle: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle);

  // Drift chair. Follow the rolled back, keep the opening between the two
  // sleds clear, and cover the thin crossbar below the front of the cushion.
  box(0, .375, -SEAT - .063, .622, .105, .512);
  box(0, .585, -SEAT + .311, .596, .341, .101, pitch(.42));
  box(0, .431, -SEAT + .204, .618, .135, .173, pitch(.81));
  box(0, .322, -SEAT - .224, .51, .04, .07);
  for (const s of [-1, 1]) {
    solid(s * .26, -SEAT + .056, .096, .35, .663);
    solid(s * .26, -SEAT + .293, .096, .511, .194);
  }

  for (const { position: [x, y, z], half } of dockSupports) {
    box(x, y, z, 2 * half[0], 2 * half[1], 2 * half[2]);
  }
  for (const { position, half, quaternion } of deckBarriers) {
    box(...position, 2 * half[0], 2 * half[1], 2 * half[2], quaternion);
  }
  solid(0, -49.91, 16.84, .324, .59);
  for (const s of [-1, 1]) {
    // Gallery, sills, ribs and planters.
    solid(s * 7.56, -8.4, .34, 4.18, 16.8);
    solid(s * 7.32, -22.77, .42, .7, 45.54);
    box(s * 7.23, .69, -31.17, .59, .086, 28.74);
    for (const z of [-.132, -5.6, -11.2, -16.8, -22.4, -28, -33.6, -39.2]) {
      solid(s * 6.76, z, 1.1, .9, .84);
      box(s * 6.72, 1.5, z, .55, 1.4, .48);
      box(s * 5.88, 3.08, z, .54, 2.59, .47, roll(s * .734));
    }
    for (const z of [-2.8, -14, -25.2, -36.4]) {
      solid(s * 6.73, z, .6, .694, z === -2.8 ? 2.45 : 2.13);
    }
    // Bridge windows, navigation terminals and guard rails.
    solid(s * 7.91, -45.47, 1.14, 4.18, .215);
    solid(s * 8.27, -47.68, .33, .32, 4.76);
    box(s * 6.095, 2.07, -49.78, .69, 4.4, .85, roll(s * .507));
    box(s * 5.36, .71, -47.75, .96, .87, .56, yaw(s * .38));
    box(s * 5.36, 1.16, -47.75, 1.35, .15, .73, yaw(s * .38));
    box(s * 5.31, 1.6, -47.87, 1.04, .7, .38, yaw(s * .38));
    box(s * 5.92, .373, -48.99, 3.84, .18, .24);
    for (const x of [4.56, 7.35]) box(s * x, .63, -48.98, .075, .58, .08);
    box(s * 5.97, .918, -48.98, 2.9, .08, .09);

    // Bulkheads and jambs. Leave both walk-throughs and all four side
    // doorways open so cables can turn a corner without crossing a wall.
    solid(s * 5.13, .06, 6.54, 4.18, .22);
    solid(s * 5.14, -.142, 6.52, .36, .21);
    solid(s * 1.96, 0, .21, 2.76, .81);
    solid(s * 4.12, 12.74, 4.58, 6.2, .19);
    solid(s * 2.01, 12.73, .39, 3.58, .44);
    for (const [start, end] of [[0, 1.68], [3.52, 6.88], [8.72, 12.74]]) {
      solid(s * 2.25, (start + end) / 2, .21, 3.36, end - start);
    }
    for (const z of [2.6, 7.8]) {
      for (const edge of [-1, 1]) solid(s * 2.17, z + edge * 1.015, .49, 2.52, .19);
      box(s * 2.2, 2.92, z, .51, .9, 1.87);
    }
    solid(s * 6.68, 5.2, .16, 3.36, 10.4);
    for (const z of [5.2, 10.4]) solid(s * 4.51, z, 4.4, 3.36, .135);
    box(s * 2.01, 1.06, 11.05, .088, .235, 1.91, pitch(-.31));

    // Transfer bay supports, machinery, portal and side cargo.
    solid(s * 6.4, 17.95, .18, 6.18, 10.5);
    solid(s * 6.21, 17.95, .4, 1.16, 10.5);
    for (const z of [13.17, 16.92, 20.03, 22.12]) {
      solid(s * 5.79, z, 1.2, 1.66, .87);
      solid(s * 5.81, z, .54, 5.86, .47);
    }
    solid(s * 3.1, 20.31, 1.3, 1.2, 1.95);
    solid(s * 3.19, 20.31, .57, 2.42, 1.19);
    box(s * 2.81, 2.59, 20.3, .4, 1.64, .76, roll(s * .508));
  }
  box(0, 3.45, 0, 3.74, 1.47, .7);
  box(0, 3.54, 12.74, 3.73, .88, .48);
  solid(0, 23.18, 12.86, 6.18, .31);
  solid(0, 20.23, 3.48, 5.8, .56);
  box(0, 3.16, 20.23, 5.24, 3.56, .56);
  solid(2.69, 17.35, 1.06, 1.43, .91);
  box(2.62, 1.82, 17.46, .92, .6, .65);
  for (const s of [-1, 1]) solid(s * 4.6, 19.62, .95, 1.23, 1.68);
  box(reader.x, reader.y, reader.z, reader.half[0]*2, reader.half[1]*2, reader.half[2]*2);
  if (shut) {
    const [w, h, d] = hatch.half;
    solid(hatch.x, hatch.z, w * 2, h * 2, d * 2);
  }

  // Cabin and radio chairs have pedestal bases, not solid plinths.
  for (const [x, z] of [[-5.207, 2.73], [-4.646, 7.049], [-4.646, 8.59]]) {
    solid(x, z, .48, .094, .48);
    solid(x, z, .135, .45, .135);
    box(x, .46, z, .52, .14, .56);
    box(x + .285, .742, z, .16, .5, .56);
  }
  solid(-6.32, .94, .57, 2.2, 1.21);
  solid(-3.48, .79, .6, .65, .73);
  box(-6.18, .838, 2.67, .9, .11, 1.65);
  box(-5.99, .956, 2.104, .13, .135, .13);
  for (const z of [1.94, 3.41]) solid(-6.17, z, .74, .8, .14);
  for (const y of [.51, 1.7]) box(-5.03, y, 4.36, 2.28, .55, 1.2);
  for (const x of [-3.92, -6.14]) {
    for (const z of [3.79, 4.92]) solid(x, z, .095, 2.32, .095);
  }
  solid(-4.04, 3.67, .46, 2.13, .095);
  for (const z of [.92, 4.28]) solid(4.82, z, 2.95, .83, 1.41);
  solid(6.1, 2.6, .72, .95, 1.21);
  box(6.23, 1.34, 2.6, .19, .73, .95);
  const [rx, ry, rz] = receiverMount.half;
  box(...receiverMount.position, 2 * rx, 2 * ry, 2 * rz);
  const [bx, by, bz] = cycleRack.half;
  box(...cycleRack.position, 2 * bx, 2 * by, 2 * bz);
  box(-6.34, 1.043, 2.406, .205, .308, .473); // folding photo frame
  box(-6.53, 1.767, 2.6, .251, .338, 1.36); // bookshelf
  for (const z of [5.88, 9.72]) {
    solid(-6.22, z, .83, 2.46, 1.02);
    solid(-5.02, z, .59, .63, .71);
  }
  for (const z of [6.8, 8.8]) solid(-5.88, z, 1.08, .84, .42);
  box(-5.85, .89, 7.8, 1.14, .14, 2.79);
  box(-6.14, 1.6, 7.8, .19, 1.18, 2.55);

  // Galley benches, table foot, column, tabletop, coffee machine and crates.
  for (const s of [-1, 1]) {
    solid(3.983 + s * .84, 6.69, .625, .52, 1.94);
    box(3.983 + s * 1.095, .706, 6.69, .36, .68, 1.96);
  }
  solid(3.983, 6.69, .51, .14, 1.06);
  solid(3.983, 6.69, .4, .8, .28);
  box(3.983, .813, 6.69, .86, .082, 1.93);
  box(3.853, .921, 7.328, .14, .14, .14);
  box(4.157, .911, 6.356, .12, .12, .12);
  solid(6.24, 7.06, .84, .992, 3.17);
  for (const z of [5.92, 6.12, 6.37, 7.34]) box(6.17, 1.05, z, .13, .13, .13);
  solid(6.19, 9.39, .89, 2.19, 1.15);
  solid(3.4, 9.59, .62, .9, .62);
  solid(5.43, 5.59, .6, .65, .6);
  // Service trolley, its shelf and the loose cans on the deck.
  solid(-1.755, 6.174, .52, .54, .75);
  box(-1.755, .84, 6.174, .55, .123, .78);
  for (const x of [-1.93, -1.58]) box(x, .66, 6.174, .076, .29, .61);
  solid(-1.759, 8.971, .176, .092, .146);
  solid(5.267, 5.878, .085, .092, .154);
  // Close the narrow gap behind the cargo bin against the passage wall.
  solid(1.84, 9.43, .63, .61, .55);
  return world;
}
