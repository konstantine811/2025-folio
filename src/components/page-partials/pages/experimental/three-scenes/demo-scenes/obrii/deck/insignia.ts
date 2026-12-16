// The same horizon, orbit and navigation beacon on the HUD, glass and enamel.
// 48 × 36, in both the offline Skia bake and the browser.
export const horizon = [
  "M6 22C4 8 17 -2 30 3L26 7C18 5 10 11 10 20Z",
  "M39 14C42 28 28 39 15 33L19 29C27 31 35 24 35 16Z",
  "M0 30L36 10L32 16L4 31Z",
  "M44 5L41 11L10 28L14 22Z",
].join(" ");
export const beacon = "M36 1H43L39 7H32Z";

export function drawInsignia(
  c: CanvasRenderingContext2D, x: number, y: number, width: number,
  ink: string, accent: string, Path = Path2D,
) {
  c.save();
  c.translate(x, y);
  c.scale(width / 48, width / 48);
  c.fillStyle = ink;
  c.fill(new Path(horizon));
  c.fillStyle = accent;
  c.fill(new Path(beacon));
  c.restore();
}
