import type { Expedition } from "../ship/expedition";

export const personalities = {
  balanced: { name: "Врівноважений", delay: 0, repeat: 35, energy: 1, description: "Підлаштовує підказки під твій темп і коментує події на кораблі." },
  caring: { name: "Турботливий", delay: -1, repeat: 25, energy: 1.45, description: "Підказує раніше, частіше нагадує й активніше жестикулює." },
  reserved: { name: "Стриманий", delay: 2, repeat: 55, energy: .5, description: "Дає більше часу на самостійні рішення й пропускає побутові коментарі." },
} as const;
export type Personality = keyof typeof personalities;
export type Topic = "creatorTalks" | "pikTalks";
export type Change = { counter: Outcome | Topic } | { personality: Personality };
export type Objective = "reader" | "portal";
export type Outcome = `${Objective}${"Solo" | "Hint"}`;
export const emptyCounts = { readerSolo: 0, readerHint: 0, portalSolo: 0, portalHint: 0 };
export type Counts = Record<Outcome, number>;

export type Forecast = Record<Objective, number>;
export const minExamples = 3;

function delayFromBalance(balance: number) {
  return 4 + balance * (balance > 0 ? 3 : 1.5);
}

/** Keep the two objectives independent. Two neutral observations soften the
 * first few updates. The default is 4s, with a 2.5–7s range. */
export function hintDelay(counts: Counts, goal: Objective) {
  const solo = counts[`${goal}Solo`], hint = counts[`${goal}Hint`];
  return delayFromBalance((solo - hint) / (2 + solo + hint));
}

export class PikLearning {
  counts: Counts = { ...emptyCounts };
  private previous?: Expedition;
  private shown?: Objective;
  personality: Personality = "balanced";
  talks = { creatorTalks: 0, pikTalks: 0 };
  private save?: (change: Change) => void;

  readonly rhythm: number;
  private readonly initiative: number;
  private readonly music: number;

  constructor(save?: (change: Change) => void, account = "") {
    // Stable across devices without storing an extra identifier or changing
    // the cloud schema. Experience can outweigh the initial preference.
    let seed = 0;
    for (const char of account) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
    this.rhythm = account ? .9 + (seed % 201) / 1000 : 1;
    this.initiative = account ? (seed >>> 8) % 5 - 2 : 0;
    this.music = account ? ((seed >>> 16) % 201 - 100) / 120 : 0;
    this.save = save;
  }

  get traits() { return personalities[this.personality]; }

  // A player's chosen temperament stays in charge. Shared experiences
  // gradually change initiative and what catches PIK's attention.
  get habits() {
    const { readerSolo, portalSolo, readerHint, portalHint } = this.counts;
    const { pikTalks, creatorTalks } = this.talks;
    const social = pikTalks + this.music > creatorTalks;
    const independence = readerSolo + portalSolo - readerHint - portalHint;
    const pause = Math.round(12 - this.initiative + this.traits.delay * 2 - Math.max(-3, Math.min(3, independence))
      - Math.min(2, (pikTalks + creatorTalks) / 3));
    return { social, pause, interest: social ? "Музика й розмови" : "Техніка й спостереження" };
  }

  private forecast?: Forecast;
  modelState: "collecting" | "training" | "ready" | "fallback" = "collecting";

  samples(goal: Objective) {
    return this.counts[`${goal}Solo`] + this.counts[`${goal}Hint`];
  }

  get trainingKey() {
    const c = this.counts;
    return [c.readerSolo, c.readerHint, c.portalSolo, c.portalHint].join("/");
  }

  acceptForecast(key: string, forecast: Forecast | null) {
    if (key !== this.trainingKey) return;
    const valid = (v: number) => Number.isFinite(v) && v >= 0 && v <= 1;
    this.forecast = forecast && valid(forecast.reader) && valid(forecast.portal) ? forecast : undefined;
    this.modelState = this.forecast ? "ready" : "fallback";
  }

  prediction(goal: Objective) {
    if (this.modelState === "ready" && this.samples(goal) >= minExamples) return this.forecast?.[goal];
  }

  delayFor(goal: Objective) {
    const probability = this.prediction(goal);
    const baseline = hintDelay(this.counts, goal);
    // Phase in the prediction and cap its correction to one second.
    const weight = Math.min(1, this.samples(goal) / 8);
    const correction = probability === undefined ? 0
      : Math.max(-1, Math.min(1, (delayFromBalance(probability * 2 - 1) - baseline) * weight));
    return Math.max(2, baseline + correction + this.traits.delay);
  }

  select(personality: Personality) {
    if (this.personality === personality) return;
    this.personality = personality;
    this.save?.({ personality });
  }

  remember(topic: Topic) {
    this.talks[topic]++;
    this.save?.({ counter: topic });
  }

  // Old documents only have the four objective counters.
  restore(data: Partial<Counts & Record<Topic, number> & { personality: Personality }>) {
    const { personality = "balanced", creatorTalks = 0, pikTalks = 0, ...counts } = data;
    this.personality = personality;
    this.talks = { creatorTalks, pikTalks };
    this.counts = { ...emptyCounts, ...counts };
  }

  // A turn interrupted before the arm lifts does not count as help.
  pointed(goal: Objective) {
    this.shown = goal;
  }

  observe(state: Expedition) {
    const prev = this.previous;
    this.previous = state;
    if (!prev || prev === state) return;
    const unlocked = (prev.door === "locked" || prev.door === "approaching")
      && (state.door === "opening" || state.door === "open");
    const powered = prev.portal === "off" && state.portal !== "off";
    if (!unlocked && !powered) return;
    const goal = unlocked ? "reader" : "portal";
    const outcome: Outcome = `${goal}${this.shown === goal ? "Hint" : "Solo"}`;
    this.shown = undefined;
    this.counts[outcome]++;
    this.save?.({ counter: outcome });
  }
}
