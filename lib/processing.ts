import { transaction } from "@/lib/db"
import { INVENTORY_ITEMS, move, round3, type InventoryItem } from "@/lib/inventory"
import { mergeLines, nextNumber, savedBy, type SavedBy } from "@/lib/production"

/**
 * Cuci (washing, CC/…) and Recycle (melted into pellets, RC/…), `processRuns/{auto id}`: each dirty input
 * goes down by its kg, the clean output goes up by the clean kg. Shrinkage = input − clean.
 * Saved runs are final; a mistake is fixed with opposite movements in Stok masuk / keluar.
 */
export const PROCESS_RUNS = "processRuns"
export const PROCESS_TYPES = { wash: "Cuci", recycle: "Recycle" } as const
export type ProcessType = keyof typeof PROCESS_TYPES
const PREFIX: Record<ProcessType, string> = { wash: "CC", recycle: "RC" }

export type ProcessLine = { item: string; code: string; name: string; qty: number }

export type ProcessRun = SavedBy & {
  id: string
  number: string
  type: ProcessType
  date: string
  inputs: ProcessLine[]
  inputTotal: number
  output: string
  outputCode: string
  outputName: string
  wetWeight: number | null
  cleanWeight: number
  shrinkage: number
  shrinkagePct: number
  reason: string
  test?: boolean
}

export type ProcessInput = {
  type: ProcessType
  date: string
  inputs: { item: string; qty: number | null }[]
  output: string
  wetWeight: number | null
  cleanWeight: number | null
  reason: string
}

export function shrinkageOf(input: number, clean: number | null) {
  if (!input || clean == null) return null
  const kg = round3(input - clean)
  return { kg, pct: Math.round((kg / input) * 10000) / 100 }
}

export function saveProcessing(form: ProcessInput) {
  const inputs = mergeLines(form.inputs)
  if (!inputs.length) throw new Error("Tambahkan minimal satu bahan input.")
  if (!form.output) throw new Error("Pilih bahan hasil (bersih).")
  if (inputs.some((i) => i.item === form.output)) throw new Error("Bahan hasil tidak boleh sama dengan bahan input.")
  const total = round3(inputs.reduce((s, i) => s + i.qty, 0))
  const clean = form.cleanWeight ?? 0
  if (clean <= 0) throw new Error("Berat bersih harus lebih dari 0.")
  if (clean > total) throw new Error("Berat bersih tidak boleh melebihi total input.")
  const { kg, pct } = shrinkageOf(total, clean)!
  return transaction(async (w) => {
    const id = w.newId(PROCESS_RUNS)
    const number = await nextNumber(w, PREFIX[form.type], form.date)
    const ref = { path: PROCESS_RUNS, id, number }
    const kind = form.type
    const label = PROCESS_TYPES[form.type]
    const lines: ProcessLine[] = []
    for (const i of inputs) {
      const item = await move(w, { item: i.item, in: 0, out: i.qty }, { date: form.date, note: `${label} ${number}`, batch: id, kind, ref })
      lines.push({ item: i.item, code: item.code ?? "", name: item.name, qty: i.qty })
    }
    const output = await w.get<InventoryItem>(INVENTORY_ITEMS, form.output)
    if (!output) throw new Error("Bahan hasil tidak ditemukan.")
    await move(w, { item: form.output, in: clean, out: 0 }, { date: form.date, note: `Hasil ${label.toLowerCase()} ${number}`, batch: id, kind, ref })
    const run: Omit<ProcessRun, "id"> = {
      number,
      type: form.type,
      date: form.date,
      inputs: lines,
      inputTotal: total,
      output: form.output,
      outputCode: output.code ?? "",
      outputName: output.name,
      wetWeight: form.wetWeight,
      cleanWeight: round3(clean),
      shrinkage: kg,
      shrinkagePct: pct,
      reason: form.reason.trim(),
      test: [...lines.map((l) => l.code), output.code ?? ""].some((c) => /^UJI-/i.test(c)),
      ...savedBy(),
    }
    await w.set(PROCESS_RUNS, id, run)
    return number
  })
}
