import type { Expedition } from "../ship/expedition";
import type { Personality, PikLearning } from "./pik-learning";
import type { Outing } from "./pik-life";

type Context = {
  state: Expedition;
  alarm: boolean;
  english?: boolean;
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

const englishRooms: Record<keyof typeof rooms, string> = {
  "каюті": "We’re in the cabin. The shift log is between the lamp and the frame. I still wonder who took those photos.",
  "оранжереї": "We’re in the greenhouse. See the leaves reaching for the light? Those lamps are their sun.",
  "радіорубці": "We’re in the radio room. You can tune the receiver here. Want to know what’s playing?",
  "кафе": "We’re in the café. There are still cups on the table. Looks like someone just left.",
  "містку": "We’re on the bridge. If the pressure drops, I’ll show you the terminal.",
};

export function replyTo(message: string, { state, alarm, station, room, profile, english: en }: Context, previous?: Reply): Reply {
  const q = message.trim().toLowerCase().replace(/[?!.,…]+$/u, "");
  if (alarm) return { text: en ? "Pressure is dropping! Head to the bridge and enter pressure.reset() at the terminal." : "Впав тиск! Ходімо на місток. На терміналі введи pressure.reset()." };
  if (previous?.next && /^(yes|sure|go ahead|tell me|так|ага|давай|хочу|авжеж|розкажи|чому)$/.test(q)) return { text: previous.next };
  if (previous?.next && /^(no|not now|later|ні|не зараз|потім)$/.test(q)) return { text: en ? "All right. I’ll be here." : "Домовились. Я поруч." };
  const style = /^(будь |давай )?(quiet|quieter|fewer hints|тихіше|менше підказок|стриманим|стриманий)$/.test(q) ? "reserved"
    : /^(more hints|більше підказок|підказуй частіше|будь турботливим)$/.test(q) ? "caring"
    : /^(normal mode|balanced|як раніше|звичайний режим|будь врівноваженим)$/.test(q) ? "balanced" : undefined;
  if (style) {
    if (!profile) return { text: en ? "My memory is still loading. Try again in a moment." : "Ще підключаю пам’ять. Повтори за мить." };
    const text = { reserved: en ? "I’ll give you more time and stay close." : "Дам тобі більше часу. Побутиму поруч мовчки.",
      caring: en ? "I’ll give hints sooner and more often." : "Гаразд, підказуватиму раніше й частіше.", balanced: en ? "Back to my usual pace." : "Повертаюся до звичного темпу." };
    return { style, text: text[style] };
  }
  if (/^((?:pik|пік)[ ,]+)?(dance|let’s dance|потанцюй|станцюй|танцюй|давай танцювати)$/.test(q))
    return { dance: true, text: en ? "Watch my feet. I learned this move to Distant Orbit!" : "Стеж за ногами. Цей рух я вивчив під «Далеку орбіту»!" };
  if (/music|playing|station|radio|музик|грає|хвил|радіо$/.test(q)) return { text: en ? `You’re listening to ${station}. My favorite is Distant Orbit. Type “dance” and I’ll show you something.` : `Зараз на приймачі «${station}». Моя улюблена — «Далека орбіта». Напиши «потанцюй», покажу дещо.` };
  if (/remember|memory|know about me|пам.ята|пам’ят|знаєш про мене|наш досвід/.test(q)) {
    const c = profile?.counts;
    if (!c || !profile) return { text: en ? "My memory is still loading." : "Ще підключаю пам’ять." };
    const solo = c.readerSolo + c.portalSolo, helped = c.readerHint + c.portalHint;
    const stories = profile.talks.creatorTalks + profile.talks.pikTalks;
    if (!solo && !helped && !stories) return { text: en ? "We’ve only just met. At the airlock I’ll see if you need a hint." : "Ще знайомимося. Коли дістанемося шлюзу, я подивлюся, чи потрібна тобі підказка." };
    if (en) return { text: `My log shows ${solo} runs on your own and ${helped} with hints. I’ve told you ${stories} stories. Want to know how that affects me?`,
      next: `When you stop, I wait about ${profile.habits.pause} s before exploring. In the radio room I’ll check the ${profile.habits.social ? "receiver" : "monitor"} first if the way is clear.` };
    return { text: `У журналі бачу ${solo} проходжень без моєї підказки та ${helped} з підказкою. Історій я розповів ${stories}. Розказати, як це на мене впливає?`,
      next: `Коли ти зупиняєшся, я чекаю близько ${profile.habits.pause} с, а тоді оглядаю кімнату. У радіорубці спершу підійду до ${profile.habits.social ? "приймача" : "монітора"}, якщо шлях вільний.` };
  }
  if (/where (to|next|should)|airlock|portal|route|what.s next|help|куди|шлюз|портал|маршрут|що далі|допомож/.test(q)) {
    if (state.door === "locked") return { text: en
      ? "Go to the airlock behind the chair. The reader is to the right of the door."
      : "Рушай до шлюзу за кріслом. Зчитувач праворуч від дверей." };
    if (state.door !== "open") return { text: en ? "Wait for the airlock to open." : "Зачекай, поки відкриється шлюз." };
    if (state.portal === "off") return { text: en
      ? "Follow the corridor and take the stairs. The power console is to the left of the ring."
      : "Пройди коридором і підіймися сходами. Пульт живлення ліворуч від кільця." };
    return { text: en ? "The portal is online. Climb into the center of the ring." : "Портал працює. Щоб перейти, піднімися в центр кільця." };
  }
  if (/where are we|where am i|what do you see|room|cabin|де ми|що тут|що бачиш|що робиш|кімнат|кают/.test(q)) {
    if (!room) return { text: en ? "I’m following you. Shall we visit the greenhouse? I like counting sprouts there."
      : "Я йду за тобою. Зазирнемо до оранжереї? Там я люблю рахувати паростки." };
    const playing = en ? `Now playing ${station}.` : `Зараз грає «${station}».`;
    return { text: en ? englishRooms[room] : `Ми ${room === "містку" ? "на" : "у"} ${room}. ${rooms[room]}`,
      next: room === "радіорубці" ? playing : undefined };
  }
  if (/how are you|mood|personality|what do you like|як ти|настрій|подобається|характер|любиш/.test(q)) {
    if (en) return { text: `${profile?.personality === "reserved" ? "I’m fine." : "Glad we’re flying together!"} ${profile?.habits.social ? "I’d love some music." : "I’d like to check the monitors again."} Want to change my personality?`,
      next: "Type “quieter”, “more hints” or “normal mode”. You can also change my personality in Settings." };
    const interest = profile?.habits.social ? "Зараз би послухати музику в радіорубці." : "Хочу ще раз роздивитися показники в радіорубці.";
    return { text: `${profile?.personality === "reserved" ? "Усе добре." : "Радий, що ми летимо разом!"} ${interest} Хочеш змінити мій характер?`,
      next: "Напиши «тихіше», «більше підказок» або «звичайний режим». Це також можна змінити у вкладці ПІКа." };
  }
  if (/hello|^hi$|hey|who are you|привіт|вітаю|добрий|хто ти/.test(q)) return { text: en ? "Hello, pilot! I’m Pik. Want to know what I do when you take a break?" : "Привіт, пілоте! Я Пік. Хочеш дізнатися, що я роблю, коли ти відпочиваєш?",
    next: en ? "Stop by the cabin or the greenhouse and stand still for a bit. I’ll find something to inspect." : "Зазирни в каюту або оранжерею й трохи постій. Я знайду, що там оглянути." };
  if (/thanks|thank you|дякую|спасибі/.test(q)) return { text: en ? "Happy to help, pilot." : "Завжди радий допомогти, пілоте." };
  return { text: en ? "I didn’t catch that. Try “Where are we?”, “What do you remember?” or “Where next?”" : "Не зовсім зрозумів. Запитай «Де ми?», «Що ти пам’ятаєш?» або «Куди далі?»" };
}
