export interface Language {
  code: string
  name: string
  native: string
  google?: string
  group: "India" | "World"
  fonts?: { plain: string; rounded: string; book: string }
}

export const languages: Language[] = [
  { code: "en", name: "English", native: "English", google: "en-US", group: "World" },
  { code: "en-IN", name: "English (India)", native: "English (India)", google: "en-IN", group: "India" },
  { code: "hi", name: "Hindi", native: "हिन्दी", google: "hi-IN", group: "India", fonts: { plain: "Noto Sans Devanagari", rounded: "Baloo 2", book: "Noto Serif Devanagari" } },
  { code: "te", name: "Telugu", native: "తెలుగు", google: "te-IN", group: "India", fonts: { plain: "Noto Sans Telugu", rounded: "Baloo Tammudu 2", book: "Noto Serif Telugu" } },
  { code: "ta", name: "Tamil", native: "தமிழ்", google: "ta-IN", group: "India", fonts: { plain: "Noto Sans Tamil", rounded: "Baloo Thambi 2", book: "Noto Serif Tamil" } },
  { code: "kn", name: "Kannada", native: "ಕನ್ನಡ", google: "kn-IN", group: "India", fonts: { plain: "Noto Sans Kannada", rounded: "Baloo Tamma 2", book: "Noto Serif Kannada" } },
  { code: "ml", name: "Malayalam", native: "മലയാളം", google: "ml-IN", group: "India", fonts: { plain: "Noto Sans Malayalam", rounded: "Baloo Chettan 2", book: "Noto Serif Malayalam" } },
  { code: "mr", name: "Marathi", native: "मराठी", google: "mr-IN", group: "India", fonts: { plain: "Noto Sans Devanagari", rounded: "Baloo 2", book: "Noto Serif Devanagari" } },
  { code: "bn", name: "Bengali", native: "বাংলা", google: "bn-IN", group: "India", fonts: { plain: "Noto Sans Bengali", rounded: "Baloo Da 2", book: "Noto Serif Bengali" } },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી", google: "gu-IN", group: "India", fonts: { plain: "Noto Sans Gujarati", rounded: "Baloo Bhai 2", book: "Noto Serif Gujarati" } },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", google: "pa-IN", group: "India", fonts: { plain: "Noto Sans Gurmukhi", rounded: "Baloo Paaji 2", book: "Noto Serif Gurmukhi" } },
  { code: "ur", name: "Urdu", native: "اردو", google: "ur-IN", group: "India", fonts: { plain: "Noto Sans Arabic", rounded: "Noto Nastaliq Urdu", book: "Noto Nastaliq Urdu" } },
  { code: "es", name: "Spanish", native: "Español", google: "es-ES", group: "World" },
  { code: "fr", name: "French", native: "Français", google: "fr-FR", group: "World" },
  { code: "de", name: "German", native: "Deutsch", google: "de-DE", group: "World" },
  { code: "it", name: "Italian", native: "Italiano", google: "it-IT", group: "World" },
  { code: "pt", name: "Portuguese", native: "Português", google: "pt-BR", group: "World" },
  { code: "nl", name: "Dutch", native: "Nederlands", google: "nl-NL", group: "World" },
  { code: "pl", name: "Polish", native: "Polski", google: "pl-PL", group: "World" },
  { code: "ru", name: "Russian", native: "Русский", google: "ru-RU", group: "World", fonts: { plain: "Noto Sans", rounded: "Nunito", book: "Noto Serif" } },
  { code: "tr", name: "Turkish", native: "Türkçe", google: "tr-TR", group: "World" },
  { code: "ar", name: "Arabic", native: "العربية", google: "ar-XA", group: "World", fonts: { plain: "Noto Sans Arabic", rounded: "Noto Sans Arabic", book: "Noto Naskh Arabic" } },
  { code: "ja", name: "Japanese", native: "日本語", google: "ja-JP", group: "World", fonts: { plain: "Noto Sans JP", rounded: "M PLUS Rounded 1c", book: "Noto Serif JP" } },
  { code: "ko", name: "Korean", native: "한국어", google: "ko-KR", group: "World", fonts: { plain: "Noto Sans KR", rounded: "Gowun Dodum", book: "Noto Serif KR" } },
  { code: "zh", name: "Chinese", native: "中文", google: "cmn-CN", group: "World", fonts: { plain: "Noto Sans SC", rounded: "ZCOOL KuaiLe", book: "Noto Serif SC" } },
  { code: "id", name: "Indonesian", native: "Bahasa Indonesia", google: "id-ID", group: "World" },
]

export const languageNamed = (code: string) => languages.find((l) => l.code === code)

export const googleRussian = new Set(["Aoede", "Charon", "Fenrir", "Kore", "Leda", "Orus", "Puck", "Zephyr"])

export function scriptLanguage(text: string): Language | undefined {
  const counts = new Map<string, number>()
  const RANGES: [RegExp, string][] = [
    [/[\u0900-\u097F]/u, "hi"], [/[\u0980-\u09FF]/u, "bn"], [/[\u0A00-\u0A7F]/u, "pa"], [/[\u0A80-\u0AFF]/u, "gu"],
    [/[\u0B80-\u0BFF]/u, "ta"], [/[\u0C00-\u0C7F]/u, "te"], [/[\u0C80-\u0CFF]/u, "kn"], [/[\u0D00-\u0D7F]/u, "ml"],
    [/[\u0600-\u06FF]/u, "ar"], [/[\u0400-\u04FF]/u, "ru"], [/[\u3040-\u30FF]/u, "ja"], [/[\uAC00-\uD7AF]/u, "ko"], [/[\u4E00-\u9FFF]/u, "zh"],
  ]
  for (const c of text) for (const [re, code] of RANGES) if (re.test(c)) counts.set(code, (counts.get(code) ?? 0) + 1)
  const letters = [...text].filter((c) => /\p{L}/u.test(c)).length
  const [code, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? []
  if (!code || !n || n < letters / 3) return undefined
  const lang = code === "zh" && counts.get("ja") ? "ja" : code === "ar" && /[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06D2]/u.test(text) ? "ur" : code
  return languageNamed(lang)
}
