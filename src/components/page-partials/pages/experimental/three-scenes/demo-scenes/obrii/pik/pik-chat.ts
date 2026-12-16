import type { Expedition } from "../ship/expedition";
import type { Personality, PikLearning } from "./pik-learning";
import type { Outing } from "./pik-life";

type Context = {
  state: Expedition;
  alarm: boolean;
  station: string;
  room?: Outing["room"];
  profile?: PikLearning;
};

export type Reply = { text: string; next?: string; style?: Personality; dance?: boolean };
const rooms = {
  "каюті": "На столі між лампою та рамкою лежить журнал зміни. А я все думаю, хто зробив ті фото.",
  "оранжереї": "Бачиш, як листя тягнеться до світла? Мені здається, для них ці лампи і є сонце.",
  "радіорубці": "Тут можна змінити хвилю на приймачі. Хочеш дізнатися, що зараз грає?",
  "кафе": "На столі досі стоять чашки. Тут ніби щойно хтось був.",
  "містку": "Звідси керують кораблем. Якщо впаде тиск, я покажу дорогу до термінала.",
};

export function replyTo(message: string, { state, alarm, station, room, profile }: Context, previous?: Reply): Reply {
  const q = message.trim().toLowerCase().replace(/[?!.,…]+$/u, "");
  if (alarm) return { text: "Впав тиск! Ходімо на місток. На терміналі введи pressure.reset()." };
  if (previous?.next && /^(так|ага|давай|хочу|авжеж|розкажи|чому)$/.test(q)) return { text: previous.next };
  if (previous?.next && /^(ні|не зараз|потім)$/.test(q)) return { text: "Домовились. Я поруч." };
  const style = /^(будь |давай )?(тихіше|менше підказок|стриманим|стриманий)$/.test(q) ? "reserved"
    : /^(більше підказок|підказуй частіше|будь турботливим)$/.test(q) ? "caring"
    : /^(як раніше|звичайний режим|будь врівноваженим)$/.test(q) ? "balanced" : undefined;
  if (style) {
    if (!profile) return { text: "Ще підключаю пам’ять. Повтори за мить." };
    const text = { reserved: "Дам тобі більше часу. Побутиму поруч мовчки.",
      caring: "Гаразд, підказуватиму раніше й частіше.", balanced: "Повертаюся до звичного темпу." };
    return { style, text: text[style] };
  }
  if (/^(пік[ ,]+)?(потанцюй|станцюй|танцюй|давай танцювати)$/.test(q))
    return { dance: true, text: "Стеж за ногами. Цей рух я вивчив під «Далеку орбіту»!" };
  if (/музик|грає|хвил|радіо$/.test(q)) return { text: `Зараз на приймачі «${station}». Моя улюблена — «Далека орбіта». Напиши «потанцюй», покажу дещо.` };
  if (/пам.ята|пам’ят|знаєш про мене|наш досвід/.test(q)) {
    const c = profile?.counts;
    if (!c || !profile) return { text: "Ще підключаю пам’ять." };
    const solo = c.readerSolo + c.portalSolo, helped = c.readerHint + c.portalHint;
    const stories = profile.talks.creatorTalks + profile.talks.pikTalks;
    if (!solo && !helped && !stories) return { text: "Ще знайомимося. Коли дістанемося шлюзу, я подивлюся, чи потрібна тобі підказка." };
    return { text: `У журналі бачу ${solo} проходжень без моєї підказки та ${helped} з підказкою. Історій я розповів ${stories}. Розказати, як це на мене впливає?`,
      next: `Коли ти зупиняєшся, я чекаю близько ${profile.habits.pause} с, а тоді оглядаю кімнату. У радіорубці спершу підійду до ${profile.habits.social ? "приймача" : "монітора"}, якщо шлях вільний.` };
  }
  if (/куди|шлюз|портал|маршрут|що далі|допомож/.test(q)) {
    if (state.door !== "open") return { text: state.door === "locked" ? "Рушай до шлюзу за кріслом. Зчитувач праворуч від дверей." : "Зачекай, поки відкриється шлюз." };
    return { text: state.portal === "off" ? "Пройди коридором і підіймися сходами. Пульт живлення ліворуч від кільця."
      : "Портал працює. Щоб перейти, піднімися в центр кільця." };
  }
  if (/де ми|що тут|що бачиш|що робиш|кімнат|кают/.test(q)) return room
    ? { text: `Ми ${room === "містку" ? "на" : "у"} ${room}. ${rooms[room]}`, next: room === "радіорубці" ? `Зараз грає «${station}».` : undefined }
    : { text: "Я йду за тобою. Зазирнемо до оранжереї? Там я люблю рахувати паростки." };
  if (/як ти|настрій|подобається|характер|любиш/.test(q)) {
    const interest = profile?.habits.social ? "Зараз би послухати музику в радіорубці." : "Хочу ще раз роздивитися показники в радіорубці.";
    return { text: `${profile?.personality === "reserved" ? "Усе добре." : "Радий, що ми летимо разом!"} ${interest} Хочеш змінити мій характер?`,
      next: "Напиши «тихіше», «більше підказок» або «звичайний режим». Це також можна змінити у вкладці ПІКа." };
  }
  if (/привіт|вітаю|добрий|хто ти/.test(q)) return { text: "Привіт, пілоте! Я Пік. Хочеш дізнатися, що я роблю, коли ти відпочиваєш?",
    next: "Зазирни в каюту або оранжерею й трохи постій. Я знайду, що там оглянути." };
  if (/дякую|спасибі/.test(q)) return { text: "Завжди радий допомогти, пілоте." };
  return { text: "Не зовсім зрозумів. Запитай «Де ми?», «Що ти пам’ятаєш?» або «Куди далі?»" };
}
