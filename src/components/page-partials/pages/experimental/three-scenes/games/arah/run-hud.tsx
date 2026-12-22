import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { useEnemyRoster } from "../level-kit/enemies/level-combat";
import type { ArahRun } from "./survival";

function Progress({ run, top }: { run: ArahRun; top: number }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const { wave, kills, score, notice } = useStore(run.progress);
  return (
    <div className="arah-run" style={{ top: top + 14 }}>
      <dl>
        <div><dt>{t("wave")}</dt><dd>{wave}</dd></div>
        <div><dt>{t("kills")}</dt><dd>{kills}</dd></div>
        <div><dt>{t("score")}</dt><dd>{score}</dd></div>
      </dl>
      <div role="status">
        {notice && <span key={notice.id + "-" + (notice.healed ?? 0)}>
          ✚ {notice.healed ? t("medkitHeal", { amount: notice.healed }) : t("medkitDropped")}
        </span>}
      </div>
    </div>
  );
}

export function RunHud({ top }: { top: number }) {
  const run = useEnemyRoster(s => s.encounter?.run);
  return run ? <Progress run={run} top={top} /> : null;
}
