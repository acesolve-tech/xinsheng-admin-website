import writeXlsxFile from "write-excel-file/browser"

import { withBusy } from "@/lib/busy"
import { transaction, type Writer } from "@/lib/db"
import { auth } from "@/lib/firebase"
import { t } from "@/lib/i18n"

/**
 * Shared pieces of the Gudang production flow (docs/GUDANG.md: Extruder → Loom → Laminasi → Packing):
 * shifts, the production departments, document numbers, the production settings and Excel export.
 * Gudang pages only move quantities; they never create, change or cancel journals.
 */

export const SHIFTS = ["A", "B", "A&B"] as const
export type Shift = (typeof SHIFTS)[number]
// `label` is a getter so it follows the UI language (lib/i18n) wherever the options are shown.
export const SHIFT_OPTIONS = SHIFTS.map((s) => ({
  value: s,
  get label() {
    return t("Shift {s}", { s })
  },
}))

/** Department codes used by the production pages (`departments/{code}`); "Tambah departemen produksi" adds them. */
export const PRODUCTION_DEPARTMENTS = [
  { code: "EXTRUDER", name: "Extruder 拉丝" },
  { code: "LOOM", name: "Loom 织布" },
  { code: "LAMINASI", name: "Laminasi 覆膜" },
  { code: "PACKING", name: "Packing 包装" },
] as const

/** Who saved a document, and when (ISO). */
export type SavedBy = { by: { uid: string; email: string | null }; savedAt: string }
export const savedBy = (): SavedBy => {
  const user = auth.currentUser!
  return { by: { uid: user.uid, email: user.email }, savedAt: new Date().toISOString() }
}

/**
 * Document number as in the client's Excel: PREFIX/ + YY + month letter (A = Jan … L = Dec) + 5 digits,
 * e.g. TM/26K00001 for the first truck of November 2026.
 */
export function formatDocNumber(prefix: string, date: string, seq: number) {
  const [year, month] = date.split("-")
  return `${prefix}/${year.slice(2)}${"ABCDEFGHIJKL"[Number(month) - 1]}${String(seq).padStart(5, "0")}`
}

/** Next number for a prefix and month, from `counters/{PREFIX-YYYY-MM}` = { last }; call inside the save's transaction. */
export async function nextNumber(w: Writer, prefix: string, date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(t("Tanggal wajib diisi."))
  const id = `${prefix}-${date.slice(0, 7)}`
  const last = (await w.get<{ last: number }>("counters", id))?.last ?? 0
  await w.set("counters", id, { last: last + 1 }, { silent: true })
  return formatDocNumber(prefix, date, last + 1)
}

/** [first day, first day of next month) of YYYY-MM, for date range queries. */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split("-").map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`
  return [`${month}-01`, `${next}-01`]
}

/** Adds up lines of the same item and drops empty ones. */
export function mergeLines(lines: { item: string; qty: number | null }[]) {
  const totals = new Map<string, number>()
  for (const { item, qty } of lines) if (item && qty) totals.set(item, (totals.get(item) ?? 0) + qty)
  return [...totals].map(([item, qty]) => ({ item, qty: Math.round(qty * 1000) / 1000 }))
}

/** Production settings at `settings/production`. */
export const SETTINGS = "settings"
export const PRODUCTION_SETTINGS = "production"
export type ProductionSettings = {
  /** Raw material the Extruder needs per day, kg (client: "± 15.000"). */
  extruderTarget: number
}
export const DEFAULT_PRODUCTION_SETTINGS: ProductionSettings = { extruderTarget: 15_000 }

/** The saved settings with defaults for missing fields. */
export const productionSettings = (saved?: Partial<ProductionSettings> | null): ProductionSettings => ({
  extruderTarget: saved?.extruderTarget ?? DEFAULT_PRODUCTION_SETTINGS.extruderTarget,
})

export function saveProductionSettings(settings: ProductionSettings) {
  if (!(settings.extruderTarget > 0)) throw new Error(t("Target harian harus lebih dari 0."))
  return transaction((w) => w.set(SETTINGS, PRODUCTION_SETTINGS, { extruderTarget: settings.extruderTarget }))
}

export type ExportColumn<T> = { header: string; value: (row: T) => string | number | null | undefined; width?: number }

/** Downloads `rows` as a one-sheet Excel file. */
export function exportRows<T>(fileName: string, sheet: string, columns: ExportColumn<T>[], rows: T[]) {
  const header = columns.map((c) => ({ value: c.header, fontWeight: "bold" as const }))
  const data = rows.map((r) => columns.map((c) => c.value(r) ?? null))
  return withBusy(t("Menyiapkan Excel…"), () =>
    writeXlsxFile([{ data: [header, ...data], sheet, columns: columns.map((c) => ({ width: c.width ?? 14 })), stickyRowsCount: 1 }]).toFile(fileName)
  )
}
