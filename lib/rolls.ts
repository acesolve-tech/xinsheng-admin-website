import { t } from "@/lib/i18n"
import { transaction } from "@/lib/db"
import { INVENTORY_ITEMS, move, round3, type InventoryItem } from "@/lib/inventory"
import { nextNumber, savedBy, type SavedBy, type Shift } from "@/lib/production"

/**
 * Kain loom (client: Laporan_Kain_Loom · DATA): woven cloth rolls, `rolls/{roll number}` (the removed
 * version's shape, so its imported rolls read again and numbers continue from `counters/ROLL`).
 * A roll is "Di stok" until Laminasi takes it ("Ke laminasi"). A roll saved by mistake is cancelled with a
 * reason while still in stock. Quantities only.
 *
 * Laminasi: `laminasiIssues/{auto id}` (LAM/…) takes rolls in stock and optionally a Laminasi material
 * (BB30001 / BB30002) out of raw-material stock. Cancelling one puts the rolls back in stock and the
 * material back with an opposite movement; the record stays, marked cancelled.
 *
 * Master data: `clothGrades/{code}` (grade, standard g/m², tolerance) and `looms/{machine no.}`.
 */
export const ROLLS = "rolls"
export const CLOTH_GRADES = "clothGrades"
export const LOOMS = "looms"
export const LAMINASI_ISSUES = "laminasiIssues"
export const LOOM_DEPARTMENT = "LOOM"
export const LAMINASI_DEPARTMENT = "LAMINASI"

export const ROLL_STATUS = { instock: "Di stok", issued: "Ke laminasi", cancelled: "Dibatalkan" } as const
export type RollStatus = keyof typeof ROLL_STATUS

/** Cloth width (not in the Excel; from kg, metre and gramasi ± 4,13 m) and the Excel's location. */
export const LOOM_WIDTH = 4.13
const LOOM_LOCATION = "Lamination/覆膜挺布"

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

/** Grades from the client's loom report (DATA column E). */
export const STANDARD_GRADES: Omit<ClothGrade, "id">[] = [
  { code: "F", name: "F 45克", weight: 45, tolerance: 3, active: true },
  { code: "G1", name: "G1 54克", weight: 54, tolerance: 3, active: true },
  { code: "G2", name: "G2 58克", weight: 58, tolerance: 3, active: true },
  { code: "M", name: "M 78克", weight: 78, tolerance: 3, active: true },
]

/** g/m² = kg × 1000 ÷ (metres × width), to 0,01. */
export const gsmOf = (kg: number | null, metres: number | null, width: number | null = LOOM_WIDTH) =>
  kg && metres && width ? Math.round(((kg * 1000) / (metres * width)) * 100) / 100 : null

/** Outside the grade's standard ± tolerance (3 g/m² when the grade has none). */
export const offStandard = (gsm: number | null, grade?: Pick<ClothGrade, "weight" | "tolerance">) =>
  gsm != null && grade?.weight != null && Math.abs(gsm - grade.weight) > (grade.tolerance ?? 3)

const COUNTER = "ROLL"

export type RollInput = { date: string; grade: string; machine: string; kg: number | null; metres: number | null }

