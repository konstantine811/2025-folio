/** The full Forma text encoder expects an English description. Keep translation
 * on the user's device and never send the prompt to a remote translation API. */
const pair = { sourceLanguage: "uk", targetLanguage: "en" };
type TranslatorAPI = {
  availability: (options: typeof pair) => Promise<string>;
  create: (options: typeof pair & { signal: AbortSignal }) => Promise<{
    translate: (text: string, options: { signal: AbortSignal }) => Promise<string>;
    destroy: () => void;
  }>;
};

export async function englishPrompt(prompt: string, signal: AbortSignal) {
  const api = (globalThis as { Translator?: TranslatorAPI }).Translator;
  const unavailable = "Локальний переклад недоступний. Введіть опис англійською або виберіть «За позами».";
  if (!api || await api.availability(pair).catch(() => "unavailable") === "unavailable") throw new Error(unavailable);
  const translator = await api.create({ ...pair, signal }).catch(() => null);
  if (!translator) throw new Error(unavailable);
  try {
    const text = await translator.translate(prompt, { signal }).catch(() => "");
    if (!text || /[а-яіїєґ]/i.test(text)) throw new Error(unavailable);
    if (text.length > 400) throw new Error("Скоротіть опис до 400 символів після перекладу.");
    return text;
  } finally {
    translator.destroy();
  }
}
