import { RELIEFS } from "./reliefs";
import { Row, ScrubField, Section } from "../components/details-ui";
import type { LevelObject } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { desertDefaults, desertScale, desertSettings, glacierDefaults, sandColor, type DesertSettings } from "./desert";

const controls: [keyof DesertSettings, string, string][] = [
  ["seed", "Seed", "#"], ["spacing", "Крок дюн", "м"], ["wind", "Вітер", "°"],
  ["crest", "Гребінь", "%"], ["warp", "Вигин", "%"], ["roughness", "Нерівність", "%"],
  ["resolution", "Сітка", "N"],
];

const footprints: typeof controls = [
  ["trackDelay", "До заметання", "с"], ["trackFade", "Заметання", "с"],
  ["trackSize", "Розмір", "%"],
  ["trackDepth", "Глибина", "мм"], ["trackRim", "Валик", "мм"],

];

export function DesertDetails({ object }: { object: LevelObject }) {
  const patch = useLevelEditorStore(s => s.patchObject);
  const apply = useLevelEditorStore(s => s.applyEnvironmentPreset);
  const settings = desertSettings(object.desert);
  const defaults = object.type === "glacier" ? glacierDefaults : desertDefaults;
  const button = "rounded bg-foreground/10 px-2 py-1.5 text-[11px] hover:bg-foreground/20";
  const reset = (fields: typeof controls) => ({
    ...settings, ...Object.fromEntries(fields.map(([key]) => [key,defaults[key]])),
  });
  const control = ([field, title, unit]: typeof controls[number]) => (
        <Row label={title} key={field}>
          <ScrubField label={unit} labelClass="bg-amber-700" step={1} value={settings[field]}
            onChange={value => patch(object.id, { desert: desertSettings({ ...settings, [field]: value }) }, object.id+":"+field)} />
        </Row>
  );
  return (
    <>
      {object.type === "glacier" ? <Section title={RELIEFS[object.relief ?? "glacier"].name}>
        {control(["resolution", "Сітка", "N"])}
      </Section> : <Section title="Landscape · Піщані дюни">
        <label className="my-2 flex cursor-pointer items-center gap-2 text-[11px]">
          <input type="checkbox" checked={!!settings.infinite}
            onChange={e => patch(object.id, { desert: { ...settings, infinite: Number(e.target.checked) } })} />
          Нескінченна пустеля
        </label>
        {!!settings.infinite && (
          <p className="my-2 text-[11px] text-muted-foreground">
            5 × 5 тайлів по {Math.max(32,object.scale[0]/2).toFixed(1)} × {Math.max(32,object.scale[2]/2).toFixed(1)} м.
            Тайли завантажуються навколо камери редактора або гравця у Play.
          </p>
        )}
        {controls.map(control)}
        <p className="my-2 text-[11px] leading-relaxed text-muted-foreground">
          {settings.infinite
            ? "X і Z задають розміри двох тайлів. Мінімум 32 м на тайл. Y задає висоту дюн."
            : "X — ширина, Y — висота дюн, Z — довжина. Сітка задає кількість сегментів уздовж довшої сторони."}
        </p>
        <div className="grid grid-cols-2 gap-1">
          <button className={button} onClick={() => patch(object.id, { desert: { ...settings, seed: Math.floor(Math.random()*1e8) } })}>
            Новий рельєф
          </button>
          <button className={button} onClick={() => patch(object.id, { desert: reset(controls), scale: [...desertScale], color: sandColor })}>
            Скинути дюни
          </button>
          <button className={button+" col-span-2"} onClick={() => apply("desert")}>Освітлення рівня · Пустеля</button>
        </div>
      </Section>}
      <Section title={object.type === "glacier" ? "Сліди на снігу" : "Сліди на піску"}>
        {footprints.map(control)}
        <p className="my-2 text-[11px] leading-relaxed text-muted-foreground">
          {settings.trackDelay
            ? `Кожен слід видно ${settings.trackDelay} с, потім вітер замітає його за ${settings.trackFade} с.`
            : "Сліди вимкнено."}
          {" "}До заметання 1–60 с, 0 вимикає сліди. Заметання 1–60 с.
          Розмір 50–180%, глибина 0–60 мм, валик 0–30 мм.
        </p>
        <button className={button} onClick={() => patch(object.id, { desert: reset(footprints) })}>Скинути сліди</button>
      </Section>
    </>
  );
}
