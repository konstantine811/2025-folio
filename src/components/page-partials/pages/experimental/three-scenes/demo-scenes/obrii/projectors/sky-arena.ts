type Position = [number, number, number];
type Dot = (point: Position, light: number, size: number, role?: number) => void;
type Row = (start: Position, end: Position, light: number, size?: number) => void;
const floor = -.055;
const tau = Math.PI * 2;

export function arenaPoints(dot: Dot, row: Row) {
  function ledge(x: number, z: number, y: number, w: number, d: number, light: number, size = 3) {
    const corners: Position[] = [[x - w, y, z - d], [x + w, y, z - d], [x + w, y, z + d], [x - w, y, z + d]];
    corners.forEach((p, i) => row(p, corners[(i + 1) % 4], light, size));
  }
  function pillar(x: number, z: number, bottom: number, top: number, r: number) {
    ledge(x, z, top, r, r, .87, 2.8);
    for (const dx of [-r, r]) for (const dz of [-r, r]) {
      row([x + dx, bottom, z + dz], [x + dx, top, z + dz], dx < 0 ? .69 : .4, 3.2);
    }
  }

  // Cantilevered stone courses and buttresses taper into the void.
  ledge(0, -.15, floor, .38, .38, .87);
  for (const [y, w, light] of [[-.1,.38,.46], [-.142,.356,.66], [-.213,.345,.35], [-.31,.32,.27]]) {
    row([-w, y, -.15 - w], [-w, y, -.15 + w], light, 3.2);
    row([-w, y, -.15 + w], [w, y, -.15 + w], light, 3.2);
  }
  for (let i = 0; i <= 6; i++) {
    const u = (i - 3) / 3;
    const end = -.35 - .105 * Math.abs(Math.cos(i * 1.8));
    row([-.38, floor, -.15 + u * .38], [-.297, end, -.15 + u * .297], .48, 3.2);
    if (i) row([u * .38, floor, .23], [u * .297, end, .147], .39, 3.2);
  }

  // Recessed masonry between the projecting ribs.
  for (let j = 0; j < 7; j++) {
    const y = -.173 - j * .035, w = .34 - j * .006;
    for (let i = 0; i < 19; i++) {
      const u = (i - 9) * w / 10;
      const shade = (.38 - j * .03) * (i % 3 === 0 ? 1.3 : .76);
      dot([-w, y, -.15 + u], shade, 3.65);
      dot([u, y, w - .15], shade * .8, 3.65);
    }
  }

  // Leave the central paving clear behind the duellist.
  ledge(0, -.105, floor, .191, .191, .54, 2.55);
  for (let i = 0; i < 42; i++) {
    const a = i * tau / 42;
    dot([.152 * Math.cos(a), floor, -.105 + .152 * Math.sin(a)], i % 7 ? .45 : .96, 2.6);
  }
  for (const s of [-1, 1]) {
    const x = s * .368;
    for (const y of [floor + .045, floor + .09]) row([x, y, -.52], [x, y, .19], .55);
    for (let i = 0; i < 6; i++) {
      const z = -.505 + i * .138;
      if (i % 3) row([x, floor, z], [x, .04, z], .61);
      else pillar(x, z, floor, .085, .028);
    }
    row([x, .036, -.52], [0, .036, -.52], .6);
    row([x, .026, .202], [s * .157, .026, .202], .73);
    // Steps down to the narrow bridge, with raised rails along both sides.
    const edge = s * .135;
    row([edge, -.117, .285], [edge, -.117, .625], .93);
    row([edge, -.183, .285], [edge, -.183, .625], .5);
    row([edge, -.05, .31], [edge, -.05, .625], .74);
    for (let j = 0; j <= 3; j++) {
      const z = .312 + j * .104;
      row([edge, -.183, z], [edge, -.035, z], .69);
    }
    row([edge, -.161, .44], [edge, -.299, .151], .55);
  }
  for (let i = 0; i < 4; i++) {
    const y = floor - i * .02, z = .222 + i * .023;
    row([-.137, y, z], [.137, y, z], .9);
  }
  for (let i = 0; i < 6; i++) {
    const z = .322 + .06 * i;
    row([-.135, -.117, z], [.135, -.117, z], i === 5 ? .9 : .36, 2.7);
  }

  // Raised effigy of a winged sentinel at the far end of the platform.
  const centre = -.172, rear = -.424;
  pillar(centre, rear, floor, .054, .089);
  ledge(centre, rear, .068, .099, .099, .82);
  const statue = (u: number, y: number, d = 0): Position =>
    [centre + (u - d) * .707, y, rear + (u + d) * .707];
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      row(statue(s * (.014 + .018 * i), .077), statue(s * .022, .257, .01), .42 + i * .12, 2.65);
      const x = .105 + .022 * i;
      row(statue(s * .044, .211 + .017 * i), statue(s * x, .275 + .034 * i, -.032), .64, 2.75);
      row(statue(s * x, .275 + .034 * i, -.032), statue(s * (x - .007), .225 + .032 * i), .86, 2.45);
    }
    row(statue(s * .02, .208), statue(s * .023, .318), .91, 4.4);
    dot(statue(s * .013, .333), .84, 4.6);
    row(statue(s * .038, .228), statue(s * .061, .292), .83, 4.4);
    row(statue(s * .061, .292), statue(0, .248, .048), .92, 3.4);
    row(statue(s * .026, .335), statue(s * .042, .386), .88, 2.3);
  }
  row(statue(0, .2), statue(0, .351), .74, 5);
  dot(statue(0, .35), 1, 4.7);
  row(statue(0, .256, .059), statue(0, .093, .059), 1, 2.4);
  row(statue(-.045, .227, .058), statue(.045, .227, .058), .96, 2.4);

  // A wide stance, a swept cloak and a raised blade in the facing plane.
  const hero = (u: number, y: number, d = 0): Position =>
    [-.024 + (u - d) * .707, floor + y, -.125 + (u + d) * .707];
  for (const s of [-1, 1]) {
    const knee = hero(s * .072, .072, s * .015);
    row(hero(s * .106, .009), knee, .98, 4.2);
    dot(knee, 1, 4.8);
    row(knee, hero(0, .12), .93, 4.7);
    row(hero(s * .064, .06), hero(0, .104), .78, 3.5);
    row(hero(s * .096, .009), hero(s * .135, .009), .96, 3.65);
    row(hero(s * .014, .118), hero(s * .02, .213), .92, 4.2);
    dot(hero(s * .013, .244), 1, 4.7);
    row(hero(s * .026, .114), hero(s * .045, .196), .98, 4.5);
    dot(hero(s * .045, .196), 1, 5);
  }
  row(hero(0, .104), hero(0, .242), 1, 5);
  dot(hero(0, .261), 1, 4.7);
  for (let i = 0; i < 5; i++) {
    row(hero(-.03, .194, -.018), hero(-.162 + .019 * i, .114 - .012 * i, -.038), .68, 2.6);
  }
  row(hero(-.042, .19), hero(-.096, .149, .024), .98, 3.8);
  row(hero(.04, .19), hero(.112, .168, .025), 1, 4.1);
  for (let i = 0; i <= 12; i++) {
    dot(hero(.092 + i * .012, .146 + i * .018, .025), 1, i === 12 ? 2.4 : 3.4, 3);
  }
  row(hero(.093, .208, .025), hero(.155, .164, .025), 1, 2.55);

  // The shader recycles each group of coals independently above its brazier.
  for (const s of [-1, 1]) {
    const x = s * .155;
    pillar(x, .283, -.126, .068, .037);
    ledge(x, .283, .086, .048, .048, .96);
    for (let i = 0; i < 36; i++) {
      dot([x, .09, .283], 1, 3.45, i < 30 ? 1 : 2);
    }
  }
}
