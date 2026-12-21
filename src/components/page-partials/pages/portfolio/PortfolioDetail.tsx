import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { getProjectsData } from "./Experience/constant";
import ProjectSlideOver from "./ProjectSlideOver";

// Keep the site's full case studies and lazy galleries off the scroll path.
// A modal dialog takes care of Escape, focus trapping and focus restoration.
export default function PortfolioDetail({ id, close }: { id: string; close: () => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const project = getProjectsData(t)[id];
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none border-0 bg-transparent p-0 text-foreground backdrop:bg-transparent" aria-label={project.title} ref={dialog} onCancel={close} data-lenis-prevent>
      <ProjectSlideOver project={project} isOpen onClose={close} />
    </dialog>
  );
}
