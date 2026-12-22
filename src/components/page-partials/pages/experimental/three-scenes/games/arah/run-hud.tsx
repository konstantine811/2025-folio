import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Vector3 } from "three";
import { useStore } from "zustand";
import { Radio, TriangleAlert } from "lucide-react";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { useEnemyRoster } from "../level-kit/enemies/level-combat";
import { usePlaySession } from "../level-kit/play-session";
import { ACCESS_KEYS, destination, type Phase } from "./mission";
import type { ArahRun } from "./survival";
import "./mission.css";

// Project the active waypoint after the follow camera has moved. Keep the
// bearing visible when the escape turns the player through 180 degrees.
function Waypoint({ run, phase }: { run: ArahRun; phase: Phase }) {
  const marker = useRef<HTMLDivElement>(null);
  const distance = useRef<HTMLElement>(null);
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const point = destination(phase);
  useEffect(() => {
    if (!point) return;
    const v = new Vector3();
    let metres = -1;
    run.onView = (camera, player) => {
      const node = marker.current;
      if (!node) return;
      const d = Math.hypot(point.x - player.x, point.z - player.z);
      node.hidden = d < (phase === "escape" ? 2.2 : 2.3);
      if (node.hidden) return;
      v.copy(point);
      v.y += 2.45;
      v.applyMatrix4(camera.matrixWorldInverse);
      const behind = v.z > -.1;
      const side = v.x < 0 ? -1 : 1;
      v.applyMatrix4(camera.projectionMatrix);
      const x = behind ? side : v.x;
      // Keep edge arrows at the horizon, clear of the task and score.
      const y = Math.abs(x) > .83 ? 0 : v.y;
      node.dataset.edge = x < -.83 ? "left" : x > .83 ? "right" : "";
      node.style.left = (50 + Math.max(-41.5, Math.min(41.5, x * 50))) + "%";
      node.style.setProperty("--bearing-y", (50 - Math.max(-21, Math.min(26, y * 50))) + "%");
      if (metres !== Math.ceil(d)) {
        metres = Math.ceil(d);
        distance.current!.textContent = t("mission.metres", { count: metres });
      }
    };
    return () => { run.onView = undefined; };
  }, [run, point, t, phase]);
  return point && <div ref={marker} className="arah-bearing" hidden>
    <i /><b ref={distance} />
  </div>;
}

const order: Phase[] = ["signal", "keys", "upload", "escape"];

function Progress({ run, top }: { run: ArahRun; top: number }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const { wave, kills, score, notice, phase, charge, seconds, danger, bonus } = useStore(run.progress);
  const paused = usePlaySession(s => s.playMenu);
  const step = order.indexOf(phase);
  const urgent = phase === "escape" && seconds <= 8;
  if (step < 0 || paused) return null;
  return (
    <div className="arah-mission" style={{ top }} data-phase={phase}>
      <div className="arah-task" role="status" data-urgent={urgent}>
        <div className="arah-stage"><span>0{step + 1} / 04</span> {t("mission.title")}</div>
        <h2>{t("mission.objectives." + phase)}
          {phase === "keys" && <> <strong>{kills} / {ACCESS_KEYS}</strong></>}
          {phase === "escape" && <> <strong>00:{String(seconds).padStart(2, "0")}</strong></>}
        </h2>
        <div>{t("mission.hints." + phase)}</div>
        {phase === "upload" && <progress max={100} value={charge} />}
      </div>
      <div className="arah-run">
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
        {bonus && <div role="status"><span key={bonus.kills}>{t("mission.friendly")} +{bonus.points}</span></div>}
      </div>
      <Waypoint run={run} phase={phase} />
      {danger !== "clear" && <div className="arah-incoming" data-safe={danger === "outside"} role="alert">
        <TriangleAlert size={16} /> {t("mission." + danger)}
      </div>}
      <div className="arah-comms" key={phase} role="status">
        <span><Radio size={14} />{t(phase === "keys" ? "mission.recording" : phase === "escape" ? "mission.factory" : "pik")}</span>
        {t("mission.radio." + phase)}
      </div>
    </div>
  );
}

export function RunHud({ top }: { top: number }) {
  const run = useEnemyRoster(s => s.encounter?.run);
  return run ? <Progress run={run} top={top} /> : null;
}

export function Debrief({ top, onExit, onRetry }: { top: number; onExit: () => void; onRetry?: () => void }) {
  const run = useEnemyRoster(s => s.encounter?.run);
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  useEffect(() => {
    if (document.pointerLockElement) document.exitPointerLock();
    useControlStore.getState().resetControls();
  }, []);
  if (!run) return null;
  const { phase, score, kills, salvaged } = run.progress.getState();
  return <section className="arah-result" data-saved={phase === "saved"} style={{ top }}>
    <div>{t("arah")} / {t("mission.title")}</div>
    <h1>{t("mission.objectives." + phase)}</h1>
    <p>{t("mission.radio." + phase)}</p>
    <dl>
      <div><dt>{t("score")}</dt><dd>{score}</dd></div>
      <div><dt>{t("kills")}</dt><dd>{kills}</dd></div>
      <div><dt>{t("mission.friendly")}</dt><dd>{salvaged}</dd></div>
    </dl>
    <footer>
      {onRetry && <button autoFocus onClick={onRetry}>{t("mission.retry")}</button>}
      <button onClick={onExit}>{t(onRetry ? "back" : "editor")}</button>
    </footer>
  </section>;
}
