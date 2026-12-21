import { useTranslation } from "react-i18next";
import { AudioLines, CircleAlert, LoaderCircle, VolumeX } from "lucide-react";
import { DeckButton } from "../hud/deck-button";
import type { SoundStatus } from "./use-deck-sound";

const icons = { off: VolumeX, loading: LoaderCircle, on: AudioLines, error: CircleAlert };

export function SoundButton({ status, toggle }: { status: SoundStatus; toggle: () => void }) {
  const { t } = useTranslation();
  const label = t(`portfolio.tour.sound.${status}`);
  const Icon = icons[status];
  return (
    <DeckButton className="obrii-audio" aria-label={label} title={label}
      aria-pressed={status === "on"} aria-busy={status === "loading"} onClick={toggle}>
      <Icon size={16} aria-hidden="true" />
    </DeckButton>
  );
}
