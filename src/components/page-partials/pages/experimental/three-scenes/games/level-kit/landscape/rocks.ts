export const rockShapes = {
  boulder: "Валун", slabs: "Плити", pillar: "Стовп",
  ridge: "Гребінь", arch: "Арка", cluster: "Розсип", cliff: "Урвище", crag: "Скеля для лазіння",
};
export const rockBiomes = { desert: "Пустеля", winter: "Зима", forest: "Ліс", basalt: "Базальт", ice: "Лід" };
export const rockSizes = { S: 0.45, M: 1, L: 2.2 };

export type RockSettings = {
  shape: keyof typeof rockShapes;
  biome: keyof typeof rockBiomes;
  size: keyof typeof rockSizes;
  seed: number;
  erosion: number;
  debris: number;
  coverage: number;
  tilt: number;
};

export const rockShapeKeys = Object.keys(rockShapes) as RockSettings["shape"][];

export function rockSettings(input?: Partial<RockSettings>): RockSettings {
  function number(value: number | undefined, fallback: number, min = 0, max = 100) {
    return value !== undefined && Number.isFinite(value)
      ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
  }
  return {
    shape: input?.shape && Object.prototype.hasOwnProperty.call(rockShapes, input.shape) ? input.shape : "boulder",
    biome: input?.biome && Object.prototype.hasOwnProperty.call(rockBiomes, input.biome) ? input.biome : "desert",
    size: input?.size && Object.prototype.hasOwnProperty.call(rockSizes, input.size) ? input.size : "M",
    seed: number(input?.seed, 173, 0, 99999999),
    erosion: number(input?.erosion, 65),
    debris: number(input?.debris, 50),
    coverage: number(input?.coverage, 55),
    tilt: number(input?.tilt, 0, -35, 35),
  };
}

export function newRockSeed() {
  return Math.floor(Math.random() * 1e8);
}
