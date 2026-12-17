/**
 * UI translation: Indonesian (the source text) and Mandarin.
 *
 * The Indonesian text itself is the key: write `t("Simpan")`, or with values
 * `t("{n} baris disimpan.", { n: rows.length })`. Mandarin comes from the dictionaries in
 * `lib/i18n/zh/`; text without a translation falls back to Indonesian.
 *
 * Only the app's own words are translated (labels, buttons, messages, guides). Data typed by users
 * (names, notes, account names) and Excel / CSV / PDF files stay as they are, so imports keep working.
 *
 * The same Indonesian word with two meanings gets a context prefix: `t("akun::Keluar")` (log out)
 * vs `t("Keluar")` (stock out). The prefix is part of the key and is never shown.
 *
 * `t` reads the current language at call time, so call it while rendering (or when throwing / toasting),
 * never in a module-level constant: keep the constant in Indonesian and wrap it where it is shown.
 * Switching language remounts the app (`components/language-provider.tsx`), so every `t` runs again.
 */
import zh from "@/lib/i18n/zh"

export type Lang = "id" | "zh"

export const LANGS: { value: Lang; label: string }[] = [
  { value: "id", label: "Bahasa Indonesia" },
  { value: "zh", label: "中文" },
]

const STORAGE_KEY = "xs-lang"
let current: Lang = "id"

export const getLang = () => current

/** The language saved in this browser (a per-viewer convenience). */
export function storedLang(): Lang {
  try {
    return localStorage.getItem(STORAGE_KEY) === "zh" ? "zh" : "id"
  } catch {
    return "id"
  }
}

export function setLang(lang: Lang) {
  current = lang
  try {
    localStorage.setItem(STORAGE_KEY, lang)
  } catch {
    // Storage blocked: the choice lasts until the page is reloaded.
  }
}

/** Locale for dates (numbers keep id-ID everywhere so amounts are typed and read the same way). */
export const dateLocale = () => (current === "zh" ? "zh-CN" : "id-ID")

type Vars = Record<string, string | number | null | undefined>

const missing = new Set<string>()

/** Translates Indonesian UI text into the current language and fills `{name}` placeholders. */
export function t(text: string, vars?: Vars): string {
  let out = text.includes("::") ? text.slice(text.indexOf("::") + 2) : text
  if (current === "zh") {
    const hit = (zh as Record<string, string>)[text]
    if (hit) out = hit
    else if (process.env.NODE_ENV !== "production" && text && !/[\u4e00-\u9fff]/.test(text) && !missing.has(text)) {
      missing.add(text)
      console.warn(`[i18n] no Mandarin for: ${JSON.stringify(text)}`)
    }
  }
  return vars ? out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k] ?? "") : m)) : out
}
