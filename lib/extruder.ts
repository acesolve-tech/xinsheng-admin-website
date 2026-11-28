import { transaction } from "@/lib/db"
import { move, round3 } from "@/lib/inventory"
import { mergeLines, nextNumber, savedBy, type SavedBy, type Shift } from "@/lib/production"

/**
 * Extruder: raw material issued to the Extruder (OUT/…), `extruderIssues/{auto id}`. Each line takes
 * its kg out of stock (never below zero). These outs are production usage for HPP bulanan.
 * Saved issues are final; a mistake is fixed with an opposite movement in Stok masuk / keluar.
 */
export const EXTRUDER_ISSUES = "extruderIssues"
export const EXTRUDER_DEPARTMENT = "EXTRUDER"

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
  if (!form.shift) throw new Error("Pilih shift.")
  if (!lines.length) throw new Error("Tambahkan minimal satu bahan baku dengan jumlah kg.")
  const shift = form.shift
  return transaction(async (w) => {
    const id = w.newId(EXTRUDER_ISSUES)
    const number = await nextNumber(w, "OUT", form.date)
    const ref = { path: EXTRUDER_ISSUES, id, number }
    const saved: ExtruderLine[] = []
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
