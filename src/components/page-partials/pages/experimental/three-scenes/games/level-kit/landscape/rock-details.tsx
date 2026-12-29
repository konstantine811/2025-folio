import { useState } from "react";
import { Row, ScrubField, Section } from "../components/details-ui";
import type { LevelObject } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { rockBiomes, rockShapes, rockSettings, newRockSeed, type RockSettings } from "./rocks";

const storageKey = "level-kit:rock-presets:v1";
type Preset = { name: string; rock: RockSettings };
const button = "rounded bg-foreground/10 px-1.5 py-1.5 text-[11px] hover:bg-foreground/20 aria-pressed:bg-amber-600/35 aria-pressed:ring-1 aria-pressed:ring-amber-500/70";

function readPresets(): Preset[] {
  try {
    const list = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(list) ? list.filter(p => typeof p?.name === "string" && p.rock)
      .map(p => ({ name: p.name, rock: rockSettings(p.rock) })) : [];
  } catch { return []; }
}

function Choices<T extends string>({ labels, value, change }: {
  labels: Record<T, string>; value: T; change: (item: T) => void;
}) {
  return <div className="my-2 grid grid-cols-3 gap-1">
    {(Object.keys(labels) as T[]).map(item => (
      <button key={item} className={button} aria-pressed={item === value} onClick={() => change(item)}>
        {labels[item]}
      </button>
    ))}
  </div>;
}

export function RockGroupDetails({ selected }: { selected: LevelObject[] }) {
  const patch = useLevelEditorStore(s => s.patchSelected);
  const common = selected.map(o => rockSettings(o.rock).biome);
  return <Section title="Скелі · Група">
    <div className="my-2 grid grid-cols-2 gap-1">
      {(Object.keys(rockBiomes) as RockSettings["biome"][]).map(biome =>
        <button key={biome} className={button} aria-pressed={common.every(b => b === biome)}
          onClick={() => patch(o => ({ rock: rockSettings({ ...o.rock, biome }) }))}>
          {rockBiomes[biome]}
        </button>)}
    </div>
    <button className={button + " w-full"} onClick={() => patch(o => ({
      rock: rockSettings({ ...o.rock, seed: newRockSeed() }),
    }))}>⟳ Нові варіанти для всіх</button>
    <div className="my-2 grid grid-cols-2 gap-1">
      <button className={button} onClick={() => patch({ physics: "static" })}>З колізією</button>
      <button className={button} onClick={() => patch({ physics: "none" })}>Без колізії</button>
    </div>
  </Section>;
}

export function RockDetails({ object }: { object: LevelObject }) {
  const patch = useLevelEditorStore(s => s.patchObject);
  const [presets, setPresets] = useState(readPresets);
  const [name, setName] = useState("");
  const [error, setError] = useState(false);
  const settings = rockSettings(object.rock);
  function apply(changes: Partial<RockSettings>, field?: string) {
    const rock = rockSettings({ ...settings, ...changes });
    const autoName = object.name === rockShapes[settings.shape];
    patch(object.id, { rock, ...(autoName ? { name: rockShapes[rock.shape] } : {}) },
      field ? object.id + ":rock:" + field : undefined);
  }
  function persist(next: Preset[]) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setPresets(next);
      setError(false);
      setName("");
    } catch { setError(true); }
  }
  const numeric = (field: "seed" | "debris" | "tilt" | "erosion" | "coverage", title: string, unit = "%") =>
    <Row label={title}><ScrubField label={unit} labelClass="bg-amber-700" step={1} value={settings[field]}
      ariaLabel={title} onChange={value => apply({ [field]: value }, field)} /></Row>;
  const duplicate = presets.some(p => p.name === name.trim());
  return <>
    <Section title="Скелі · Форма">
      <Choices labels={rockShapes} value={settings.shape} change={shape => apply({ shape })} />
      <Choices labels={{ S: "S", M: "M", L: "L" }} value={settings.size} change={size => apply({ size })} />
      <button className={button + " mb-2 w-full"} onClick={() => apply({ seed: newRockSeed() })}>⟳ Новий варіант</button>
      {numeric("seed", "Seed", "#")}
      {numeric("tilt", "Нахил", "°")}
      {numeric("erosion", "Ерозія")}
      {numeric("debris", "Осип")}
      <Row label="Колізія"><input type="checkbox" checked={object.physics !== "none"}
        onChange={e => patch(object.id, { physics: e.target.checked ? "static" : "none" })} /></Row>
    </Section>
    <Section title="Покриття">
      <div className="my-2 grid grid-cols-2 gap-1">
        {(Object.keys(rockBiomes) as RockSettings["biome"][]).map(biome =>
          <button key={biome} className={button} aria-pressed={settings.biome === biome} onClick={() => apply({ biome })}>
            {rockBiomes[biome]}
          </button>)}
      </div>
      {numeric("coverage", { desert: "Пісок", winter: "Сніг", forest: "Мох", basalt: "Попіл", ice: "Іній" }[settings.biome])}
    </Section>
    <Section title="Мої шаблони">
      <div className="my-2 flex gap-1">
        <input className="min-w-0 flex-1 rounded bg-input/30 px-2 text-[11px]" placeholder="Назва шаблону" maxLength={42}
          value={name} onChange={e => setName(e.target.value)} />
        <button className={button + " disabled:opacity-40"} disabled={!name.trim() || duplicate}
          onClick={() => persist([...presets, { name: name.trim(), rock: settings }])}>Зберегти</button>
      </div>
      {duplicate && <p className="text-[11px]">Ця назва вже зайнята.</p>}
      {error && <p className="text-[11px]">Браузер не зберіг зміни.</p>}
      {presets.map(p => <div key={p.name} className="my-1 flex gap-1">
        <button className={button + " min-w-0 flex-1 truncate text-left"} title="Застосувати шаблон" onClick={() => apply(p.rock)}>{p.name}</button>
        <button className={button} aria-label={"Видалити " + p.name}
          onClick={() => persist(presets.filter(entry => entry !== p))}>×</button>
      </div>)}
      <p className="my-2 text-[11px] text-muted-foreground">Шаблони доступні для всіх рівнів у цьому браузері. Після вибору натисни «Новий варіант», щоб змінити лише seed.</p>
    </Section>
  </>;
}
