import { transaction } from "@/lib/db"
import { INVENTORY_ITEMS, move, round3, type InventoryItem } from "@/lib/inventory"
import { mergeLines, nextNumber, savedBy, type SavedBy, type Shift } from "@/lib/production"
import { formatNumber } from "@/lib/utils"
import { t } from "@/lib/i18n"

/**
 * Extruder (docs/GUDANG.md §2): raw material issued to the Extruder (OUT/…), `extruderIssues/{auto id}`.
 * Each line takes its kg out of stock (all or nothing, never below zero), movement kind `extruder`,
 * department EXTRUDER. Only active items of the Extruder department that are not dirty can be issued
 * (dirty material is not Extruder usage). These outs are production usage for HPP bulanan.
 * Saved issues are final; a mistake is fixed with an opposite movement in Stok masuk / keluar.
 */
export const EXTRUDER_ISSUES = "extruderIssues"
export const EXTRUDER_DEPARTMENT = "EXTRUDER"

/** Items the Extruder may take: active, department Extruder, not dirty. */
export const isExtruderItem = (i: Pick<InventoryItem, "active" | "department" | "condition">) => i.active && i.department === EXTRUDER_DEPARTMENT && i.condition !== "dirty"

export type ExtruderLine = { item: string; code: string; name: string; qty: number }

export type ExtruderIssue = SavedBy & {
  id: string
  number: string
  date: string
  shift: Shift
  lines: ExtruderLine[]
  total: number
  note: string
  test?: boolean
}

export function saveExtruderIssue(form: { date: string; shift: Shift | ""; lines: { item: string; qty: number | null }[]; note: string }) {
  const lines = mergeLines(form.lines)
  if (!form.shift) throw new Error(t("Pilih shift."))
  if (!lines.length) throw new Error(t("Tambahkan minimal satu bahan baku dengan jumlah kg."))
  const shift = form.shift
  return transaction(async (w) => {
    const id = w.newId(EXTRUDER_ISSUES)
    const number = await nextNumber(w, "OUT", form.date)
    const ref = { path: EXTRUDER_ISSUES, id, number }
    const saved: ExtruderLine[] = []
    for (const l of lines) {
      const item = await w.get<InventoryItem>(INVENTORY_ITEMS, l.item)
      if (!item) throw new Error(t("Bahan baku tidak ditemukan."))
      const label = item.code || item.name
      if (item.condition === "dirty") throw new Error(t("{label} masih kotor; bahan kotor tidak bisa keluar ke Extruder.", { label }))
      if (item.department !== EXTRUDER_DEPARTMENT) throw new Error(t("{label} bukan bahan baku departemen Extruder.", { label }))
      if (item.stock < l.qty) throw new Error(t("Stok {label} tidak cukup. Tersedia {stock} {unit}, diminta {qty} {unit}.", { label, stock: formatNumber(item.stock), qty: formatNumber(l.qty), unit: item.unit }))
    }
    for (const l of lines) {
      const item = await move(w, { item: l.item, in: 0, out: l.qty }, { date: form.date, note: `Extruder ${number}`, batch: id, kind: "extruder", ref, department: EXTRUDER_DEPARTMENT, shift })
      saved.push({ item: l.item, code: item.code ?? "", name: item.name, qty: l.qty })
    }
    const issue: Omit<ExtruderIssue, "id"> = {
      number,
      date: form.date,
      shift,
      lines: saved,
      total: round3(saved.reduce((s, l) => s + l.qty, 0)),
      note: form.note.trim(),
      test: saved.some((l) => /^UJI-/i.test(l.code)),
      ...savedBy(),
    }
    await w.set(EXTRUDER_ISSUES, id, issue)
    return number
  })
}
