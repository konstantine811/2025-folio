import { useState } from "react";
import { userLogin } from "@/services/firebase/useLogin";
import type { MemoryStatus } from "../pik/pik-cloud";
import { minExamples, personalities, type Personality, type PikLearning } from "../pik/pik-learning";
import { pikTopics } from "../pik/pik-dialogue";
import { Menu } from "lucide-react";
import { useCarry } from "../../../character-controller/carry/carry-store";
import { flashlightItem, MOVE_KEYS } from "../../../character-controller/carry/flashlight-controls";
import { GameMenu, type MenuItem, type MenuKey } from "../../../character-controller/hud/game-menu";
import { DeckButton } from "./deck-button";
import { berthTorch } from "../pilot/berth-torch";
import type { LookMode } from "./play-pointer";

const KEYS: MenuKey[] = [
  ...MOVE_KEYS,
  { keys: ["E"], label: "взаємодія · взяти річ" },
  { keys: ["F"], label: "друга дія · світло ліхтарика" },
  { keys: ["G"], label: "кинути ліхтарик" },
  { keys: ["R"], label: "поговорити з ПІК" },
  { keys: ["Миша"], label: "огляд (клік по сцені — захопити курсор)" },
  { keys: ["Esc"], label: "звільнити курсор · закрити" },
  { keys: ["F8"], label: "показати рішення ПІКа" },
  { keys: ["Tab"], label: "меню" },
];

/** Only what the pilot carries: nothing in hand, nothing listed. */
function useItems(): MenuItem[] {
  const held = useCarry((s) => s.held.includes(berthTorch.id));
  const busy = useCarry((s) => s.busy);
  const light = useCarry((s) => s.light);
  if (!held) return [];
  return [flashlightItem({ id: berthTorch.id, light, busy, toggle: () => useCarry.setState({ light: !light }) })];
}

const labels: Record<MemoryStatus, string> = {
  guest: "Гість · пам’ять діє до виходу з гри",
  loading: "Підключення до хмари…",
  synced: "Синхронізовано з акаунтом",
  pending: "Зберігаю результат…",
  cache: "Очікую на з’єднання з хмарою",
  error: "Хмара недоступна · спробуйте перезапустити гру",
};

const modelLabels = {
  collecting: "Збираю досвід",
  training: "Навчаю модель…",
  ready: "Прогноз готовий",
  fallback: "Базовий розрахунок",
};

type Memory = { status: MemoryStatus; profile?: PikLearning };

function MemorySettings({ status, profile }: Memory) {
  const [login, setLogin] = useState<"idle" | "pending" | "failed">("idle");
  return <section className="space-y-3 p-3 text-sm">
    <h3 className="font-bold">Характер ПІКа</h3>
    {profile && <>
      <div role="group" aria-label="Характер ПІКа" className="flex flex-wrap gap-1">
        {(Object.keys(personalities) as Personality[]).map(key => (
          <button type="button" key={key} aria-pressed={profile.personality === key}
            onClick={() => profile.select(key)}
            className="rounded-md border border-white/20 px-2 py-2 text-xs hover:bg-white/10 aria-pressed:border-teal-200 aria-pressed:bg-teal-200/15 aria-pressed:text-teal-100">
            {personalities[key].name}
          </button>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-white/70">{profile.traits.description}</p>
      <p className="text-xs leading-relaxed text-white/70">Інтереси · {profile.habits.interest}<br />
        Самостійний огляд після {profile.habits.pause} с спокою</p>
      <h3 className="border-t border-white/15 pt-3 font-bold">Пам’ять ПІКа</h3>
      <div className="flex flex-wrap justify-between gap-1 text-xs text-teal-200">
        <span>TensorFlow.js</span><span>{modelLabels[profile.modelState]}</span>
      </div>
      <dl className="space-y-2 text-xs">
        {(["reader", "portal"] as const).map(goal => {
          const samples = profile.samples(goal);
          const prediction = profile.prediction(goal);
          return <div key={goal} className="grid grid-cols-2 gap-y-1">
            <dt>{goal === "reader" ? "Шлюз" : "Портал"}</dt>
            <dd className="text-right">Жест через {profile.delayFor(goal).toFixed(1)} с</dd>
            <dd className="col-span-2 text-white/65">
              {samples < minExamples ? `Для навчання пройдено ${samples} з ${minExamples}`
                : prediction === undefined ? `Проходжень — ${samples}`
                : `Імовірність пройти до жесту — ${Math.round(prediction * 100)}% · проходжень — ${samples}`}
            </dd>
          </div>;
        })}
        {pikTopics.map(topic => (
          <div className="flex justify-between gap-1" key={topic.memory}>
            <dt>{topic.title}</dt>
            <dd className="text-white/75">Історії {Math.min(topic.stories.length, profile.talks[topic.memory])} / {topic.stories.length}</dd>
          </div>
        ))}
      </dl>
    </>}
    <p role="status" className="text-xs text-teal-200">{labels[status]}</p>
    <p className="text-xs leading-relaxed text-white/60">
      Після входу зберігаються характер, кількість історій за темами й проходжень із жестом та без нього.
    </p>
    {status === "guest" && <>
      <button type="button" className="rounded-md border border-white/30 px-3 py-2 hover:bg-white/10"
        disabled={login === "pending"} onClick={async () => {
          setLogin("pending");
          setLogin(await userLogin() ? "idle" : "failed");
        }}>Увійти через Google</button>
      {login === "failed" && <p role="alert">Вхід не завершено. Спробуйте ще раз.</p>}
    </>}
  </section>;
}

/** "Tab · Меню" in the play bar, and the menu it opens (things, keys, settings). */
export function PlayMenu({ open, setOpen, look, memory }: { memory: Memory; open: boolean; setOpen: (open: boolean) => void; look: LookMode }) {
  const items = useItems();
  return (
    <>
      <DeckButton className="obrii-menu" aria-keyshortcuts="Tab" aria-expanded={open} onClick={() => setOpen(!open)}>
        <kbd>Tab</kbd><Menu size={14} aria-hidden />Меню
      </DeckButton>
      {look === "free" && <span className="obrii-look-hint">Клік по сцені · керувати камерою</span>}
      {look === "drag" && <span className="obrii-look-hint">Потягніть мишею для огляду</span>}
      <GameMenu open={open} onClose={() => setOpen(false)} items={items} keys={KEYS} settings={<MemorySettings {...memory} />} />
    </>
  );
}
