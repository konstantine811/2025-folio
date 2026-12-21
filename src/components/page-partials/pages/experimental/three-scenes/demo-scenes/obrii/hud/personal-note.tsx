import { useTranslation } from "react-i18next";
import { notes } from "./english";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BookOpen, X } from "lucide-react";
import { DeckButton } from "./deck-button";
import { captions, type Keepsake } from "../tour/keepsakes";

export function PersonalNote({ note, image }: { note: Keepsake; image: CanvasImageSource }) {
  const [open, setOpen] = useState(false);
  const print = useRef<HTMLCanvasElement>(null);
  const { t, i18n } = useTranslation();
  const [title, text] = (i18n.language === "en" ? notes : captions)[note.topic];
  const [x, y, w, h] = note.rect;
  useLayoutEffect(() => {
    if (!open) return;
    print.current?.getContext("2d")?.drawImage(image, x, y, w, h, 0, 0, w, h);
  }, [image, open, x, y, w, h]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === "Escape") setOpen(false);
      if (e.code === "KeyE") {
        e.preventDefault();
        setOpen(prev => !prev);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return <>
    {open && <aside className="obrii-note" aria-live="polite" aria-labelledby="obrii-note-title">
      <canvas ref={print} width={w} height={h} role="img"
        aria-label={note.topic === "print" ? t("game.photos") : title} />
      <div>
        <span>{t("portfolio.name").toUpperCase()}</span>
        <h2 id="obrii-note-title" className="sci-fi-hero-title">{title}</h2>
        <p>{text}</p>
      </div>
    </aside>}
    <div className="obrii-actions">
      <DeckButton className="obrii-interact" aria-keyshortcuts="E" data-action="read" aria-expanded={open}
        onClick={() => setOpen(prev => !prev)}>
        <kbd>E</kbd>{open ? <X size={17} aria-hidden /> : <BookOpen size={17} aria-hidden />}
        {open ? t("game.close") : title}
      </DeckButton>
    </div>
  </>;
}
