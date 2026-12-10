import { Lock, Unlock } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { MathUtils } from "three";
import type { LevelObject, LevelPhysics, Vec3 } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { TYPE_ICON } from "./level-scene-outliner";

const AXIS = [
  { key: "X", color: "bg-red-500" },
  { key: "Y", color: "bg-green-500" },
  { key: "Z", color: "bg-blue-500" },
] as const;

const fmt = (v: number) => String(Math.round(v * 1000) / 1000);

/**
 * Unreal-style number field: drag the colored label left/right to scrub,
 * click into the field to type. One scrub = one undo step.
 */
function ScrubField({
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
    <div className="flex min-w-0 flex-1 items-stretch overflow-hidden rounded bg-black/35 ring-sky-500/60 focus-within:ring-1">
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

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-[3px]">
      <span className="w-16 shrink-0 text-[11px] text-white/60">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-1">{children}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b border-white/10 px-3 py-2">
      <p className="mb-1 text-[10px] font-semibold tracking-wide text-white/45 uppercase">{title}</p>
      {children}
    </section>
  );
}

function Vec3Row({
  label,
  value,
  step,
  toDisplay = (v) => v,
  fromDisplay = (v) => v,
  onChange,
  extra,
}: {
  label: string;
  value: Vec3;
  step: number;
  toDisplay?: (v: number) => number;
  fromDisplay?: (v: number) => number;
  onChange: (axis: number, value: number) => void;
  extra?: ReactNode;
}) {
  return (
    <Row label={label}>
      {AXIS.map((axis, i) => (
        <ScrubField
          key={axis.key}
          label={axis.key}
          labelClass={axis.color}
          value={toDisplay(value[i])}
          step={step}
          onChange={(v) => onChange(i, fromDisplay(v))}
        />
      ))}
      {extra}
    </Row>
  );
}

