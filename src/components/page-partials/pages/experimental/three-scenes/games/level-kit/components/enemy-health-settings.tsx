import { RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { enemyStartingHealth, HIT_DAMAGE, MAX_HP } from "../enemies/level-combat";
import { EnemyExperience } from "../enemies/enemy-learning";
import { useLevelEditorStore } from "../use-level-editor-store";
import { Row, ScrubField, Section } from "./details-ui";

export function EnemyHealthSettings() {
  const health = useLevelEditorStore((s) => enemyStartingHealth(s.level.enemyHealth));
  const setHealth = useLevelEditorStore((s) => s.setEnemyHealth);
  const levelId = useLevelEditorStore((s) => s.level.id);
  const [remembered, setRemembered] = useState(false);
  useEffect(() => setRemembered(EnemyExperience.load(levelId).hasData), [levelId]);
  const resetLabel = `Відновити ${MAX_HP} HP для всіх ворогів`;

  return (
    <Section title="Усі вороги рівня (Enemy)">
      <Row label="Здоров’я">
        <ScrubField
          label="HP"
          labelClass="bg-rose-600"
          ariaLabel="Здоров’я всіх ворогів"
          value={health}
          step={1}
          onChange={setHealth}
        />
        <button
          type="button"
          title={resetLabel}
          aria-label={resetLabel}
          className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
          disabled={health === MAX_HP}
          onClick={() => setHealth(MAX_HP)}
        >
          <RotateCcw className="size-3.5" />
        </button>
      </Row>
      <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
        Влучань до загибелі — {Math.ceil(health / HIT_DAMAGE)} · по {HIT_DAMAGE} HP
      </p>
      <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
        <span className="text-muted-foreground" title="Вороги запам’ятовують твій стиль гри в цьому браузері для кожного рівня окремо">
          Пам’ять AI · {remembered ? "збережено" : "порожня"}
        </span>
        <button
          type="button"
          className="rounded border border-border/30 px-2 py-1 hover:bg-accent disabled:opacity-40"
          aria-label="Скинути пам’ять AI для цього рівня"
          disabled={!remembered}
          onClick={() => { if (EnemyExperience.forget(levelId)) setRemembered(false); }}
        >
          Скинути
        </button>
      </div>
    </Section>
  );
}
