import { Mountain, Cloud, Moon, RotateCcw, Sun, Sunset } from "lucide-react";
import type { ComponentType } from "react";
import {
  depthsLook,
  ENV_MAPS,
  ENVIRONMENT_PRESETS,
  environmentValues,
  FLASHLIGHT_DEFAULTS,
  isPresetModified,
  levelEnvironment,
  type DepthsLook,
  type EnvironmentPresetId,
  type EnvMapPreset,
  type LevelEnvironment,
  type LevelParticles,
} from "../level-environment";
import { STORM } from "../storm";
import { useLevelEditorStore } from "../use-level-editor-store";
import { DebugToggle } from "./frame-meter";
import { EnemyHealthSettings } from "./enemy-health-settings";
import { ColorField, Row, ScrubField, Section } from "./details-ui";

const PRESET_ICONS: Record<EnvironmentPresetId, ComponentType<{ className?: string }>> = {
  day: Sun,
  sunset: Sunset,
  night: Moon,
  overcast: Cloud,
  desert: Mountain,
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <input
      type="checkbox"
      className="h-3.5 w-3.5 cursor-pointer accent-primary"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

/** Unreal-style World Settings: time-of-day presets + sky, sun, ambient, fog, particles. */
export function WorldSettingsPanel() {
  const env = levelEnvironment(useLevelEditorStore((s) => s.level.environment));
  const patch = useLevelEditorStore((s) => s.patchEnvironment);
  const applyPreset = useLevelEditorStore((s) => s.applyEnvironmentPreset);
  const resetPreset = useLevelEditorStore((s) => s.resetEnvironmentPreset);
  const modified = env.preset !== "custom" && isPresetModified(env.preset, environmentValues(env));
  /** a preset that has the user's own tweaks (the active one, or saved) */
  const tweaked = (id: EnvironmentPresetId) => (env.preset === id ? modified : !!env.saved?.[id]);

  const set = <K extends keyof LevelEnvironment>(key: K, value: LevelEnvironment[K]) =>
    patch({ [key]: value } as Partial<LevelEnvironment>, key);
  const setParticles = (value: Partial<LevelParticles>) =>
    patch({ particles: value as LevelParticles }, `particles:${Object.keys(value).join(",")}`);

  const greenhouse = useLevelEditorStore((s) => s.level.scenery === "greenhouse");
  const { vista, storm } = env;
  const depths = depthsLook(env);
  const setDepths = (value: Partial<DepthsLook>) =>
    patch({ depths: { ...env.depths, ...value } }, `depths:${Object.keys(value).join(",")}`);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex border-b border-border/20 px-3 py-2">
        <DebugToggle />
      </div>
      <EnemyHealthSettings />
      <Section title="Час доби">
        <div className="grid grid-cols-3 gap-1">
          {(Object.keys(ENVIRONMENT_PRESETS) as EnvironmentPresetId[]).map((id) => {
            const Icon = PRESET_ICONS[id];
            const active = env.preset === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => applyPreset(id)}
                title={tweaked(id) ? "Є ваші налаштування — збережені для цього часу доби" : undefined}
                className={`relative flex flex-col items-center gap-0.5 rounded py-1.5 text-[10px] ${
                  active ? "bg-primary text-primary-foreground" : "bg-foreground/5 text-foreground/70 hover:bg-foreground/10"
                }`}
              >
                <Icon className="h-4 w-4" />
                {ENVIRONMENT_PRESETS[id].label}
                {tweaked(id) && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-[#65e396]" />}
              </button>
            );
          })}
        </div>
        {modified && (
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
            <span>Змінено — запам'ятовується для «{ENVIRONMENT_PRESETS[env.preset as EnvironmentPresetId].label}».</span>
            <button
              type="button"
              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-foreground/80 hover:bg-foreground/10 hover:text-foreground"
              onClick={() => resetPreset()}
            >
              <RotateCcw className="size-3" /> Скинути
            </button>
          </div>
        )}
      </Section>

      <Section title="Небо і туман">
        <Row label="Небо">
          <ColorField value={env.skyColor} onChange={(v) => set("skyColor", v)} />
        </Row>
        <Row label="Туман">
          <ScrubField
            label="ρ"
            labelClass="bg-slate-500"
            value={env.fogDensity}
            step={0.001}
            onChange={(v) => set("fogDensity", clamp(v, 0, 0.2))}
          />
        </Row>
        <Row label="Експозиція">
          <ScrubField
            label="EV"
            labelClass="bg-slate-600"
            value={env.exposure}
            step={0.02}
            onChange={(v) => set("exposure", clamp(v, 0.05, 4))}
          />
        </Row>
      </Section>

      {vista && <Section title="Далечінь">
        {([["range","Видно на","м",200,5000,50],["mist","Імла внизу","‰",0,100,.5],["level","Рівень імли","м",-200,200,1],["depth","Товщина імли","м",2,200,1]] as const)
          .map(([key,label,unit,min,max,step]) => <Row key={key} label={label}>
            <ScrubField label={unit} labelClass="bg-teal-700" value={vista[key]} step={step}
              onChange={(v) => patch({ vista: { ...vista, [key]: clamp(v, min, max) } }, `vista:${key}`)} />
          </Row>)}
        <p className="text-[10px] text-muted-foreground">«Туман» вище задає легку імлу на всю відстань.</p>
      </Section>}

      <Section title="Хуртовина">
        <Row label="Мете">
          <Toggle checked={!!storm} onChange={on => patch({ storm: on ? STORM : undefined }, "storm")} />
        </Row>
        {storm && <>
          <Row label="Сила">
            <ScrubField label="%" labelClass="bg-sky-700" value={storm.power} step={1}
              onChange={v => patch({ storm: { ...storm, power: clamp(v, 1, 100) } }, "storm:power")} />
          </Row>
          <Row label="Звідки дме°">
            <ScrubField label="↻" labelClass="bg-sky-800" value={storm.from} step={2}
              onChange={v => patch({ storm: { ...storm, from: ((v % 360) + 360) % 360 } }, "storm:from")} />
          </Row>
          <p className="text-[10px] text-muted-foreground">Проти вітру герой ледве йде. За скелею чи будівлею легше. Кількість сніжинок задають «Частинки».</p>
        </>}
      </Section>

      <Section title="Сонце / місяць">
        <Row label="Колір">
          <ColorField value={env.sunColor} onChange={(v) => set("sunColor", v)} />
        </Row>
        <Row label="Яскравість">
          <ScrubField
            label="⚡"
            labelClass="bg-amber-500"
            value={env.sunIntensity}
            step={0.05}
            onChange={(v) => set("sunIntensity", clamp(v, 0, 10))}
          />
        </Row>
        <Row label="Висота°">
          <ScrubField
            label="↑"
            labelClass="bg-amber-700"
            value={env.sunElevation}
            step={1}
            onChange={(v) => set("sunElevation", clamp(v, 2, 90))}
          />
        </Row>
        <Row label="Азимут°">
          <ScrubField
            label="↻"
            labelClass="bg-amber-800"
            value={env.sunAzimuth}
            step={2}
            onChange={(v) => set("sunAzimuth", ((v % 360) + 360) % 360)}
          />
        </Row>
      </Section>

      <Section title="Розсіяне світло">
        <Row label="Зверху">
          <ColorField value={env.ambientSky} onChange={(v) => set("ambientSky", v)} />
        </Row>
        <Row label="Знизу">
          <ColorField value={env.ambientGround} onChange={(v) => set("ambientGround", v)} />
        </Row>
        <Row label="Сила">
          <ScrubField
            label="⚡"
            labelClass="bg-sky-600"
            value={env.ambientIntensity}
            step={0.05}
            onChange={(v) => set("ambientIntensity", clamp(v, 0, 5))}
          />
        </Row>
        <Row label="Відбиття">
          <select
            className="min-w-0 flex-1 rounded bg-input/30 px-1 py-0.5 text-[11px] outline-none"
            value={env.envMap}
            onChange={(e) => set("envMap", e.target.value as EnvMapPreset)}
          >
            {ENV_MAPS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <div className="w-16 shrink-0">
            <ScrubField
              label="⚡"
              labelClass="bg-sky-800"
              value={env.envIntensity}
              step={0.05}
              onChange={(v) => set("envIntensity", clamp(v, 0, 3))}
            />
          </div>
        </Row>
      </Section>

      {greenhouse && <Section title="Ущелина і бункер">
        {([["mist","Туман ущелини",4],["light","Світло згори",4],["motes","Частинки ×",2],["haze","Туман у залі",4],["fill","Фонове світло",40]] as const).map(([key,label,most]) =>
          <Row key={key} label={label}>
            <ScrubField label="×" labelClass="bg-teal-700" value={depths[key]} step={key === "fill" ? .1 : .02}
              onChange={(v) => setDepths({ [key]: clamp(v, 0, most) })} />
          </Row>)}
        <Row label="Відтінок туману">
          <ColorField value={depths.tint} onChange={(tint) => setDepths({ tint })} />
        </Row>
        <p className="text-[10px] text-muted-foreground">
          Видно, коли камера внизу: кнопки «Кімната», «Зала», «Шахта». Лампи зали — об’єкти «00 · Лампа» в Outliner.
        </p>
        {env.depths && <button type="button" className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-foreground/80 hover:bg-foreground/10"
          onClick={() => set("depths", undefined)}><RotateCcw className="size-3" /> Скинути</button>}
      </Section>}

      <Section title="Ліхтарик (Play, F)">
        <Row label="Яскравість">
          <ScrubField
            label="⚡"
            labelClass="bg-amber-600"
            value={env.flashlightIntensity ?? FLASHLIGHT_DEFAULTS.intensity}
            step={0.05}
            onChange={(v) => set("flashlightIntensity", clamp(v, 0, 10))}
          />
        </Row>
        <Row label="Дальність">
          <ScrubField
            label="m"
            labelClass="bg-amber-700"
            value={env.flashlightRange ?? FLASHLIGHT_DEFAULTS.range}
            step={1}
            onChange={(v) => set("flashlightRange", clamp(v, 5, 200))}
          />
        </Row>
      </Section>

      <Section title="Частинки">
        <Row label="Увімкнено">
          <Toggle checked={env.particles.enabled} onChange={(enabled) => setParticles({ enabled })} />
          <span className="ml-3 text-[11px] text-muted-foreground">Світіння</span>
          <Toggle checked={env.particles.glow} onChange={(glow) => setParticles({ glow })} />
        </Row>
        {env.particles.enabled && (
          <>
            <Row label="Колір">
              <ColorField value={env.particles.color} onChange={(color) => setParticles({ color })} />
            </Row>
            <Row label="Кількість">
              <ScrubField
                label="#"
                labelClass="bg-violet-600"
                value={env.particles.count}
                step={20}
                onChange={(v) => setParticles({ count: Math.round(clamp(v, 0, 5000)) })}
              />
            </Row>
            <Row label="Розмір">
              <ScrubField
                label="⌀"
                labelClass="bg-violet-700"
                value={env.particles.size}
                step={1}
                onChange={(v) => setParticles({ size: clamp(v, 1, 200) })}
              />
            </Row>
            <Row label="Прозорість">
              <ScrubField
                label="α"
                labelClass="bg-violet-800"
                value={env.particles.opacity}
                step={0.02}
                onChange={(v) => setParticles({ opacity: clamp(v, 0, 1) })}
              />
            </Row>
          </>
        )}
      </Section>
    </div>
  );
}
