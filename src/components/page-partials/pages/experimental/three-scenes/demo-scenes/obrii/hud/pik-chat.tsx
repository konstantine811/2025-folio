import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { Send, X } from "lucide-react";
import { replyTo, type Reply } from "../pik/pik-chat";
import type { PikLink } from "../pik/pik-dialogue";
import { roomAt } from "../pik/pik-life";
import type { Expedition } from "../ship/expedition";
import { stations } from "../ship/ship-announcements";
import { shipPulse, useShipLife } from "../ship/ship-life";
import { DeckButton } from "./deck-button";

type Turn = { question: string; reply: Reply };

export function PikChat({ link, state, close }: { link: PikLink; state: Expedition; close: () => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "game" });
  const [turns, setTurns] = useState<Turn[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const last = turns[turns.length - 1]?.reply;
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
    input.current?.focus({ preventScroll: true });
  }, [turns]);

  function ask(value: string) {
    const question = value.trim();
    if (!question) return;
    const { alarm, station } = useShipLife.getState();
    const reply = replyTo(question, { state, alarm, english: i18n.language === "en", station: i18n.language === "en" ? stations[station].en : stations[station].title,
      room: roomAt(shipPulse.pilot ?? link.position), profile: link.learning }, last);
    if (reply.style) link.learning?.select(reply.style);
    if (reply.dance) shipPulse.danceUntil = performance.now() / 1000 + 6;
    setTurns(old => [...old.slice(-19), { question, reply }]);
    if (input.current) input.current.value = "";
  }

  return <section className="obrii-actions obrii-chat" aria-label={t("chatPik")}
    onKeyDown={e => {
      e.stopPropagation();
      if (e.key === "Escape") close();
    }}>
    <header>{t("comms")}
      <DeckButton aria-label={t("close")} onClick={close}><X size={16} /></DeckButton>
    </header>
    <div ref={log} role="log" aria-label={t("messages")}>
      {!turns.length && <p>{t("greeting")}</p>}
      {turns.map(({ question, reply }, i) => <div key={i}>
        <p className="obrii-pilot-line">{question}</p><p>{reply.text}</p>
      </div>)}
    </div>
    <div className="obrii-chat-prompts">
      {(last?.next ? ["yes", "later"] : ["where", "mood", "remember", "dance"]).map(q =>
        <button type="button" key={q} onClick={() => ask(t(q))}>{t(q)}</button>)}
    </div>
    <form onSubmit={e => { e.preventDefault(); ask(input.current?.value ?? ""); }}>
      <input ref={input} maxLength={180} autoComplete="off" aria-label={t("message")} placeholder={t("question")} />
      <DeckButton type="submit" aria-label={t("send")}><Send size={16} /></DeckButton>
    </form>
  </section>;
}
