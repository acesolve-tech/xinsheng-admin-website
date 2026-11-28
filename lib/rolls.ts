import { transaction } from "@/lib/db"
import { nextNumber, savedBy, type SavedBy, type Shift } from "@/lib/production"

/**
 * Kain loom: woven cloth rolls from the looms, `rolls/{roll number}` (the removed version's shape, so its
 * 420 imported rolls read again and numbers continue from `counters/ROLL`). A roll is "Di stok" until
 * Laminasi takes it ("Ke laminasi"). A roll saved by mistake can be cancelled while still in stock.
 *
 * Laminasi: `laminasiIssues/{auto id}` (LAM/…) takes one or more rolls in stock. Cancelling one puts its
 * rolls back in stock; the record stays, marked cancelled.
 *
 * Master data: `clothGrades/{code}` (grade, standard g/m², tolerance) and `looms/{machine no.}`.
 */
export const ROLLS = "rolls"
export const CLOTH_GRADES = "clothGrades"
export const LOOMS = "looms"
export const LAMINASI_ISSUES = "laminasiIssues"

export const ROLL_STATUS = { instock: "Di stok", issued: "Ke laminasi", cancelled: "Dibatalkan" } as const
export type RollStatus = keyof typeof ROLL_STATUS

export const LOOM_DEFAULTS = { width: 4.13, location: "Lamination/覆膜挺布", destination: "Laminasi" }

export type Roll = {
  id: string
  number: number
  /** YYYY-MM-DD (off the loom) */
  date: string
  grade: string
  machine: string
  kg: number
  metres: number
  width: number
  gsm: number
  location: string
  note: string
  status: RollStatus
  /** Set when Laminasi takes it. */
  issueDate: string
  destination: string
  /** The Laminasi record that took it. */
  issue?: string
  issueNumber?: string
  shift?: string
  cancelReason?: string
  by?: SavedBy["by"]
  savedAt?: string
}

export type ClothGrade = {
  id: string
  code: string
  /** e.g. G1 54克 */
  name: string
  /** Standard g/m². */
  weight: number | null
  /** Allowed difference ± g/m². */
  tolerance: number | null
  baseCloth?: string
  active: boolean
}

export type Loom = { id: string; code: string; name: string; active: boolean }

/** Grades from the client's loom report (DATA sheet). */
export const STANDARD_GRADES: Omit<ClothGrade, "id">[] = [
  { code: "F", name: "F 45克", weight: 45, tolerance: 3, active: true },
  { code: "G1", name: "G1 54克", weight: 54, tolerance: 3, active: true },
  { code: "G2", name: "G2 58克", weight: 58, tolerance: 3, active: true },
  { code: "M", name: "M 78克", weight: 78, tolerance: 3, active: true },
]

/** g/m² = kg × 1000 ÷ (metres × width), to 0,01. */
export const gsmOf = (kg: number | null, metres: number | null, width: number | null) =>
  kg && metres && width ? Math.round(((kg * 1000) / (metres * width)) * 100) / 100 : null

/** Outside the grade's standard ± tolerance (3 g/m² when the grade has none). */
export const offStandard = (gsm: number | null, grade?: Pick<ClothGrade, "weight" | "tolerance">) =>
  gsm != null && grade?.weight != null && Math.abs(gsm - grade.weight) > (grade.tolerance ?? 3)

const COUNTER = "ROLL"

export type RollInput = Pick<Roll, "date" | "grade" | "machine" | "kg" | "metres" | "width" | "location" | "note"> & { shift: Shift | "" }

/** Saves a new roll with the next roll number, status "Di stok". Returns the number. */
export function saveRoll(form: RollInput) {
  if (!form.grade) throw new Error("Pilih grade kain.")
  if (!form.machine) throw new Error("Pilih nomor mesin.")
  if (!(form.kg > 0) || !(form.metres > 0) || !(form.width > 0)) throw new Error("Kg, meter dan lebar harus lebih dari 0.")
  return transaction(async (w) => {
    const number = ((await w.get<{ last: number }>("counters", COUNTER))?.last ?? 0) + 1
    await w.set("counters", COUNTER, { last: number }, { silent: true })
    if (await w.get(ROLLS, String(number))) throw new Error(`Roll ${number} sudah ada.`)
    const { shift, ...rest } = form
    const roll: Omit<Roll, "id"> = {
      ...rest,
      location: rest.location.trim(),
      note: rest.note.trim(),
      ...(shift && { shift }),
      number,
      gsm: gsmOf(form.kg, form.metres, form.width) ?? 0,
      status: "instock",
      issueDate: "",
      destination: "",
      ...savedBy(),
    }
    await w.set(ROLLS, String(number), roll)
    return number
  })
}

/** Only while in stock; the roll stays in the list, marked cancelled. */
export function cancelRoll(id: string, reason: string) {
  if (!reason.trim()) throw new Error("Alasan wajib diisi.")
  return transaction(async (w) => {
    const roll = await w.get<Roll>(ROLLS, id)
    if (roll?.status !== "instock") throw new Error(`Roll ${id} tidak di stok; hanya roll di stok yang bisa dibatalkan.`)
    await w.update(ROLLS, id, { status: "cancelled", cancelReason: reason.trim() })
  })
}

