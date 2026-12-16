import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { CircleAlert, Headphones, LoaderCircle, Volume2, VolumeX } from "lucide-react";
import { DeckButton } from "../hud/deck-button";
import type { SoundStatus } from "./use-deck-sound";

const icons = { off: VolumeX, loading: LoaderCircle, on: Volume2, error: CircleAlert };

export function SoundChoice({ choose }: { choose: (enabled: boolean) => void }) {
  const { t } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    // Tab reaches the choices first. A held Enter or Space cannot opt into sound.
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section className="obrii-sound-choice" aria-labelledby="obrii-sound-title">
      <div className="sci-fi-scanline" aria-hidden="true" />
      <div className="obrii-sound-menu">
        <h2 ref={heading} tabIndex={-1} className="sci-fi-hero-title" id="obrii-sound-title">
          {t("portfolio.tour.sound.title")}
        </h2>
        <div className="obrii-sound-options">
          <DeckButton selected onClick={() => choose(true)}>
            <Volume2 size={16} aria-hidden="true" />{t("portfolio.tour.sound.with")}
          </DeckButton>
          <DeckButton onClick={() => choose(false)}>
            <VolumeX size={16} aria-hidden="true" />{t("portfolio.tour.sound.without")}
          </DeckButton>
        </div>
        <p><Headphones size={15} aria-hidden="true" />{t("portfolio.tour.sound.headphones")}</p>
      </div>
    </section>
  );
}

export function SoundButton({ status, toggle }: { status: SoundStatus; toggle: () => void }) {
  const { t } = useTranslation();
  const label = t(`portfolio.tour.sound.${status}`);
  const Icon = icons[status];
  return (
    <DeckButton className="obrii-audio" aria-label={label} title={label}
      aria-pressed={status === "on"} aria-busy={status === "loading"} onClick={toggle}>
      <Icon size={15} aria-hidden="true" />
    </DeckButton>
  );
}
