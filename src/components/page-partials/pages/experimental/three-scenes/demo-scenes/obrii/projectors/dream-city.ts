type Position = [number, number, number];
type Dot = (point: Position, light: number, size: number, role?: number) => void;
type Row = (start: Position, end: Position, light: number, size?: number) => void;
const street = -.265;

// The streets leave sightlines through the blocks from the tour camera.
// Each storey is one row of windows. Only the two visible walls need samples.
export function cityPoints(dot: Dot, row: Row) {
  function block(x: number, z: number, width: number, depth: number, floors: number, pin = false) {
    const l = x - width / 2, r = x + width / 2, front = z + depth / 2;
    const top = street + floors * .035;
    const cols = Math.round(width / .031), bays = Math.round(depth / .031);
    for (let j = 0; j < floors; j++) {
      const y = street + .035 * j;
      const level = .76 + .24 * j / floors;
      for (let i = 0; i <= cols; i++) {
        const edge = i === 0 || i === cols;
        const lit = (i * 3 + j * 7 + floors) % 11 < 3;
        dot([l + i * width / cols, y, front], edge ? .89 : level * (lit ? .97 : .54), edge ? 3.6 : 3.25);
      }
      for (let i = 1; i <= bays; i++) {
        const lit = (j * 3 + i * 7 + floors) % 13 < 2;
        dot([r, y, front - i * depth / bays], i === bays ? .68 : level * (lit ? .78 : .3), 3.3);
      }
    }
    // Bright parapets around a much quieter roof plane.
    for (let j = 0; j <= bays; j++) for (let i = 0; i <= cols; i++) {
      const edge = !i || !j || i === cols || j === bays;
      dot([l + i * width / cols, top, front - j * depth / bays], edge ? .96 : .52, edge ? 3.7 : 3.1);
    }
    if (pin) dot([x, top + .086, z], 1, 4, 1);
  }

  // Central towers, followed by the shorter buildings across each avenue.
  block(-.035, -.046, .154, .149, 18, true);
  block(.105, -.062, .08, .123, 10);
  block(-.064, .082, .103, .075, 6);
  block(.081, .083, .096, .074, 3);
  block(-.405, -.318, .134, .124, 6);
  block(-.062, -.355, .147, .139, 6);
  block(.111, -.363, .105, .169, 10);
  block(.388, -.351, .146, .129, 8, true);
  block(-.38, .035, .152, .184, 8, true);
  block(.353, .014, .118, .153, 6);
  block(-.363, .32, .167, .095, 3);
  block(-.064, .371, .159, .135, 2);
  block(.089, .364, .076, .103, 4);
  block(.371, .372, .151, .137, 4);

  for (const s of [-1, 1]) {
    row([s * .515, street, -.49], [s * .515, street, .49], .69, 2.7);
    row([-.515, street, s * .49], [.515, street, s * .49], .69, 2.7);
    // Broken centre lines leave the intersections clear.
    for (let i = -12; i <= 12; i++) {
      if (Math.abs(Math.abs(i) - 5) <= 1) continue;
      dot([i * .04, street, s * .185], .52, 2.3);
      dot([s * .198, street, i * .039], .52, 2.3);
    }
    // A pair of short vehicle lights on each street. The role encodes
    // the axis, leaving the position attribute free to seed the trip.
    for (const start of [-.38, .06]) for (let k = 0; k < 3; k++) {
      dot([start + k * .017, street + .015, s * .185], 1, 4, 2);
      dot([s * .198, street + .015, start + k * .017], 1, 4, 3);
    }
  }
  for (const [x, z] of [[-.463, .179], [-.464, -.158], [-.304, .439], [.155, .42],
    [.453, .223], [.448, -.13], [-.234, -.43], [.276, -.452]]) {
    row([x, street, z], [x, street + .072, z], .6, 2.7);
    dot([x, street + .124, z], .96, 4.9);
    for (let i = 0; i < 7; i++) {
      const a = i * 2 * Math.PI / 7;
      dot([x + .029 * Math.cos(a), street + .096, z + .029 * Math.sin(a)], .75, 4.35);
    }
  }
}
