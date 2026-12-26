import { DUMMY, DUMMY_FIELDS, DUMMY_LOOKS, DUMMY_ROLES, dummySettings, type DummyLook, type DummyRole, type DummySettings } from "../enemies/dummy-settings";
import type { LevelObject } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { Section } from "./details-ui";

/** How a training dummy takes blows. Edits every selected dummy. */
export function DummyDetails({ objects }: { objects: LevelObject[] }) {
  const patchSelected = useLevelEditorStore(s => s.patchSelected);
  const values = dummySettings(objects[0].dummy);
  const set = (patch: Partial<DummySettings>, key?: string) =>
    patchSelected(o => ({ dummy: { ...o.dummy, ...patch } }), key && "dummy-" + key);
  return (
    <Section title={objects.length > 1 ? `Манекени: ${objects.length}` : "Манекен"}>
      <label className="flex items-center gap-2 py-[3px] text-[11px]" title="Рухається й атакує як цей ворог, але без зброї та без шкоди">
        <span className="w-20 shrink-0 text-muted-foreground">Імітує</span>
        <select className="min-w-0 flex-1 rounded border border-border/30 bg-background px-2 py-1" value={values.role}
          onChange={e => set({ role: e.target.value as DummyRole })}>
          {Object.entries(DUMMY_ROLES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2 py-[3px] text-[11px]">
        <span className="w-20 shrink-0 text-muted-foreground">Вигляд</span>
        <select className="min-w-0 flex-1 rounded border border-border/30 bg-background px-2 py-1" value={values.look}
          onChange={e => set({ look: e.target.value as DummyLook })}>
          {Object.entries(DUMMY_LOOKS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      {DUMMY_FIELDS.map(({ key, label, min, max, step, unit, title }) => (
        <label key={key} className="flex items-center gap-2 py-[3px] text-[11px]" title={title}>
          <span className="w-20 shrink-0 text-muted-foreground">{label}</span>
          <input type="range" className="min-w-0 flex-1 accent-primary" min={min} max={max} step={step} value={values[key]}
            onChange={e => set({ [key]: Number(e.target.value) }, key)} />
          <output className="w-11 shrink-0 text-right tabular-nums">{Math.round(values[key] * 100) / 100} {unit}</output>
        </label>
      ))}
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
        <label className="flex cursor-pointer items-center gap-2 text-foreground/85">
          <input type="checkbox" className="h-3.5 w-3.5 cursor-pointer accent-primary" checked={values.blood}
            onChange={e => set({ blood: e.target.checked })} />
          Кров (без неї іскри)
        </label>
        <button type="button" className="rounded border border-border/30 px-2 py-1 hover:bg-accent" onClick={() => set(DUMMY)}>
          Скинути
        </button>
      </div>
    </Section>
  );
}