function SingleDetails({ object }: { object: LevelObject }) {
  const patchObject = useLevelEditorStore((s) => s.patchObject);
  const [scaleLocked, setScaleLocked] = useState(false);
  const key = (field: string) => `${object.id}:${field}`;

  const setAxis = (field: "position" | "rotation" | "scale", axis: number, v: number) => {
    const next = [...object[field]] as Vec3;
    if (field === "scale") {
      v = Math.max(0.01, v);
      if (scaleLocked) {
        const ratio = v / (object.scale[axis] || 1);
        next.forEach((s, i) => (next[i] = Math.max(0.01, s * ratio)));
      }
    }
    next[axis] = v;
    patchObject(object.id, { [field]: next }, key(field));
  };

  const isMarker = object.type === "playerStart" || object.type === "pointLight";

  return (
    <>
      <Section title="Об'єкт">
        <div className="flex items-center gap-2">
          <span className="text-base" style={{ color: object.color ?? "#94a3b8" }}>
            {TYPE_ICON[object.type]}
          </span>
          <input
            className="min-w-0 flex-1 rounded bg-black/35 px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-sky-500/60"
            value={object.name ?? ""}
            placeholder={object.type}
            onChange={(e) => patchObject(object.id, { name: e.target.value }, key("name"))}
          />
        </div>
      </Section>

      <Section title="Transform">
        <Vec3Row
          label="Location"
          value={object.position}
          step={0.05}
          onChange={(axis, v) => setAxis("position", axis, v)}
        />
        <Vec3Row
          label="Rotation"
          value={object.rotation}
          step={1}
          toDisplay={(r) => Math.round(MathUtils.radToDeg(r) * 100) / 100}
          fromDisplay={(d) => MathUtils.degToRad(d)}
          onChange={(axis, v) => setAxis("rotation", axis, v)}
        />
        {!isMarker && (
          <Vec3Row
            label="Scale"
            value={object.scale}
            step={0.05}
            onChange={(axis, v) => setAxis("scale", axis, v)}
            extra={
              <button
                type="button"
                title="Пропорційний масштаб"
                className={`shrink-0 rounded p-1 ${scaleLocked ? "text-sky-300" : "text-white/40 hover:text-white"}`}
                onClick={() => setScaleLocked((v) => !v)}
              >
                {scaleLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
              </button>
            }
          />
        )}
      </Section>

      {object.type !== "playerStart" && (
        <Section title={object.type === "pointLight" ? "Light" : "Rendering"}>
          {object.type !== "glb" && (
            <Row label="Color">
              <input
                type="color"
                className="h-6 w-10 cursor-pointer rounded border-0 bg-transparent"
                value={object.color ?? "#ffffff"}
                onChange={(e) => patchObject(object.id, { color: e.target.value }, key("color"))}
              />
              <span className="font-mono text-[10px] text-white/50">{object.color}</span>
            </Row>
          )}
          {object.type === "pointLight" && (
            <>
              <Row label="Intensity">
                <ScrubField
                  label="⚡"
                  labelClass="bg-amber-500"
                  value={object.intensity ?? 8}
                  step={0.25}
                  onChange={(v) => patchObject(object.id, { intensity: Math.max(0, v) }, key("intensity"))}
                />
              </Row>
              <Row label="Radius">
                <ScrubField
                  label="r"
                  labelClass="bg-amber-700"
                  value={object.distance ?? 12}
                  step={0.25}
                  onChange={(v) => patchObject(object.id, { distance: Math.max(0.5, v) }, key("distance"))}
                />
              </Row>
            </>
          )}
          {object.type === "stairs" && (
            <Row label="Steps">
              <ScrubField
                label="#"
                labelClass="bg-orange-600"
                value={object.steps ?? 8}
                step={1}
                onChange={(v) =>
                  patchObject(object.id, { steps: Math.max(2, Math.min(40, Math.round(v))) }, key("steps"))
                }
              />
            </Row>
          )}
          {object.type === "glb" && (
            <p className="truncate font-mono text-[10px] text-white/45" title={object.asset}>
              {object.asset}
            </p>
          )}
        </Section>
      )}

      {!isMarker && (
        <Section title="Physics">
          <PhysicsPicker
            value={object.physics}
            onChange={(physics) => patchObject(object.id, { physics })}
          />
        </Section>
      )}
    </>
  );
}

function PhysicsPicker({ value, onChange }: { value: LevelPhysics; onChange: (v: LevelPhysics) => void }) {
  const options: [LevelPhysics, string][] = [
    ["static", "Static"],
    ["dynamic", "Simulate"],
    ["none", "No collision"],
  ];
  return (
    <div className="flex gap-1">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`flex-1 rounded px-2 py-1 text-[11px] ${
            value === v ? "bg-sky-600 text-white" : "bg-white/5 text-white/70 hover:bg-white/15"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function LevelDetailsPanel() {
  const objects = useLevelEditorStore((s) => s.level.objects);
  const selectedIds = useLevelEditorStore((s) => s.selectedIds);
  const patchSelected = useLevelEditorStore((s) => s.patchSelected);
  const selected = objects.filter((o) => selectedIds.includes(o.id));

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-white/10 px-2 py-1.5 text-[10px] font-semibold tracking-wide text-white/60 uppercase">
        Details
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {selected.length === 0 && (
          <p className="px-3 py-4 text-[11px] leading-relaxed text-white/45">
            Виберіть об'єкт у вікні перегляду або в Outliner.
            <br />
            Перетягніть щось із Content Browser унизу, щоб додати.
          </p>
        )}
        {selected.length === 1 && <SingleDetails key={selected[0].id} object={selected[0]} />}
        {selected.length > 1 && (
          <>
            <Section title={`Вибрано: ${selected.length}`}>
              <p className="text-[11px] text-white/50">
                Гізмо рухає/обертає/масштабує всі разом. Ctrl+D — дублювати, End — на підлогу.
              </p>
            </Section>
            <Section title="Rendering">
              <Row label="Color">
                <input
                  type="color"
                  className="h-6 w-10 cursor-pointer rounded border-0 bg-transparent"
                  value={selected[0].color ?? "#ffffff"}
                  onChange={(e) => patchSelected({ color: e.target.value }, "multi-color")}
                />
              </Row>
            </Section>
            <Section title="Physics">
              <PhysicsPicker value={selected[0].physics} onChange={(physics) => patchSelected({ physics })} />
            </Section>
          </>
        )}
      </div>
    </div>
  );
}
