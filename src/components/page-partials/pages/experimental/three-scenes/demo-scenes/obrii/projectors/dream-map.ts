import type { Dot } from "./skill-volume";

// Simplified from the DREAM case study (ustudio/mad-dream-main.jpg).
// Keep the coastline, Crimea and the Dnipro recognisable on a 52-column grid.
const border = [
  [170, 280], [180, 258], [201, 241], [191, 214], [222, 179], [247, 159],
  [249, 139], [228, 98], [261, 69], [309, 64], [366, 75], [375, 89],
  [448, 86], [456, 102], [483, 94], [501, 109], [506, 78], [533, 54],
  [560, 61], [577, 40], [591, 48], [610, 39], [634, 41], [657, 79],
  [644, 84], [652, 109], [682, 113], [701, 158], [743, 170], [777, 161],
  [801, 190], [818, 182], [856, 202], [886, 211], [884, 234], [863, 248],
  [880, 287], [870, 316], [837, 315], [812, 331], [808, 359], [779, 363],
  [752, 384], [719, 388], [677, 418], [699, 465], [742, 452], [737, 479],
  [711, 473], [669, 496], [643, 517], [622, 511], [624, 482], [581, 463],
  [629, 431], [579, 415], [543, 407], [568, 392], [515, 390], [468, 454],
  [470, 471], [439, 460], [409, 468], [441, 414], [438, 397], [483, 404],
  [447, 323], [452, 314], [383, 281], [353, 287], [331, 308], [292, 314],
  [277, 325], [251, 308], [203, 307],
];
const river = [[499, 103], [507, 163], [538, 192], [608, 240], [666, 276],
  [680, 304], [629, 326], [566, 383], [529, 395]];
const scale = .00164;
const centreX = 528, centreY = 196;
export const mapTilt = 1.04;

function relief(x: number, z: number) {
  return .022 * Math.sin(12 * x + z * 5) + .027 * Math.cos(11 * z - 6 * x)
    + .085 * Math.exp(-120 * ((x + .44) ** 2 + (z + .015) ** 2));
}

// Intersect each scanline with the outline. A row can cross the coastline
// several times, particularly in the south.
export function mapPoints(dot: Dot) {
  for (let v = 45; v <= 517; v += 14) {
    const cuts = [];
    for (let i = 0; i < border.length; i++) {
      const [x, y] = border[i], [a, b] = border[(i + 1) % border.length];
      if ((v < y) !== (v < b)) cuts.push(x + (a - x) * (v - y) / (b - y));
    }
    cuts.sort((a, b) => a - b);
    const bank = river.findIndex(([, y]) => v < y);
    let water = -1;
    if (bank > 0) {
      const [x, y] = river[bank - 1], [a, b] = river[bank];
      water = x + (a - x) * (v - y) / (b - y);
    }
    for (let k = 0; k < cuts.length; k += 2) {
      const left = cuts[k], right = cuts[k + 1];
      for (let u = Math.ceil(left / 14) * 14; u < right; u += 14) {
        const x = (u - centreX) * scale, z = (v - centreY) * scale;
        const distance = Math.abs(u - water);
        if (distance < 7) continue;
        const edge = u - left < 14 || right - u < 14;
        const shade = .55 + .21 * Math.cos(12 * x + z * 5) - .16 * Math.sin(11 * z - 6 * x);
        dot([x, relief(x, z), z], edge ? .92 : distance < 19 ? .26 : shade, 2.95);
      }
    }
  }

  // Illustrative damage sites. The pulses stay on the map, separate from
  // the enlarged symbol of a split house on the central leader.
  for (const [u, v] of [[279, 207], [411, 182], [585, 105], [735, 228],
    [606, 281], [697, 327], [553, 358], [828, 274]]) {
    const x = (u - centreX) * scale, z = (v - centreY) * scale;
    dot([x, relief(x, z) + .046, z], 1, 3.8, 2);
  }

  const z = (155 - centreY) * scale, y = relief(0, z) + .046;
  dot([0, y, z], 1, 4.8, 1);
  function mark(x: number, up: number, light: number, size: number) {
    dot([x, y + up * Math.cos(mapTilt), z - up * Math.sin(mapTilt)], light, size);
  }
  for (let h = .068; h < .208; h += .028) mark(0, h, .91, 2);
  // Two halves of the same gable, separated by a continuous fissure.
  // An explicit grid keeps the roof and windows open at small sizes.
  const house = [
    "        ###        ",
    "       ### ##      ",
    "      ###  ### ##  ",
    "     ###  #######  ",
    "    ###  ########  ",
    "   ######  ######  ",
    "  ######  ######## ",
    " ######  ##########",
    "######  ###########",
    "  #######  ######  ",
    "  ##  ##  ###  ##  ",
    "  ##  #  ####  ##  ",
    "  #####  ########  ",
    "  ####  #########  ",
    "  ###  ##########  ",
  ];
  house.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === " ") continue;
      const edge = j < 9 || j === 14 || i === 2 || i === 16;
      mark((i - 9) * .021, .503 - j * .019, edge ? 1 : .68, 2.95);
    }
  });
}
