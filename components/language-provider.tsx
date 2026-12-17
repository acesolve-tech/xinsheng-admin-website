"use client"

import { createContext, useContext, useEffect, useState } from "react"
import { LanguagesIcon } from "lucide-react"

import { SimpleSelect } from "@/components/simple-select"
import { LANGS, getLang, setLang, storedLang, t, type Lang } from "@/lib/i18n"

const LangContext = createContext<{ lang: Lang; change: (lang: Lang) => void }>({ lang: "id", change: () => {} })

/**
 * Holds the UI language (lib/i18n). The server always renders Indonesian; after mounting, the
 * language saved in this browser is applied. A change remounts the app under a new `key` so every
 * `t()` call runs again (open realtime listeners are shared and kept, so no data is read again).
 */
export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setState] = useState<Lang>("id")

  const change = (next: Lang) => {
    setLang(next)
    document.documentElement.lang = next === "zh" ? "zh-CN" : "id"
    setState(next)
  }

  useEffect(() => {
    const saved = storedLang()
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only setting, read after hydration
    if (saved !== getLang()) change(saved)
  }, [])

  return (
    <LangContext value={{ lang, change }}>
      <LangRoot key={lang}>{children}</LangRoot>
    </LangContext>
  )
}

const LangRoot = ({ children }: { children: React.ReactNode }) => <>{children}</>

export const useLang = () => useContext(LangContext)

/** Language dropdown (sidebar footer and login page). */
export function LanguageSwitch({ className }: { className?: string }) {
  const { lang, change } = useLang()
  return (
    <div className={className}>
      <div className="flex items-center gap-2">
        <LanguagesIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <SimpleSelect id="ui-language" value={lang} onChange={(v) => v && change(v as Lang)} options={LANGS} placeholder={t("Bahasa")} />
      </div>
    </div>
  )
}
