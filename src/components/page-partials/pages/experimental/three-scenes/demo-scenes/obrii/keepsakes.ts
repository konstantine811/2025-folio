// First-person captions drawn from the portfolio introduction and project
// histories. These stay optional and independent of PIK and the guided tour.
export const captions = {
  start: ["Після зміни", "У 2015 році я працював на заводі. Після зміни сідав за комп’ютер і вчився програмувати. Через півтора року отримав першу роботу веброзробника в Computools."],
  blender: ["Blender", "У Blender я моделюю, налаштовую скелети й анімую персонажів. Серед моїх вправ є робот, керування рухом через драйвери й трава, яку я розсіюю по поверхні."],
  three: ["Three.js", "У дитинстві я вигадував історії в іграх. Тепер сам будую світи у браузері. З окремих дослідів із частинками, хвилями й фізикою виросли інтерактивні сцени на Three.js."],
  kernel: ["8 000 полів", "У Kernel ми мали показати на карті 8 000 полів без затримок. Задача з контурами так мене захопила, що я малював розв’язки на запітнілому вікні тролейбуса."],
  ride: ["На двох колесах", "Одне з моїх хобі — велосипед. За комп’ютером я працюю з маршрутами й картами, а у вільний час люблю сам вирушати в дорогу."],
  quiet: ["Медитація", "Я практикую медитацію. На кораблі я відвів для неї місце серед рослин. Тут можна на хвилину зупинитися й послухати, як рухається повітря."],
  print: ["Моя родина", "Ці дві світлини — з нашого сімейного альбому. Я поставив їх на стіл під полицею з улюбленими книжками, щоб і тут, на орбіті, мати куточок дому."],
  draft: ["Від ескізу до коду", "Я багато вчуся на практиці. Ліворуч — пошук опуклої оболонки для точок на карті. Праворуч — модель із трикутників. Коли працював над DREAM, я створював інтерактивну карту відновлення України."],
  dune: ["Книжки й світи", "Я люблю «Дюну» Френка Герберта й книжки Карлоса Кастанеди. Ще зі школи мене цікавила фізика. У книжках та іграх я знаходив ідеї для власних історій."],
  atomic: ["Книжки й практика", "Серед моїх книжок — «Атомні звички» Джеймса Кліра. Поруч із книжками про код я тримаю зошит для вправ. У радіорубці його розгорнуто на сторінці з геометрією."],
} as const;

export type Keepsake = {
  room: string;
  topic: keyof typeof captions;
  x: number;
  z: number;
  rect: [number, number, number, number];
};

export type Album = { image: CanvasImageSource; notes: Keepsake[] };

export function facingNote(notes: Keepsake[], x: number, z: number, yaw: number, current?: Keepsake) {
  if (z < -19 || z > 11.9) return;
  const room = z < 0 ? "Gallery" : Math.abs(x) < 2.25 ? "Passage"
    : x < 0 ? (z < 5.2 ? "Berth" : "Radio") : (z < 5.2 ? "Garden" : "Cafe");
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  let choice: Keepsake | undefined, best = 0;
  for (const note of notes) {
    if (note.room !== room) continue;
    const dx = note.x - x, dz = note.z - z;
    const d = Math.hypot(dx, dz);
    if (d < .04 || d > (note === current ? 2.53 : 2.35)) continue;
    const alignment = (fx * dx + fz * dz) / d;
    if (alignment < (note === current ? .88 : .935)) continue;
    const score = alignment - .05 * d + (note === current ? .04 : 0);
    if (score > best) { best = score; choice = note; }
  }
  return choice;
}
