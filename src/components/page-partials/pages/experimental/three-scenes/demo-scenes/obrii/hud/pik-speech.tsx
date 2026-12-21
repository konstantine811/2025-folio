import { useTranslation } from "react-i18next";
import { subtitles } from "./english";
import { useEffect, useRef, useState } from "react";
import { Radio } from "lucide-react";
import { pikTopics, pikText, type PikCue, type PikLink } from "../pik/pik-dialogue";

/** `hold` keeps the bubble up while its instruction still applies. */
export function PikSpeech({ link, cue, hold = false }: { link: PikLink; cue?: PikCue; hold?: boolean }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "game" });
  const lines = i18n.language === "en" ? subtitles : pikText;
  const [active, setActive] = useState<PikCue>();
  const last = useRef<{ cue: PikCue; time: number } | null>(null);

  useEffect(() => {
    if (!cue) return;
    const now = performance.now();
    // Don't chatter on zone boundaries. Give the short unlock confirmation
    // time to finish even though the hatch takes only 1.12 s to open.
    const delay = cue === "passage" && link.cue === "unlock" ? 1750
      : cue === "unlock" ? 0 : 190;
    const timer = window.setTimeout(() => {
      if (last.current?.cue === cue && now - last.current.time < 12000) return;
      last.current = { cue, time: now };
      // Only remember a story once its subtitle starts, after higher priority
      // cues and the anti-repeat guard have had a chance to interrupt it.
      const topic = pikTopics.find(t => t.stories.some(story => story === cue));
      if (topic) link.learning?.remember(topic.memory);
      setActive(cue);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [cue, link]);

  useEffect(() => {
    if (!active) return;
    link.cue = active;
    // Switching sound on while the subtitle is visible can start the audio late.
    const finish = () => {
      if (link.speaking) timer = window.setTimeout(finish, 200);
      else setActive(undefined);
    };
    let timer = hold ? 0 : window.setTimeout(finish, Math.max(4900, 1500 + pikText[active].length * 100));
    return () => {
      window.clearTimeout(timer);
      link.cue = undefined;
    };
  }, [active, link, hold]);

  if (!active) return null;
  return <div ref={link.bubble} className="obrii-speech" role="status" aria-atomic="true" lang={i18n.language === "en" ? "en" : "uk"}>
    <div key={active} className="obrii-dialogue">
      <span className="obrii-pik"><i aria-hidden="true" />{t("pik")}</span>
      <span>{lines[active]}</span>
      <Radio className="obrii-radio" size={15} aria-label={t("radioLink")} />
    </div>
    <i className="obrii-leader" aria-hidden="true" />
  </div>;
}
