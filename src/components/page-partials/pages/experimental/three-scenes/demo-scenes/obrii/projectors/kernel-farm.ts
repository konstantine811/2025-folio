type Position = [number, number, number];
type Dot = (point: Position, light: number, size: number) => void;
type Row = (start: Position, end: Position, light: number, size?: number) => void;

const ground = -.245;
const tau = 2 * Math.PI;

// The projector faces the camera. Give the front and right faces the detail
// budget, keeping empty space behind the windows and between the furrows.
export function farmPoints(dot: Dot, row: Row) {
  // Section through the plot, with a lane leading up to the open doors.
  const corners = [[-.5, .47], [.5, .47], [.5, -.47], [-.5, -.47]];
  for (const [i, [x, z]] of corners.entries()) {
    const [u, v] = corners[(i + 1) % 4];
    row([x, ground, z], [u, ground, v], i < 2 ? .85 : .42, 3);
    row([x, ground, z], [x, ground - .068, z], .68, 3);
    if (i < 2) row([x, ground - .068, z], [u, ground - .068, v], .54, 2.9);
  }
  for (const x of [.028, .182]) row([x, ground, .04], [x, ground, .47], .64, 2.4);

  // Gambrel roof, ridge cap, eaves and the ribs of the near slope.
  const front = .036, back = -.396, centre = .105;
  const profile = [[-.15, .006], [-.045, .162], [centre, .241], [.255, .162], [.36, .006]];
  for (const [i, [x, y]] of profile.entries()) {
    if (i >= 2) row([x, y, front], [x, y, back], .94, 3);
    if (!i) continue;
    const [u, v] = profile[i - 1];
    row([u, v, front], [x, y, front], 1, 3.6);
    if (i < 3) continue;
    for (let j = 1; j <= 14; j++) {
      const z = front + (back - front) * j / 14;
      row([u, v, z], [x, y, z], j === 14 ? .93 : i === 3 ? .69 : .46, 3.35);
    }
  }

  // Siding, loft window and cross-braced sliding doors.
  for (let i = -7; i <= 7; i++) {
    const x = centre + .03 * i;
    const top = .21 - .016 * Math.abs(i) - .028 * Math.max(0, Math.abs(i) - 5);
    for (let y = .011; y < top; y += .026) {
      if (Math.abs(i) <= 2 && y > .047 && y < .172) continue;
      dot([x, y, .012], .48, 3.1);
    }
  }
  for (const s of [-1, 1]) {
    const outer = centre + s * .22, inner = centre + s * .084;
    const jamb = centre + s * .047;
    row([jamb, .055, .027], [jamb, .157, .027], 1, 3);
    row([outer, ground, front], [outer, .006, front], .98, 3.2);
    row([inner, ground, front], [inner, -.026, front], 1, 3);
    row([outer, ground, front], [inner, -.026, front], .96, 2.65);
    row([inner, ground, front], [outer, -.026, front], .96, 2.65);
    row([outer, ground, front], [inner, ground, front], .88);
  }
  for (const y of [.055, .157]) row([.058, y, .027], [.152, y, .027], 1, 3);
  row([-.125, -.018, front], [.335, -.018, front], 1, 3.65);
  for (const y of [ground, -.01]) row([.325, y, front], [.325, y, back], .86);
  for (let j = 1; j <= 14; j++) {
    const z = front - .03 * j;
    row([.325, ground, z], [.325, -.012, z], j % 7 ? .4 : .9, 3.3);
  }

  // Ribbed grain silo with raised hoops, a domed cap and vent.
  function ring(y: number, radius: number, light: number, size: number) {
    const count = Math.ceil(tau * radius / (.008 * size));
    for (let i = 0; i < count; i++) {
      const a = i * tau / count;
      const face = Math.sin(a + .52);
      if (face < -.18 && y < .31) continue;
      dot([-.362 + radius * Math.cos(a), y, -.142 + radius * Math.sin(a)],
        light * (.78 + .22 * Math.sin(a - .19)), size);
    }
  }
  for (let j = 0; j < 20; j++) {
    if (j % 10 === 0) ring(ground + j * .027, .118, 1, 3.45);
    else ring(ground + j * .027, .111, .74, 3.14);
  }
  for (let j = 0; j <= 6; j++) {
    const a = j * Math.PI / 12;
    ring(.295 + .105 * Math.sin(a), .12 * Math.cos(a), j ? .88 : 1, 3.25);
  }
  dot([-.362, .421, -.142], 1, 4.1);

  // Each ear of wheat is a shaded stem and a bright kernel.
  for (const x of [-.34, -.256, -.172, -.088, .253, .341, .429]) {
    for (let i = 0; i < 10; i++) {
      const z = .108 + .035 * i;
      const y = ground + .087 + .013 * Math.sin(i * 2.1 + x * 31);
      dot([x, ground + .023, z], .37, 3.4);
      dot([x, y - .025, z], .72, 3.55);
      dot([x + .009, y, z], 1, 3.75);
      dot([x - .015, y - .007, z + .009], .78, 3.1);
    }
  }
  for (const [x, z, r] of [[-.426, .327, .081], [-.433, .048, .058], [.418, -.031, .084], [.42, -.391, .062]]) {
    const y = ground + 2.12 * r;
    row([x, ground, z], [x, y, z], .8, 3.65);
    for (let i = 0; i < 78; i++) {
      const h = (i + .5) / 39 - 1, radius = r * Math.sqrt(1 - h * h);
      const a = i * 2.399963;
      if (Math.sin(a + .52) + h * .48 < -.24) continue;
      dot([x + radius * Math.cos(a), y + r * h, z + radius * Math.sin(a)], .67 + .29 * h, r * 47);
    }
  }
}
