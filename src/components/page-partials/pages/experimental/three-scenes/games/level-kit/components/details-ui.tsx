import { useRef, useState, type ReactNode } from "react";

/** Shared Unreal-style Details widgets (Details + World Settings panels). */

const fmt = (v: number) => String(Math.round(v * 1000) / 1000);

/**
 * Unreal-style number field: drag the colored label left/right to scrub,
 * click into the field to type. One scrub = one undo step.
 */
export function ScrubField({
  label,
  labelClass,
  value,
  step,
  onChange,
}: {
  label: string;
  labelClass: string;
  value: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const scrub = useRef<{ start: number; acc: number } | null>(null);

  const commitDraft = () => {
    if (draft === null) return;
    const next = Number(draft.replace(",", ".").trim());
    if (Number.isFinite(next)) onChange(next);
    setDraft(null);
  };

  return (
    <div className="flex min-w-0 flex-1 items-stretch overflow-hidden rounded bg-input/30 ring-primary/60 focus-within:ring-1">
      <span
        className={`flex w-4 shrink-0 cursor-ew-resize items-center justify-center text-[9px] font-bold text-white ${labelClass}`}
        onPointerDown={(e) => {
          e.preventDefault();
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          scrub.current = { start: value, acc: 0 };
        }}
        onPointerMove={(e) => {
          if (!scrub.current) return;
          scrub.current.acc += e.movementX * (e.shiftKey ? 0.1 : 1);
          onChange(scrub.current.start + Math.round(scrub.current.acc) * step);
        }}
        onPointerUp={() => (scrub.current = null)}
      >
        {label}
      </span>
      <input
        className="min-w-0 flex-1 bg-transparent px-1 py-0.5 text-[11px] tabular-nums outline-none"
        value={draft ?? fmt(value)}
        onFocus={(e) => {
          setDraft(fmt(value));
          requestAnimationFrame(() => e.target.select());
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const dir = e.key === "ArrowUp" ? 1 : -1;
            onChange(value + dir * step * (e.shiftKey ? 10 : 1));
            setDraft(null);
          }
        }}
      />
    </div>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-[3px]">
      <span className="w-16 shrink-0 text-[11px] text-muted-foreground">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-1">{children}</div>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b border-border/20 px-3 py-2">
      <p className="mb-1 text-[10px] font-mono tracking-[0.15em] text-muted-foreground uppercase">{title}</p>
      {children}
    </section>
  );
}

/** Color swatch + hex, one undo step per drag (coalesced by the caller's key). */
export function ColorField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <>
      <input
        type="color"
        className="h-6 w-10 cursor-pointer rounded border-0 bg-transparent"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="font-mono text-[10px] text-muted-foreground">{value}</span>
    </>
  );
}
