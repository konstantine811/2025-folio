import { useTranslation } from "react-i18next";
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
  { keys: ["E"], label: "act" },
  { keys: ["F"], label: "second" },
  { keys: ["G"], label: "dropTorch" },
  { keys: ["R"], label: "chat" },
  { keys: ["$mouse"], label: "mouseLook" },
  { keys: ["Esc"], label: "unlockPointer" },
  { keys: ["F8"], label: "debug" },
  { keys: ["Tab"], label: "menu" },
];

/** Only what the pilot carries: nothing in hand, nothing listed. */
function useItems(): MenuItem[] {
  const held = useCarry((s) => s.held.includes(berthTorch.id));
  const busy = useCarry((s) => s.busy);
  const light = useCarry((s) => s.light);
  if (!held) return [];
  return [flashlightItem({ id: berthTorch.id, light, busy, toggle: () => useCarry.setState({ light: !light }) })];
}

type Memory = { status: MemoryStatus; profile?: PikLearning };

function MemorySettings({ status, profile }: Memory) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const [login, setLogin] = useState<"idle" | "pending" | "failed">("idle");
  return <section className="space-y-3 p-3 text-sm">
    <h3 className="font-bold">{t("personality")}</h3>
    {profile && <>
      <div role="group" aria-label={t("personality")} className="flex flex-wrap gap-1">
        {(Object.keys(personalities) as Personality[]).map(key => (
          <button type="button" key={key} aria-pressed={profile.personality === key}
            onClick={() => profile.select(key)}
            className="rounded-md border border-white/20 px-2 py-2 text-xs hover:bg-white/10 aria-pressed:border-teal-200 aria-pressed:bg-teal-200/15 aria-pressed:text-teal-100">
            {t(key)}
          </button>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-white/70">{t(`${profile.personality}Info`)}</p>
      <p className="text-xs leading-relaxed text-white/70">{t(profile.habits.social ? "social" : "technical")}<br />
        {t("idle", { seconds: profile.habits.pause })}</p>
      <h3 className="border-t border-white/15 pt-3 font-bold">{t("memory")}</h3>
      <div className="flex flex-wrap justify-between gap-1 text-xs text-teal-200">
        <span>TensorFlow.js</span><span>{t(profile.modelState === "ready" ? "readyModel" : profile.modelState)}</span>
      </div>
      <dl className="space-y-2 text-xs">
        {(["reader", "portal"] as const).map(goal => {
          const samples = profile.samples(goal);
          const prediction = profile.prediction(goal);
          return <div key={goal} className="grid grid-cols-2 gap-y-1">
            <dt>{t(goal)}</dt>
            <dd className="text-right">{t("gesture", { seconds: profile.delayFor(goal).toFixed(1) })}</dd>
            <dd className="col-span-2 text-white/65">
              {samples < minExamples ? t("samples", { samples, minExamples })
                : prediction === undefined ? t("runs", { samples })
                : t("chance", { percent: Math.round(prediction * 100), samples })}
            </dd>
          </div>;
        })}
        {pikTopics.map(topic => (
          <div className="flex justify-between gap-1" key={topic.memory}>
            <dt>{t(topic.memory)}</dt>
            <dd className="text-white/75">{t("stories")} {Math.min(topic.stories.length, profile.talks[topic.memory])} / {topic.stories.length}</dd>
          </div>
        ))}
      </dl>
    </>}
    <p role="status" className="text-xs text-teal-200">{t(status === "error" ? "syncError" : status === "loading" ? "syncing" : status)}</p>
    <p className="text-xs leading-relaxed text-white/60">
      {t("saveInfo")}
    </p>
    {status === "guest" && <>
      <button type="button" className="rounded-md border border-white/30 px-3 py-2 hover:bg-white/10"
        disabled={login === "pending"} onClick={async () => {
          setLogin("pending");
          setLogin(await userLogin() ? "idle" : "failed");
        }}>{t("login")}</button>
      {login === "failed" && <p role="alert">{t("loginError")}</p>}
    </>}
  </section>;
}

/** "Tab · Меню" in the play bar, and the menu it opens (things, keys, settings). */
export function PlayMenu({ open, setOpen, look, memory }: { memory: Memory; open: boolean; setOpen: (open: boolean) => void; look: LookMode }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const items = useItems();
  return (
    <>
      <DeckButton className="obrii-menu" aria-keyshortcuts="Tab" aria-expanded={open} onClick={() => setOpen(!open)}>
        <kbd>Tab</kbd><Menu size={14} aria-hidden />{t("menu")}
      </DeckButton>
      {look === "free" && <span className="obrii-look-hint">{t("cameraFree")}</span>}
      {look === "drag" && <span className="obrii-look-hint">{t("cameraDrag")}</span>}
      <GameMenu open={open} onClose={() => setOpen(false)} items={items} keys={KEYS} settings={<MemorySettings {...memory} />} />
    </>
  );
}
