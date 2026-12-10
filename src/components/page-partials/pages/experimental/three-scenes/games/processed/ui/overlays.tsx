import { ReactNode, useState } from "react";
import { CARDS, OLYA_BROADCAST } from "../data/cards";
import { useProcessedStore } from "../store";

function Frame({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  const close = useProcessedStore((s) => s.close);
  return <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/70 p-4">
    <div className={`flex max-h-full w-full flex-col overflow-hidden border border-[#2fae4f]/40 bg-[#07110a] font-mono text-[#9df5b0] shadow-[0_0_40px_rgba(47,174,79,0.15)] ${wide ? "max-w-4xl" : "max-w-xl"}`}>
      <div className="flex items-center justify-between border-b border-[#2fae4f]/30 px-4 py-2 text-xs tracking-widest">
        <span>{title}</span>
        <button onClick={close} className="text-[#9df5b0]/60 hover:text-[#9df5b0]">[Esc] ЗАКРИТИ</button>
      </div>
      <div className="min-h-0 overflow-auto p-4">{children}</div>
    </div>
  </div>;
}

function CardsOverlay() {
  const { readCards, markRead, phase } = useProcessedStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const card = CARDS.find((c) => c.id === openId);

  return <Frame title={phase === "chaos" ? "СТОС КАРТОК · ВОНИ ЙДУТЬ" : "СТОС КАРТОК · СЬОГОДНІШНЯ ПАРТІЯ"} wide>
    <div className="flex flex-col gap-4 md:flex-row">
      <ul className="space-y-1 text-sm md:w-56">
        {CARDS.map((c) => (
          <li key={c.id}>
            <button onClick={() => { setOpenId(c.id); markRead(c.id); }}
              className={`w-full px-2 py-1 text-left hover:bg-[#2fae4f]/15 ${openId === c.id ? "bg-[#2fae4f]/20" : ""}`}>
              №{c.id} {readCards.includes(c.id) ? c.name : "· · ·"}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex-1">
        {card ? (
          <article className="rotate-[-0.6deg] bg-[#e8e0c6] p-6 font-mono text-[#2a251c] shadow-lg">
            <header className="mb-4 flex justify-between border-b border-[#2a251c]/40 pb-2 text-xs">
              <span>ОБЛІКОВА КАРТКА</span><span>№ {card.id}</span>
            </header>
            <dl className="grid grid-cols-[8rem_1fr] gap-y-1 text-sm">
              <dt>ПІБ:</dt><dd className="font-bold">{card.name}</dd>
              <dt>Вік:</dt><dd>{card.age}</dd>
              <dt>Стан (1–5):</dt><dd>{card.health}</dd>
              <dt>Фах:</dt><dd>{card.profession}</dd>
              <dt>Звідки:</dt><dd>{card.origin}</dd>
            </dl>
            <p className="mt-4 border-t border-dashed border-[#2a251c]/40 pt-3 text-sm italic">{card.note}</p>
          </article>
        ) : <p className="text-sm text-[#9df5b0]/60">Оберіть картку. За кожним рядком — людина.</p>}
      </div>
    </div>
  </Frame>;
}

function RadioOverlay() {
  return <Frame title="РАДІОПРИЙМАЧ «ОКЕАН» · 7.15 МГц">
    <div className="space-y-3 text-sm">
      {OLYA_BROADCAST.map((line, i) => <p key={i} className={i === OLYA_BROADCAST.length - 1 ? "text-[#f5d29d]" : ""}>{line}</p>)}
    </div>
  </Frame>;
}

function MessageOverlay() {
  const message = useProcessedStore((s) => s.message);
  return <Frame title="">
    <p className="text-sm">{message}</p>
  </Frame>;
}

export function Overlays() {
  const overlay = useProcessedStore((s) => s.overlay);
  if (overlay === "cards") return <CardsOverlay />;
  if (overlay === "radio") return <RadioOverlay />;
  if (overlay === "message") return <MessageOverlay />;
  return null;
}
