/** Prisoner cards for the Act I sorting-room prototype (fictional people). */
export type PrisonerCard = {
  id: string;
  name: string;
  age: number;
  /** 1 (critical) … 5 (healthy) */
  health: number;
  profession: string;
  origin: string;
  /** What Andrii learns only if he actually reads the card. */
  note: string;
};

export const CARDS: PrisonerCard[] = [
  { id: "0109", name: "Петренко Ігор", age: 44, health: 4, profession: "зварювальник", origin: "Зоряне",
    note: "При затриманні мав при собі фото доньки. Фото вилучено." },
  { id: "0110", name: "Савчук Ніна", age: 29, health: 5, profession: "бухгалтерка", origin: "Зоряне",
    note: "Питає про чоловіка. Відповідь: «уточнюється»." },
  { id: "0111", name: "Козак Степан", age: 67, health: 2, profession: "пенсіонер", origin: "с. Липове",
    note: "Кашель. Просить окуляри, щоб читати." },
  { id: "0112", name: "Мельник Ярина", age: 17, health: 5, profession: "учениця", origin: "Зоряне",
    note: "Неповнолітня. Документи матері не знайдено." },
  { id: "0113", name: "Бойко Олег", age: 38, health: 3, profession: "водій", origin: "траса М-07",
    note: "Затриманий на блокпосту разом із фурою. Вантаж — мандарини." },
  { id: "0114", name: "Ткачук Ганна", age: 52, health: 1, profession: "кухарка", origin: "Зоряне",
    note: "Цукровий діабет. Інсулін закінчився 19.12." },
  { id: "0115", name: "Лисенко Роман", age: 31, health: 4, profession: "електрик", origin: "Об'єкт, персонал",
    note: "Колишній працівник Об'єкта. Причина затримання не вказана." },
  { id: "0116", name: "Гордієнко Віра", age: 74, health: 2, profession: "вчителька", origin: "с. Липове",
    note: "Вчила дітей у сільській школі 41 рік. Записує імена сусідок по камері на зворотах обгорток." },
  { id: "0117", name: "Марта Гнатюк", age: 61, health: 2, profession: "медсестра", origin: "Зоряне",
    note: "Перев'язує інших полонених без дозволу. Двічі попереджена." },
  { id: "0118", name: "Руденко Максим", age: 23, health: 5, profession: "студент", origin: "обласний центр",
    note: "Програміст-любитель. Помічений біля термінала охорони." },
];

export const OLYA_BROADCAST = [
  "…шшш… Говорить «Хвиля сім». Сьогодні двадцяте грудня.",
  "Списки зниклих за минулу добу: Петренко Ігор. Савчук Ніна. Козак Степан. Гордієнко Віра…",
  "Якщо ви бачили когось із них — вийдіть на цю частоту.",
  "Андрію, якщо чуєш — ми вдома. Марко малює тобі нову карту.",
];
