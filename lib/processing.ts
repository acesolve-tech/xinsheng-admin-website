import { transaction } from "@/lib/db"
import { INVENTORY_ITEMS, move, round3, type InventoryItem } from "@/lib/inventory"
import { nextNumber, savedBy, type SavedBy } from "@/lib/production"
import { t } from "@/lib/i18n"

/**
 * Cuci (washing, CC/…) and Recycle (RC/…), client: Laporan_Bahan_Baku · HASIL CUCI / RECYCLE,
 * `processRuns/{auto id}`. The dirty item goes down by its kg, the clean item up by the clean kg;
 * shrinkage = dirty kg − clean kg. Both movements share the run's id as `batch` and kind wash / recycle,
 * which Nilai persediaan uses to hand the dirty item's value to the clean one.
 * Saved runs are final; a mistake is fixed with opposite movements in Stok masuk / keluar.
 */
export const PROCESS_RUNS = "processRuns"
export const PROCESS_TYPES = { wash: "Cuci", recycle: "Recycle" } as const
export type ProcessType = keyof typeof PROCESS_TYPES
const PREFIX: Record<ProcessType, string> = { wash: "CC", recycle: "RC" }

/** Dirty → clean pairs from the client's Excel, suggested when an item has no "after washing becomes". */
export const WASH_PAIRS: Record<string, string> = { BB20003: "BB20004", BB40001: "BB40002", BB50001: "BB50002" }

export type ProcessRun = SavedBy & {
  id: string
  number: string
  type: ProcessType
  date: string
  dirty: string
  dirtyCode: string
  dirtyName: string
  dirtyKg: number
  clean: string
  cleanCode: string
  cleanName: string
  cleanKg: number
  shrinkage: number
  shrinkagePct: number
  reason: string
  test?: boolean
}

export type ProcessInput = { type: ProcessType | ""; date: string; dirty: string; dirtyKg: number | null; clean: string; cleanKg: number | null; reason: string }

export function shrinkageOf(dirtyKg: number | null, cleanKg: number | null) {
  if (!dirtyKg || cleanKg == null) return null
  const kg = round3(dirtyKg - cleanKg)
  return { kg, pct: Math.round((kg / dirtyKg) * 10000) / 100 }
}

/** The clean item suggested for a dirty one: its "after washing becomes", else the Excel pair. */
export function cleanItemFor(dirty: InventoryItem | undefined, items: InventoryItem[]) {
  if (!dirty) return ""
  if (dirty.cleanTo) return dirty.cleanTo
  const code = dirty.code && WASH_PAIRS[dirty.code]
  return (code && items.find((i) => i.code === code)?.id) || ""
}

export function saveProcessing(f: ProcessInput) {
  if (!f.type) throw new Error(t("Pilih jenis: Cuci atau Recycle."))
  if (!f.dirty) throw new Error(t("Pilih bahan kotor."))
  if (!f.clean) throw new Error(t("Pilih bahan bersih."))
  if (f.dirty === f.clean) throw new Error(t("Bahan bersih tidak boleh sama dengan bahan kotor."))
  if (!(f.dirtyKg && f.dirtyKg > 0)) throw new Error(t("Kg bahan kotor harus lebih dari 0."))
  if (!(f.cleanKg && f.cleanKg > 0)) throw new Error(t("Kg bahan bersih harus lebih dari 0."))
  if (f.cleanKg > f.dirtyKg) throw new Error(t("Kg bersih tidak boleh melebihi kg kotor."))
  const { kg, pct } = shrinkageOf(f.dirtyKg, f.cleanKg)!
  const type = f.type
  return transaction(async (w) => {
    const id = w.newId(PROCESS_RUNS)
    const number = await nextNumber(w, PREFIX[type], f.date)
    const ref = { path: PROCESS_RUNS, id, number }
    const label = PROCESS_TYPES[type]
    // Out before in, so the clean item comes after its dirty input (lib/costing.ts).
    const dirty = await move(w, { item: f.dirty, in: 0, out: f.dirtyKg! }, { date: f.date, note: `${label} ${number}`, batch: id, kind: type, ref })
    const clean = await w.get<InventoryItem>(INVENTORY_ITEMS, f.clean)
    if (!clean) throw new Error(t("Bahan bersih tidak ditemukan."))
    await move(w, { item: f.clean, in: f.cleanKg!, out: 0 }, { date: f.date, note: `Hasil ${label.toLowerCase()} ${number}`, batch: id, kind: type, ref })
    const run: Omit<ProcessRun, "id"> = {
      number,
      type,
      date: f.date,
      dirty: f.dirty,
      dirtyCode: dirty.code ?? "",
      dirtyName: dirty.name,
      dirtyKg: round3(f.dirtyKg!),
      clean: f.clean,
      cleanCode: clean.code ?? "",
      cleanName: clean.name,
      cleanKg: round3(f.cleanKg!),
      shrinkage: kg,
      shrinkagePct: pct,
      reason: f.reason.trim(),
      test: [dirty.code, clean.code].some((c) => /^UJI-/i.test(c ?? "")),
      ...savedBy(),
    }
    await w.set(PROCESS_RUNS, id, run)
    return number
  })
}
