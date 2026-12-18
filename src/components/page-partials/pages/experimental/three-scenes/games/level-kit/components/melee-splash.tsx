import { useLayoutEffect, useRef } from "react";
import type { MeleeSplash } from "../enemies/level-combat";

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const TAU = Math.PI * 2;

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
  for (let i = 0; i < 15; i++) {
    const angle = tilt + rand(-1.9, 1.9);
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const reach = rand(0.7, 2.7);
    const cx = rand(-0.48, 0.2), cy = rand(-0.85, 0.85);
    // A few heavy beads pool and run down from the main splash.
    if (i % 4 === 0) {
      const end = cy + rand(0.35, 1.25);
      g.fillStyle = "rgba(103, 0, 3, 0.72)";
      g.beginPath();
      g.moveTo(cx - 0.07, cy);
      g.quadraticCurveTo(cx, cy + 0.16, cx - 0.012, end);
      g.arc(cx + 0.01, end, 0.022, Math.PI, 0, true);
      g.quadraticCurveTo(cx + 0.01, cy + 0.16, cx + 0.08, cy);
      g.fill();
    }
    for (let j = 0; j < 42; j++) {
      const d = j === 0 ? 0 : reach * Math.random() ** 1.6;
      const spread = rand(-1, 1) * (0.13 + d * 0.16);
      const u = cx + d * dx - spread * dy, v = cy + d * dy + spread * dx;
      const r = j === 0 ? rand(0.06, 0.16) : 0.004 + 0.07 * Math.random() ** 4 / (1 + 3 * d);
      const length = r * rand(1, 1.6 + d);
      g.fillStyle = r > 0.035 ? "rgba(95, 0, 3, 0.8)" : "rgba(148, 1, 4, 0.78)";
      g.beginPath();
      g.ellipse(u, v, length, r, angle, 0, TAU);
      g.fill();
      if (r < 0.026) continue;
      g.beginPath();
      g.ellipse(u, v, length * 0.84, r * 0.83, angle, Math.PI - angle, TAU - angle);
      g.strokeStyle = "rgba(255, 125, 99, 0.26)";
      g.lineWidth = r * 0.12;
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
