import type { Timestamp } from "firebase/firestore"

import { dateLocale } from "@/lib/i18n"

export { cn } from "cn"

// Dates follow the UI language (lib/i18n); numbers stay id-ID so amounts read and type the same way.
const dateFormats = new Map<string, Intl.DateTimeFormat>()
const dateFormat = (options: Intl.DateTimeFormatOptions) => {
  const key = `${dateLocale()}|${JSON.stringify(options)}`
  if (!dateFormats.has(key)) dateFormats.set(key, new Intl.DateTimeFormat(dateLocale(), options))
  return dateFormats.get(key)!
}

export const formatDate = (ts?: Timestamp | null) =>
  ts ? dateFormat({ dateStyle: "medium", timeStyle: "short" }).format(ts.toDate()) : "—"

const numberFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 })
export const formatNumber = (n?: number | null) => (n == null ? "—" : numberFormat.format(n))

/** "2026-10-31" → "31 Okt 2026" (Mandarin: "2026年10月31日"). */
export const formatDay = (date?: string) =>
  date ? dateFormat({ dateStyle: "medium" }).format(new Date(`${date}T00:00`)) : "—"

const pad = (n: number) => String(n).padStart(2, "0")
/** Today as YYYY-MM-DD in local time. */
export const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Downloads `rows` as a UTF-8 CSV (with BOM so Excel reads the text right). Numbers are written plain. */
export function downloadCsv(fileName: string, rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v)
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const text = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n")
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }))
  const a = Object.assign(document.createElement("a"), { href: url, download: fileName })
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** Report amounts like the client's sheets: whole rupiah, "-" for zero, negatives in brackets. */
export const formatReport = (n: number) => {
  const r = Math.round(n)
  return !r ? "-" : r < 0 ? `(${numberFormat.format(-r)})` : numberFormat.format(r)
}