export type LaminasiIssue = SavedBy & {
  id: string
  number: string
  date: string
  shift: Shift
  rolls: { id: string; number: number; grade: string; kg: number; metres: number }[]
  totalKg: number
  totalMetres: number
  status: "taken" | "cancelled"
  cancelReason: string
}

/** Each is one roll update (plus its log entry); Firestore allows 500 writes. */
export const MAX_ROLLS_PER_ISSUE = 150

/** Laminasi takes rolls that are in stock. Returns the LAM number. */
export function takeRolls(ids: string[], date: string, shift: Shift | "") {
  const unique = [...new Set(ids)]
  if (!unique.length) throw new Error("Pilih minimal satu roll.")
  if (!shift) throw new Error("Pilih shift.")
  if (unique.length > MAX_ROLLS_PER_ISSUE) throw new Error(`Maksimal ${MAX_ROLLS_PER_ISSUE} roll sekali simpan.`)
  return transaction(async (w) => {
    const rolls: Roll[] = []
    for (const id of unique) {
      const roll = await w.get<Roll>(ROLLS, id)
      if (!roll) throw new Error(`Roll ${id} tidak ditemukan.`)
      if (roll.status !== "instock") throw new Error(`Roll ${id} tidak di stok (${ROLL_STATUS[roll.status] ?? roll.status}).`)
      if (date < roll.date) throw new Error(`Roll ${id} baru keluar dari loom tanggal ${roll.date}; tanggal laminasi tidak boleh lebih awal.`)
      rolls.push({ ...roll, id })
    }
    const id = w.newId(LAMINASI_ISSUES)
    const number = await nextNumber(w, "LAM", date)
    for (const r of rolls) await w.update(ROLLS, r.id, { status: "issued", issueDate: date, destination: LOOM_DEFAULTS.destination, issue: id, issueNumber: number })
    const round = (n: number) => Math.round(n * 1000) / 1000
    const issue: Omit<LaminasiIssue, "id"> = {
      number,
      date,
      shift,
      rolls: rolls.map((r) => ({ id: r.id, number: r.number, grade: r.grade, kg: r.kg, metres: r.metres })),
      totalKg: round(rolls.reduce((s, r) => s + r.kg, 0)),
      totalMetres: round(rolls.reduce((s, r) => s + r.metres, 0)),
      status: "taken",
      cancelReason: "",
      ...savedBy(),
    }
    await w.set(LAMINASI_ISSUES, id, issue)
    return number
  })
}

/** Puts the rolls back in stock; refused when one of them has moved on since. */
export function cancelLaminasi(id: string, reason: string) {
  if (!reason.trim()) throw new Error("Alasan wajib diisi.")
  return transaction(async (w) => {
    const issue = await w.get<LaminasiIssue>(LAMINASI_ISSUES, id)
    if (!issue || issue.status !== "taken") throw new Error("Pengambilan ini sudah dibatalkan.")
    for (const r of issue.rolls) {
      const roll = await w.get<Roll>(ROLLS, r.id)
      if (roll?.status !== "issued" || roll.issue !== id) throw new Error(`Roll ${r.id} sudah berubah; tidak bisa dikembalikan.`)
    }
    for (const r of issue.rolls) await w.update(ROLLS, r.id, { status: "instock", issueDate: "", destination: "", issue: "", issueNumber: "" })
    await w.update(LAMINASI_ISSUES, id, { status: "cancelled", cancelReason: reason.trim() })
  })
}

const MASTER_CODE = /^[A-Z0-9][A-Z0-9._-]*$/

export function saveGrade(input: Omit<ClothGrade, "id">, isNew: boolean) {
  const code = input.code.trim().toUpperCase()
  if (!MASTER_CODE.test(code)) throw new Error("Kode hanya boleh huruf, angka, titik, garis bawah dan strip.")
  const data = { ...input, code, name: input.name.trim() }
  return transaction(async (w) => {
    const current = await w.get(CLOTH_GRADES, code)
    if (isNew && current) throw new Error(`Grade ${code} sudah ada.`)
    if (!isNew && !current) throw new Error(`Grade ${code} tidak ditemukan.`)
    await (isNew ? w.set(CLOTH_GRADES, code, data) : w.update(CLOTH_GRADES, code, data))
  })
}

/** Adds the standard grades that are missing. Returns how many were added. */
export function addStandardGrades() {
  return transaction(async (w) => {
    let added = 0
    for (const g of STANDARD_GRADES) {
      if (await w.get(CLOTH_GRADES, g.code)) continue
      await w.set(CLOTH_GRADES, g.code, g)
      added++
    }
    return added
  })
}

export function saveLoom(input: Omit<Loom, "id">, isNew: boolean) {
  const code = input.code.trim().toUpperCase()
  if (!MASTER_CODE.test(code)) throw new Error("Nomor mesin hanya boleh huruf, angka, titik, garis bawah dan strip.")
  const data = { ...input, code, name: input.name.trim() }
  return transaction(async (w) => {
    const current = await w.get(LOOMS, code)
    if (isNew && current) throw new Error(`Mesin ${code} sudah ada.`)
    if (!isNew && !current) throw new Error(`Mesin ${code} tidak ditemukan.`)
    await (isNew ? w.set(LOOMS, code, data) : w.update(LOOMS, code, data))
  })
}
