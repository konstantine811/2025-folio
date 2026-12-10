import { useEffect, useState } from "react";
import { CARDS } from "../data/cards";
import { COUNTDOWN_S, MAG_SIZE, MAX_HITS, useProcessedStore } from "../store";
import { HORDE_SIZE } from "../experience/horde";

/** Re-render a few times a second while time matters. */
function useTicker(active: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 200);
    return () => window.clearInterval(id);
  }, [active]);
}

const pad = (n: number) => String(Math.floor(n)).padStart(2, "0");

function clock(phase: string, elapsed: number) {
  if (phase === "countdown") return `23:59:${pad(60 - COUNTDOWN_S + elapsed)}`;
  return `00:${pad(elapsed / 60)}:${pad(elapsed % 60)}`;
}

const HINTS: [number, string][] = [
  [0, "ВСІ ДВЕРІ ВІДЧИНЕНО. Службовий вихід — у кінці коридору, ліворуч."],
  [6, "Цілься в голову — одна куля. У тіло — три. Набоїв обмаль."],
  [14, "Вони йдуть на найгучніший звук. Радіо в кімнаті [E] відволіче їх."],
];

export function Hud() {
  const { phase, phaseStartedAt, hits, lastHitAt, radioUntil, readCards, escapeTime, restart, mag, reserve, reloadingUntil, kills } = useProcessedStore();
  useTicker(phase === "countdown" || phase === "chaos");
  const now = performance.now();
  const elapsed = Math.max(0, (now - phaseStartedAt) / 1000);
  const radioLeft = Math.ceil((radioUntil - now) / 1000);
  const hitFlash = now - lastHitAt < 400;
  const hint = [...HINTS].reverse().find(([t]) => elapsed >= t)?.[1];

  return <>
    {(phase === "countdown" || phase === "chaos") && (
      <div className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 text-center font-mono">
        <p className={`text-4xl font-bold tracking-widest ${phase === "chaos" ? "text-[#ff3b2a]" : "text-[#cfe3d3]"}`}>
          {clock(phase, elapsed)}
        </p>
        {phase === "countdown" && <p className="mt-1 text-xs text-white/60">до півночі: {Math.max(0, Math.ceil(COUNTDOWN_S - elapsed))} c</p>}
      </div>
    )}

    {(phase === "countdown" || phase === "chaos") && <>
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/80 shadow-[0_0_2px_black]" />
      <div className="pointer-events-none absolute bottom-24 right-4 text-right font-mono text-white drop-shadow-[0_1px_2px_black]">
        <p className="text-3xl font-bold">{mag}<span className="text-base text-white/50"> / {reserve}</span></p>
        <p className="text-[11px] text-white/60">{reloadingUntil > 0 ? "ПЕРЕЗАРЯДКА…" : mag === 0 ? (reserve > 0 ? "[R] ПЕРЕЗАРЯДИТИ" : "НАБОЇ СКІНЧИЛИСЯ") : `ПМ · ${MAG_SIZE} в магазині`}</p>
        {phase === "chaos" && <p className="mt-1 text-[11px] text-[#ff8a7a]">Оброблено: {kills} / {HORDE_SIZE}</p>}
      </div>
    </>}

    {phase === "chaos" && <>
      <div className="pointer-events-none absolute left-4 top-24 flex gap-1.5">
        {Array.from({ length: MAX_HITS }, (_, i) => (
          <span key={i} className={`h-3 w-8 border border-white/40 ${i < MAX_HITS - hits ? "bg-[#cfe3d3]" : "bg-transparent"}`} />
        ))}
      </div>
      {hint && <p className="pointer-events-none absolute bottom-28 left-1/2 w-[min(90%,40rem)] -translate-x-1/2 text-center font-mono text-sm text-white drop-shadow-[0_1px_2px_black]">{hint}</p>}
      {radioLeft > 0 && <p className="pointer-events-none absolute right-4 top-16 font-mono text-sm text-[#f5d29d]">РАДІО ГРАЄ · {radioLeft} c</p>}
      <div className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${hitFlash ? "opacity-100" : "opacity-0"}`}
        style={{ background: "radial-gradient(circle, transparent 35%, rgba(200,0,0,0.65))" }} />
      <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle, transparent 55%, rgba(80,0,0,0.35))" }} />
    </>}

    {phase === "dead" && (
      <EndScreen title="ОБРОБЛЕНО" titleClass="text-[#ff3b2a]" onRestart={restart}
        lines={["Тепер ти — ще один рядок у картотеці.", "Вони йдуть на звук. Використай це."]} />
    )}
    {phase === "escaped" && (
      <EndScreen title="ТИ ВИЙШОВ" titleClass="text-[#9df5b0]" onRestart={restart}
        lines={[
          `Час після півночі: ${clock("chaos", escapeTime)} · ударів отримано: ${hits} з ${MAX_HITS} · знешкоджено: ${kills}`,
          `Прочитано карток: ${readCards.length} з ${CARDS.length}`,
          "За спиною — триста відчинених дверей. І все, що було за ними.",
        ]} />
    )}
  </>;
}

function EndScreen({ title, titleClass, lines, onRestart }: { title: string; titleClass: string; lines: string[]; onRestart: () => void }) {
  return <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-black/80 font-mono text-[#cfe3d3]">
    <h2 className={`text-5xl font-bold tracking-[0.3em] ${titleClass}`}>{title}</h2>
    {lines.map((line) => <p key={line} className="text-sm text-white/70">{line}</p>)}
    <button onClick={onRestart} className="mt-4 border border-white/40 px-5 py-2 text-sm hover:bg-white/10">[R] Ще раз</button>
  </div>;
}

export function Intro({ onStart }: { onStart: () => void }) {
  return <div className="absolute inset-0 z-20 flex items-center justify-center bg-black p-6 font-mono text-[#cfe3d3]">
    <div className="max-w-2xl space-y-4">
      <p className="text-xs tracking-[0.3em] text-white/50">31.12.1999 · 23:59:50 · ОБ'ЄКТ «СВІТАНОК»</p>
      <p>Ти — Андрій Сірий, програміст. Тебе забрали на блокпосту від дружини й сина і змусили автоматизувати картотеку цього табору.</p>
      <p>Щойно ти вписав у систему один рядок:</p>
      <pre className="border border-[#2fae4f]/40 bg-[#07110a] p-4 text-[#9df5b0]">ЯКЩО РІК = 00 ТО ВІДЧИНИТИ_ВСІ_ДВЕРІ()</pre>
      <p>Опівночі система вирішить, що настав 1900 рік, і відчинить усі замки. <span className="text-[#ff3b2a]">Усі.</span></p>
      <button onClick={onStart} className="mt-2 bg-[#2fae4f] px-5 py-2 font-bold text-[#07110a] hover:bg-[#4cd06c]">[Enter] ВИКОНАТИ</button>
    </div>
  </div>;
}
