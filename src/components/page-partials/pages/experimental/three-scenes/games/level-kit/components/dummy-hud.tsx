import { useDummyBlow } from "../enemies/dummy-settings";

const TONE = { "стоїть": "text-emerald-400", "відступає": "text-amber-300", "відлітає": "text-red-400", "падає": "text-red-400", "лежить": "text-red-400" };

/** The latest blow on a training dummy: where, how hard and what it did. */
export function DummyHud() {
  const { blow, series, total } = useDummyBlow();
  if (!blow) return null;
  const poise = Math.round(blow.poise * 100);
  return (
    <div className="pointer-events-none absolute top-16 left-4 w-56 rounded-xl border border-white/10 bg-black/60 px-3.5 py-3 text-xs text-white backdrop-blur-md" data-dummy-hud>
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-white/60">{blow.name}</span>
        <span className={`font-medium ${TONE[blow.result]}`}>{blow.result}</span>
      </div>
      <p className="mt-1 text-sm font-medium">{blow.weapon}</p>
      <p className="text-white/70">{blow.part}</p>
      <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-0.5 tabular-nums">
        <dt className="text-white/60">Поштовх</dt><dd>{Math.round(blow.impulse)} Н·с</dd>
        <dt className="text-white/60">Шкода</dt><dd>{Math.round(blow.damage)}</dd>
        <dt className="text-white/60">Серія</dt><dd>{series} уд. · {Math.round(total)} HP</dd>
      </dl>
      <div className="mt-2 flex items-center gap-2 text-white/60">
        Рівновага
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/15">
          <div className="h-full rounded-full transition-[width]" style={{ width: poise + "%", background: poise > 50 ? "#34d399" : poise > 20 ? "#fcd34d" : "#f87171" }} />
        </div>
      </div>
    </div>
  );
}
