"use client"

import { useEffect, useSyncExternalStore } from "react"
import { Loader2Icon } from "lucide-react"

import { busyLabel, subscribeBusy } from "@/lib/busy"
import { t } from "@/lib/i18n"

/** Full-screen overlay while a `withBusy` action runs (every save): blocks clicks and keys until it ends. */
export function BusyOverlay() {
  const label = useSyncExternalStore(subscribeBusy, busyLabel, () => null)

  useEffect(() => {
    if (label === null) return
    ;(document.activeElement as HTMLElement | null)?.blur()
    const block = (e: KeyboardEvent) => e.preventDefault()
    window.addEventListener("keydown", block, true)
    return () => window.removeEventListener("keydown", block, true)
  }, [label])

  if (label === null) return null
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-busy="true"
      aria-label={t(label)}
      className="fixed inset-0 z-1000 flex cursor-wait items-center justify-center bg-background/50 backdrop-blur-[1px]"
    >
      <div className="flex items-center gap-3 rounded-xl border bg-background px-5 py-4 text-sm font-medium shadow-lg">
        <Loader2Icon className="size-5 animate-spin text-brand" />
        {t(label)}
      </div>
    </div>
  )
}
