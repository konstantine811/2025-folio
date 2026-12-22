import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { aspect, capacity, drawCloud, stride, type Motion, type PlotShape } from "./plot-cloud";
import type { createPlotGPU } from "./plot-gpu";

type Renderer = Awaited<ReturnType<typeof createPlotGPU>>;

// Cache the small lit spheres for the idle frame and the Canvas 2D fallback.
const tile = 24;
function createBeads() {
  const atlas = document.createElement("canvas");
  atlas.width = tile * 32;
  atlas.height = tile * 8;
  const ctx = atlas.getContext("2d")!;
  for (let j = 0; j < 8; j++) {
    for (let i = 0; i < 32; i++) {
      const x = (i + .5) * tile, y = (j + .5) * tile;
      const gradient = ctx.createRadialGradient(x - 3, y - 4, 0, x, y, 11);
      const light = i / 31, blue = j / 7;
      const color = (v: number) => {
        const s = v * light;
        return `rgb(${250 * s * (1 - blue * .84)},${252 * s * (1 - blue * .5)},${255 * s})`;
      };
      gradient.addColorStop(0, color(1.3));
      gradient.addColorStop(.45, color(.88));
      gradient.addColorStop(.84, color(.36));
      gradient.addColorStop(1, color(.12));
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  return atlas;
}

let beads: HTMLCanvasElement | undefined;
function drawBeads(ctx: CanvasRenderingContext2D, points: Float32Array, count: number) {
  beads ??= createBeads();
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  for (let i = 0; i < count * stride; i += stride) {
    const x = (1 + points[i] / aspect) * width / 2;
    const y = (1 - points[i + 1]) * height / 2;
    const r = points[i + 2] * height / 2;
    const light = Math.round(points[i + 3] * 31);
    const blue = Math.round(points[i + 4] * 7);
    ctx.drawImage(beads, light * tile, blue * tile, tile, tile, x - r, y - r, 2 * r, 2 * r);
  }
}

// The idle frames and the non-WebGPU path use the same coordinates as the shader.
function drawLayers2D(ctx: CanvasRenderingContext2D, points: Float32Array, count: number) {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < count * stride; i += stride) {
    const x = (1 + points[i] / aspect) * width / 2;
    const y = (1 - points[i + 1]) * height / 2;
    const r = points[i + 2] * height / 2;
    const blue = points[i + 4];
    ctx.fillStyle = blue > .55 ? "#3479ff" : blue > .18 ? "#8db5ff" : "#dce2ee";
    ctx.globalAlpha = points[i + 3];
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

export function TerminalStats({ plots }: { plots: boolean }) {
  const { t } = useTranslation();
  const plotList = useTerminalPlots(plots);
  return (
    <dl ref={plotList}>
      <div><dt>{t("portfolio.tour.fields")}</dt><dd>{plots && <TerminalPlot shape="terrain" />}8 000+</dd></div>
      <div><dt>{t("portfolio.tour.sites")}</dt><dd>{plots && <TerminalPlot shape="globe" />}2 000+</dd></div>
      <div><dt>{t("portfolio.tour.engine")}</dt><dd>{plots && <TerminalPlot shape="cube" />}3D</dd></div>
    </dl>
  );
}

function TerminalPlot({ shape }: { shape: PlotShape }) {
  return <span className="terminal-plot" data-shape={shape} aria-hidden><canvas /></span>;
}

function useTerminalPlots(enabled: boolean) {
  const list = useRef<HTMLDListElement>(null);
  useEffect(() => {
    if (!enabled || !list.current) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const points = new Float32Array(capacity * stride);
    let gpu: Renderer;
    let requested = false;
    let disposed = false;
    let frame = 0;
    let previous = 0;
    let active: HTMLElement | null = null;
    const events = new AbortController();
    const { signal } = events;

    function stopGPU() {
      gpu?.dispose();
      gpu = undefined;
    }
    function prepareGPU() {
      if (!navigator.gpu || requested) return;
      requested = true;
      void import("./plot-gpu").then(({ createPlotGPU }) => createPlotGPU(stopGPU))
        .then(renderer => {
          if (disposed) renderer?.dispose();
          else gpu = renderer;
        }).catch(stopGPU);
    }

    function wake() {
      if (!frame && !disposed) frame = requestAnimationFrame(tick);
    }
    const plots = Array.from(list.current.querySelectorAll<HTMLElement>(".terminal-plot")).map(host => {
      const row = host.closest("div")!;
      const canvas = host.querySelector("canvas")!;
      const ctx = canvas.getContext("2d")!;
      const motion: Motion = { time: 0, rotation: 0, x: 0, y: 0, hover: 0, pulse: 0 };
      const plot = { host, canvas, ctx, motion, x: 0, y: 0, dirty: true, visible: false };
      const move = (e: PointerEvent) => {
        if (reduce.matches || !plot.visible) return;
        const rect = canvas.getBoundingClientRect();
        plot.x = ((e.clientX - rect.left) / rect.width * 2 - 1) * aspect;
        plot.y = Math.max(-1, Math.min(1, 1 - (e.clientY - rect.top) / rect.height * 2));
        if (active !== host) {
          active = host;
          prepareGPU();
        }
        wake();
      };
      const leave = () => {
        if (active === host) active = null;
        wake();
      };
      row.addEventListener("pointerenter", move, { signal });
      row.addEventListener("pointermove", move, { signal });
      row.addEventListener("pointerleave", leave, { signal });
      row.addEventListener("pointercancel", leave, { signal });
      row.addEventListener("pointerdown", e => {
        if (e.button !== 0 || reduce.matches) return;
        move(e);
        motion.pulse = .001;
      }, { signal });
      return plot;
    });

    function tick(now: number) {
      if (now - previous < 30 && !reduce.matches) {
        frame = requestAnimationFrame(tick);
        return;
      }
      frame = 0;
      const dt = Math.min(.06, (now - previous) / 1000);
      previous = now;
      if (reduce.matches) active = null;
      if (gpu && gpu.canvas.parentNode !== active) gpu.canvas.remove();
      for (const plot of plots) {
        if (!plot.visible) continue;
        const { host, ctx, motion: m, canvas } = plot;
        const over = host === active;
        if (!over && !m.hover && !m.pulse && !plot.dirty) continue;
        plot.dirty = false;
        const follow = 1 - Math.exp(-dt * 10);
        m.hover += ((over ? 1 : 0) - m.hover) * follow;
        m.x += (plot.x - m.x) * follow;
        m.y += (plot.y - m.y) * follow;
        m.time += dt;
        // Return by the shortest arc even after a long hover.
        if (over) m.rotation = (m.rotation + dt * .65) % (2 * Math.PI);
        else m.rotation = Math.atan2(Math.sin(m.rotation), Math.cos(m.rotation)) * (1 - follow);
        if (m.pulse) m.pulse += dt / .85;
        if (m.pulse >= 1 || reduce.matches) m.pulse = 0;
        if (!over && (m.hover < .005 || reduce.matches)) {
          m.hover = 0;
          m.time = 0;
          m.rotation = 0;
        }
        const shape = host.dataset.shape as PlotShape;
        const count = drawCloud(shape, m, points);
        if (over && gpu) {
          if (gpu.canvas.width !== canvas.width || gpu.canvas.height !== canvas.height) {
            gpu.canvas.width = canvas.width;
            gpu.canvas.height = canvas.height;
          }
          if (gpu.canvas.parentNode !== host) host.append(gpu.canvas);
          try {
            gpu.draw(points, count, shape);
          } catch {
            stopGPU();
          }
        }
        if (!over || !gpu) {
          if (shape !== "cube") drawBeads(ctx, points, count);
          else drawLayers2D(ctx, points, count);
        }
        if (over || m.hover || m.pulse) wake();
      }
    }

    const observer = new ResizeObserver(entries => {
      for (const { target, contentRect } of entries) {
        const plot = plots.find(p => p.host === target)!;
        plot.visible = contentRect.width > 0;
        if (!plot.visible && active === target) active = null;
        if (plot.visible) {
          // Supersample the subpixel dots, including on standard-density displays.
          const ratio = 2;
          plot.canvas.width = Math.round(contentRect.width * ratio);
          plot.canvas.height = Math.round(contentRect.height * ratio);
          plot.dirty = true;
        }
      }
      wake();
    });
    for (const plot of plots) observer.observe(plot.host);
    reduce.addEventListener("change", wake, { signal });
    return () => {
      disposed = true;
      events.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
      stopGPU();
    };
  }, [enabled]);
  return list;
}
