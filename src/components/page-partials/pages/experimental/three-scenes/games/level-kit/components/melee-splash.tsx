import { useLayoutEffect, useRef } from "react";
import type { MeleeSplash } from "../enemies/level-combat";

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const TAU = Math.PI * 2;

// Break up the edge of the large splashes. Thin films catch more red
// light at the rim than in the opaque centre.
function blot(g: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.scale(rand(1.1, 2.1), 1);
  const phase = rand(0, TAU);
  g.beginPath();
  for (let i = 0; i < 64; i++) {
    const a = i * TAU / 64;
    const d = r * (1 + 0.24 * Math.sin(a * 3 + phase) + 0.18 * Math.cos(a * 5)
      + 0.12 * Math.sin(a * 11 + phase) + rand(-0.08, 0.08));
    g.lineTo(d * Math.cos(a), d * Math.sin(a));
  }
  const rim = g.createRadialGradient(0, 0, 0, 0, 0, r * 1.28);
  rim.addColorStop(0, "rgba(66, 0, 1, 0.95)");
  rim.addColorStop(0.7, "rgba(111, 0, 0, 0.84)");
  rim.addColorStop(1, "rgba(177, 3, 5, 0.69)");
  g.fillStyle = rim;
  g.fill();
  g.restore();
}

/** Paint the wet lens once per impact. Keep the centre clear of large drops. */
function spray(g: CanvasRenderingContext2D, x: number, y: number, size: number, sign: number) {
  g.save();
  g.translate(x, y);
  g.scale(sign * size, size);
  const haze = g.createRadialGradient(0, 0, 0, 0, 0, 1.7);
  haze.addColorStop(0, "rgba(125, 0, 3, 0.53)");
  haze.addColorStop(1, "rgba(157, 0, 5, 0)");
  g.fillStyle = haze;
  g.fillRect(-1.7, -1.7, 3.4, 3.4);

  const tilt = rand(-0.7, 0.7);
  for (let i = 0; i < 17; i++) {
    const angle = tilt + rand(-1.9, 1.9);
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const reach = rand(0.7, 2.7);
    const cx = rand(-0.48, 0.23), cy = rand(-0.85, 0.85);
    // A few heavy beads pool and run down from the main splash.
    if (i < 2) {
      const end = cy + rand(0.42, 1.1), drift = rand(-0.065, 0.065);
      g.fillStyle = "rgba(103, 0, 3, 0.72)";
      g.beginPath();
      g.moveTo(cx - 0.06, cy);
      g.bezierCurveTo(cx + 0.015, cy + 0.15, cx + drift - 0.03, end - 0.16, cx - 0.013, end);
      g.arc(cx + 0.009, end, 0.022, Math.PI, 0, true);
      g.bezierCurveTo(cx + drift, end - 0.16, cx + 0.036, cy + 0.15, cx + 0.07, cy);
      g.fill();
    }
    blot(g, cx, cy, rand(0.046, 0.146), angle);
    for (let j = 0; j < 48; j++) {
      const d = reach * Math.random() ** 1.5;
      const spread = rand(-1, 1) * (0.12 + d * 0.15);
      const u = cx + d * dx - spread * dy, v = cy + d * dy + spread * dx;
      const r = 0.004 + 0.062 * Math.random() ** 4 / (1 + 2 * d);
      const length = r * rand(1, j % 8 ? 1.65 + d : 5);
      g.fillStyle = r > 0.035 ? "rgba(95, 0, 3, 0.8)" : "rgba(148, 1, 4, 0.78)";
      g.beginPath();
      g.ellipse(u, v, length, r, angle, 0, TAU);
      g.fill();
      if (r < 0.026) continue;
      g.beginPath();
      g.ellipse(u, v, length * 0.84, r * 0.83, angle, 3.6 - angle, 4.3 - angle);
      g.strokeStyle = "rgba(255, 125, 99, 0.37)";
      g.lineWidth = r * 0.18;
      g.stroke();
    }
  }
  g.restore();
}

export function BloodOnScreen({ splash }: { splash: MeleeSplash }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext("2d");
    if (!g) return;
    const ratio = Math.min(1.5, 1600 / canvas.clientWidth, 1000 / canvas.clientHeight);
    const w = canvas.width = Math.round(canvas.clientWidth * ratio);
    const h = canvas.height = Math.round(canvas.clientHeight * ratio);
    const side = Math.abs(splash.side) > 0.14 ? Math.sign(splash.side) : Math.random() < 0.5 ? -1 : 1;
    const size = Math.min(w * 0.116, h * 0.2) * (splash.heavy ? 1.18 : 1);
    const edge = (s: number) => w * (0.5 + s * rand(0.365, 0.465));
    spray(g, edge(side), h * rand(0.26, 0.66), size, -side);
    spray(g, edge(-side), h * rand(0.35, 0.86), size * (splash.heavy ? 0.88 : 0.52), side);
    spray(g, w * rand(0.22, 0.78), h * rand(0.91, 1), size * 0.56, side);
    const clear = g.createRadialGradient(w / 2, h / 2, size * 0.55, w / 2, h / 2, size * 1.7);
    clear.addColorStop(0, "black");
    clear.addColorStop(1, "transparent");
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = clear;
    g.fillRect(0, 0, w, h);
    const animation = canvas.animate([
      { opacity: 0.85, transform: "scale(0.93)", offset: 0 },
      { opacity: 1, transform: "scale(1.02)", offset: 0.045 },
      { opacity: 0.88, transform: "scale(1.02) translateY(0.5%)", offset: 0.27 },
      { opacity: 0, transform: "scale(1.02) translateY(3%)" },
    ], { duration: splash.heavy ? 1800 : 1350, fill: "forwards" });
    return () => animation.cancel();
  }, [splash]);
  return <canvas ref={ref} aria-hidden className="absolute inset-0 size-full" />;
}