/** Saves a new roll with the next roll number, status "Di stok". Returns the number. */
export function saveRoll(form: RollInput) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) throw new Error(t("Tanggal wajib diisi."))
  if (!form.grade) throw new Error(t("Pilih grade kain."))
  if (!form.machine) throw new Error(t("Pilih nomor mesin."))
  if (!(form.kg && form.kg > 0) || !(form.metres && form.metres > 0)) throw new Error(t("Kg dan meter harus lebih dari 0."))
  const kg = form.kg
  const metres = form.metres
  return transaction(async (w) => {
    const number = ((await w.get<{ last: number }>("counters", COUNTER))?.last ?? 0) + 1
    await w.set("counters", COUNTER, { last: number }, { silent: true })
    if (await w.get(ROLLS, String(number))) throw new Error(t("Roll {number} sudah ada.", { number }))
    const roll: Omit<Roll, "id"> = {
      number,
      date: form.date,
      grade: form.grade,
      machine: form.machine,
      kg: round3(kg),
      metres: round3(metres),
      width: LOOM_WIDTH,
      gsm: gsmOf(kg, metres) ?? 0,
      location: LOOM_LOCATION,
      note: "",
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
  if (!reason.trim()) throw new Error(t("Alasan wajib diisi."))
  return transaction(async (w) => {
    const roll = await w.get<Roll>(ROLLS, id)
    if (roll?.status !== "instock") throw new Error(t("Roll {id} tidak di stok; hanya roll di stok yang bisa dibatalkan.", { id }))
    await w.update(ROLLS, id, { status: "cancelled", cancelReason: reason.trim() })
  })
}

/** Laminasi materials: active, department Laminasi, not dirty (client KODE: BB30001, BB30002). */
export const isLaminasiItem = (i: Pick<InventoryItem, "active" | "department" | "condition">) => i.active && i.department === LAMINASI_DEPARTMENT && i.condition !== "dirty"

export type LaminasiIssue = SavedBy & {
  id: string
  number: string
  date: string
  shift: Shift
  rolls: { id: string; number: number; grade: string; kg: number; metres: number }[]
  totalKg: number
  totalMetres: number
  /** Optional Laminasi material taken out of raw-material stock. */
  material?: { item: string; code: string; name: string; qty: number }
  status: "taken" | "cancelled"
  cancelReason: string
  test?: boolean
}

/** Each is one roll update (plus its log entry); Firestore allows 500 writes. */
export const MAX_ROLLS_PER_ISSUE = 150

export type LaminasiInput = { date: string; shift: Shift | ""; rolls: string[]; material: string; materialKg: number | null }

/** Laminasi takes rolls in stock (and optionally material). Returns the LAM number. */
export function takeRolls(f: LaminasiInput) {
  const unique = [...new Set(f.rolls)]
  if (!unique.length) throw new Error(t("Pilih minimal satu roll."))
  if (!f.shift) throw new Error(t("Pilih shift."))
  if (unique.length > MAX_ROLLS_PER_ISSUE) throw new Error(t("Maksimal {n} roll sekali simpan.", { n: MAX_ROLLS_PER_ISSUE }))
  if (f.material && !(f.materialKg && f.materialKg > 0)) throw new Error(t("Isi kg bahan Laminasi, atau kosongkan bahannya."))
  if (!f.material && f.materialKg) throw new Error(t("Pilih bahan Laminasi untuk kg yang diisi."))
  const shift = f.shift
  return transaction(async (w) => {
    const rolls: Roll[] = []
    for (const id of unique) {
      const roll = await w.get<Roll>(ROLLS, id)
      if (!roll) throw new Error(t("Roll {id} tidak ditemukan.", { id }))
      if (roll.status !== "instock") throw new Error(t("Roll {id} tidak di stok ({status}).", { id, status: t(ROLL_STATUS[roll.status] ?? roll.status) }))
      if (f.date < roll.date) throw new Error(t("Roll {id} baru keluar dari loom tanggal {date}; tanggal laminasi tidak boleh lebih awal.", { id, date: roll.date }))
      rolls.push({ ...roll, id })
    }
    let materialItem: InventoryItem | undefined
    if (f.material) {
      materialItem = await w.get<InventoryItem>(INVENTORY_ITEMS, f.material)
      if (!materialItem || !isLaminasiItem(materialItem)) throw new Error(t("Bahan bukan bahan baku departemen Laminasi."))
    }
    const id = w.newId(LAMINASI_ISSUES)
    const number = await nextNumber(w, "LAM", f.date)
    for (const r of rolls) await w.update(ROLLS, r.id, { status: "issued", issueDate: f.date, destination: "Laminasi", issue: id, issueNumber: number })
    if (materialItem)
      await move(w, { item: f.material, in: 0, out: f.materialKg! }, { date: f.date, note: `Laminasi ${number}`, batch: id, kind: "laminasi", ref: { path: LAMINASI_ISSUES, id, number }, department: LAMINASI_DEPARTMENT, shift })
    const issue: Omit<LaminasiIssue, "id"> = {
      number,
      date: f.date,
      shift,
      rolls: rolls.map((r) => ({ id: r.id, number: r.number, grade: r.grade, kg: r.kg, metres: r.metres })),
      totalKg: round3(rolls.reduce((s, r) => s + r.kg, 0)),
      totalMetres: round3(rolls.reduce((s, r) => s + r.metres, 0)),
      ...(materialItem && { material: { item: f.material, code: materialItem.code ?? "", name: materialItem.name, qty: round3(f.materialKg!) } }),
      status: "taken",
      cancelReason: "",
      test: /^UJI-/i.test(materialItem?.code ?? ""),
      ...savedBy(),
    }
    await w.set(LAMINASI_ISSUES, id, issue)
    return number
  })
}

/** Puts the rolls back in stock and the material back (opposite movement); refused when a roll has moved on. */
export function cancelLaminasi(id: string, reason: string) {
  if (!reason.trim()) throw new Error(t("Alasan wajib diisi."))
  return transaction(async (w) => {
    const issue = await w.get<LaminasiIssue>(LAMINASI_ISSUES, id)
    if (!issue || issue.status !== "taken") throw new Error(t("Pengambilan ini sudah dibatalkan."))
    for (const r of issue.rolls) {
      const roll = await w.get<Roll>(ROLLS, r.id)
      if (roll?.status !== "issued" || roll.issue !== id) throw new Error(t("Roll {id} sudah berubah; tidak bisa dikembalikan.", { id: r.id }))
    }
    for (const r of issue.rolls) await w.update(ROLLS, r.id, { status: "instock", issueDate: "", destination: "", issue: "", issueNumber: "" })
    if (issue.material)
      await move(w, { item: issue.material.item, in: issue.material.qty, out: 0 }, { date: issue.date, note: `Batal laminasi ${issue.number}`, batch: id, kind: "laminasi", ref: { path: LAMINASI_ISSUES, id, number: issue.number }, department: LAMINASI_DEPARTMENT, shift: issue.shift })
    await w.update(LAMINASI_ISSUES, id, { status: "cancelled", cancelReason: reason.trim() })
  })
}

const MASTER_CODE = /^[A-Z0-9][A-Z0-9._-]*$/

export function saveGrade(input: Omit<ClothGrade, "id">, isNew: boolean) {
  const code = input.code.trim().toUpperCase()
  if (!MASTER_CODE.test(code)) throw new Error(t("Kode hanya boleh huruf, angka, titik, garis bawah dan strip."))
  const data = { ...input, code, name: input.name.trim() }
  return transaction(async (w) => {
    const current = await w.get(CLOTH_GRADES, code)
    if (isNew && current) throw new Error(t("Grade {code} sudah ada.", { code }))
    if (!isNew && !current) throw new Error(t("Grade {code} tidak ditemukan.", { code }))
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
  if (!MASTER_CODE.test(code)) throw new Error(t("Nomor mesin hanya boleh huruf, angka, titik, garis bawah dan strip."))
  const data = { ...input, code, name: input.name.trim() }
  return transaction(async (w) => {
    const current = await w.get(LOOMS, code)
    if (isNew && current) throw new Error(t("Mesin {code} sudah ada.", { code }))
    if (!isNew && !current) throw new Error(t("Mesin {code} tidak ditemukan.", { code }))
    await (isNew ? w.set(LOOMS, code, data) : w.update(LOOMS, code, data))
  })
}
