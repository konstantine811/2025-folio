import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight } from "lucide-react";
import DialogContact from "@/components/page-partials/pages/portfolio/DialogContact/DialogContact";
import { getProjectsData } from "@/components/page-partials/pages/portfolio/Experience/constant";
import ProjectSlideOver from "@/components/page-partials/pages/portfolio/ProjectSlideOver";
import { SciFiHeroTitle } from "../../sci-fi/sci-fi-typography";
import { DeckButton } from "../hud/deck-button";
import type { Station } from "./journey";
import { chapterTitle, chapterCopy, chapterKey } from "./portfolio-route";
import "./portfolio.css";

export function PortfolioIntro() {
  const { t } = useTranslation();
  const title = t("portfolio.title").split(/\s*<br\s*\/?>\s*/i);
  const name = t("portfolio.name");
  const words = t("portfolio.tour.intro").split(" ");
  return (
    <section className="obrii-intro">
      <div className="obrii-byline">
        <span key={name} style={{ "--letters": name.length } as CSSProperties}>{name}</span>
      </div>
      <SciFiHeroTitle lines={title} autoPlay={false} />
      <div className="obrii-intro-info">
        <p className="sci-fi-matrix-type">
          {words.map((word, i) => (
            <span key={i} style={{ "--word": i / Math.max(1, words.length - 1) } as CSSProperties}>
              {i > 0 && " "}{word}
            </span>
          ))}
          <span className="sci-fi-matrix-cursor" aria-hidden>▌</span>
        </p>
        <dl>
          <div><dt>{t("portfolio.tour.fields")}</dt><dd>8 000+</dd></div>
          <div><dt>{t("portfolio.tour.sites")}</dt><dd>2 000+</dd></div>
          <div><dt>{t("portfolio.tour.engine")}</dt><dd>3D</dd></div>
        </dl>
      </div>
    </section>
  );
}

export type PortfolioPanel = "contact" | { project: string };

export function PortfolioCaption({ station, open, contactOpen }: {
  station: Station; open: (panel?: PortfolioPanel) => void; contactOpen: boolean;
}) {
  const { t } = useTranslation();
  const { module: chapter } = station;
  const offer = "offer" in chapter;
  const study = offer ? chapter.example : chapter.study;
  const key = chapterKey(chapter);
  const studyLabel = offer ? key + ".example"
    : study === "ixlayer_landing" ? "portfolio.tour.landing" : "portfolio.tour.study";
  const { topic, summary } = chapterCopy(chapter, t);
  const title = chapterTitle(chapter, t);
  return (
    <section className={offer ? "obrii-chapter obrii-offer" : "obrii-chapter"}>
      <div className="obrii-topic">
        <span>{chapter.id}</span> {topic}
        {study && (
          <DeckButton aria-haspopup="dialog" onClick={() => open({ project: study })}>
            {t(studyLabel)}
          </DeckButton>
        )}
      </div>
      <h2 className="sci-fi-hero-title">
        {offer ? title : (
          <button type="button" aria-haspopup="dialog" onClick={() => open({ project: chapter.work })}
            aria-label={title + " · " + t("portfolio.tour.project")}>
            {title}<ArrowUpRight aria-hidden="true" />
          </button>
        )}
      </h2>
      <p className="sci-fi-matrix-type">
        {summary}<span className="sci-fi-matrix-cursor" aria-hidden>▌</span>
      </p>
      {offer && (
        <DialogContact
          open={contactOpen}
          onOpenChange={show => open(show ? "contact" : undefined)}
          title={t(key + ".contactTitle")}
          description={t(key + ".contactIntro")}
          messagePlaceholder={t(key + ".placeholder")}
          trigger={
            <DeckButton selected className="obrii-discuss">
              {t(key + ".action")}<ArrowUpRight aria-hidden="true" />
            </DeckButton>
          }
        />
      )}
    </section>
  );
}

// Keep the site's full case studies and lazy galleries off the scroll path.
// A modal dialog takes care of Escape, focus trapping and focus restoration.
export function PortfolioDetail({ id, close }: { id: string; close: () => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const project = getProjectsData(t)[id];
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog className="obrii-detail" aria-label={project.title} ref={dialog} onCancel={close} data-lenis-prevent>
      <ProjectSlideOver project={project} isOpen onClose={close} />
    </dialog>
  );
}
