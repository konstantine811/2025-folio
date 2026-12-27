import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import type { EnemyMode } from "./enemy-tactics";
import { useEnemyRoster } from "./level-combat";

const actions: Record<EnemyMode, string> = {
  guard: "На варті", patrol: "Патрулює", return: "Повертається",
  investigate: "Перевіряє позицію", search: "Шукає ціль",
  engage: "Веде бій", advance: "Зближується", retreat: "Відступає",
  flank: "Обходить", cover: "Шукає укриття", evade: "Ухиляється",
};
const hunts = {
  Idle: "Вичікує", SandWalk: "Вистежує", Sprint: "Наздоганяє", Bound: "Стрибає", Climb: "Лізе по спинах", Claw: "Удар кігтями", Bite: "Кусає", Scream: "Кричить", Pounce: "Нападає в стрибку",
};
const contacts = {
  sight: "Бачить ціль", ally: "Сигнал групи", hit: "Отримав влучання",
  sound: "Чує постріл", memory: "Остання відома позиція",
};

function snapshot() {
  const { encounter } = useEnemyRoster.getState();
  const living = encounter ? [...encounter.guards, ...encounter.hunters] : [];
  const player = usePlayerPositionStore.getState().position;
  const nearest = living.map(brain => ({
    brain, distance: player ? brain.position.distanceTo(player) : 0,
  })).sort((a, b) => a.distance - b.distance).slice(0, 4);
  const rows = nearest.map(({ brain, distance }) => {
    if ("motion" in brain) {
      const { label, motion, contact } = brain;
      const action = brain.waitingForLanding ? "Чекає місця" : brain.pivot ? "Розвертається" :
        brain.patrolling && !contact ? "Патрулює" :
        !contact && motion === "SandWalk" ? "Повертається" : hunts[motion];
      return { label, action, detail: contact ? contacts[contact] : "Без контакту", distance: Math.round(distance) };
    }
    const { mode, contact, tactics, label } = brain;
    const { stationary, rush } = tactics.habits;
    let action = brain.predicting ? mode === "advance" ? "Перехоплює" : "Перевіряє вихід" : actions[mode];
    if (mode === "flank") action += tactics.flankSide > 0 ? " ліворуч" : " праворуч";
    if (mode === "cover") action = brain.visible ? "До укриття" : "За укриттям";
    const habit = tactics.habits.fleeing > 0.4 ? "гравець відступає" :
      rush > 0.4 ? "гравець зближується" : stationary > 0.45 ? "гравець стоїть" : "";
    const detail = [contact ? contacts[contact] : "Без контакту",
      brain.reload >= 0 ? "перезаряджає" : tactics.underFire ? "під вогнем" : habit].filter(Boolean).join(" · ");
    return { label, action, detail, distance: Math.round(distance) };
  });
  const style = encounter?.guards.size ? encounter.experience : undefined;
  const learned = style && [
    style.bursts > 0.4 && "стрільба чергами",
    style.hides > 0.4 && "відхід за укриття",
    style.dodges > 0.4 && (style.preferredSide > 0 ? "ухил ліворуч" : style.preferredSide < 0 ? "ухил праворуч" : "ухил убік"),
  ].filter(Boolean).join(" · ");
  return { count: living.length, rows, learned, hasGuards: !!style };
}

function Decisions({ top }: { top: number }) {
  const [{ count, rows, learned, hasGuards }, set] = useState(snapshot);
  useEffect(() => {
    const id = window.setInterval(() => set(snapshot()), 250);
    return () => window.clearInterval(id);
  }, []);
  return createPortal(
    <aside className="pointer-events-none fixed right-4 z-40 w-72 rounded-xl border border-border/20 bg-background/90 px-3 py-2 font-mono text-[11px] text-foreground shadow-md backdrop-blur-md" style={{ top }}>
      <div className="flex justify-between py-1 tracking-wider uppercase">
        <b>AI · Вороги ({count})</b><span className="opacity-65">F8</span>
      </div>
      {hasGuards && <p className="pb-2 opacity-75">{learned ? `Твій стиль · ${learned}` : "Вивчають твій стиль гри"}</p>}
      {rows.map(({ label, action, detail, distance }) => (
        <div className="border-t border-foreground/15 py-2" key={label}>
          <div className="flex items-center gap-2">
            <span className="truncate">{label}</span>
            <span className="shrink-0 opacity-65">{distance} м</span>
            <span className="ml-auto shrink-0 text-primary">{action}</span>
          </div>
          <div className="mt-0.5 opacity-75">{detail}</div>
        </div>
      ))}
    </aside>,
    document.body,
  );
}

export function EnemyDebug({ top }: { top: number }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const toggle = (e: KeyboardEvent) => {
      if (e.code !== "F8" || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      setOpen(value => !value);
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, []);
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap" title="Показати рішення найближчих ворогів">
      <input type="checkbox" className="size-3.5 cursor-pointer accent-primary" checked={open}
        onChange={e => setOpen(e.currentTarget.checked)} onClick={e => { if (e.detail) e.currentTarget.blur(); }} />
      AI · F8
      {open && <Decisions top={top} />}
    </label>
  );
}
