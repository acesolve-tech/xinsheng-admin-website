import { auth } from "@/lib/firebase"
import { transaction, type Writer } from "@/lib/db"
import { formatNumber } from "@/lib/utils"
import { t } from "@/lib/i18n"

/**
 * Inventory: items in `inventoryItems/{auto id}` with their live `stock`, and every change of it in
 * `inventoryMovements` (in and/or out, date, note). Stock only changes through `saveMovements`, which
 * writes the movement and the new stock in one transaction and never lets stock go below zero.
 * Movements are never edited or deleted; a mistake is fixed with an opposite movement.
 * Item codes are unique: `inventoryCodes/{code}` = { item } reserves each one.
 */
export const INVENTORY_ITEMS = "inventoryItems"
export const INVENTORY_MOVEMENTS = "inventoryMovements"
const INVENTORY_CODES = "inventoryCodes"

export type InventoryItem = {
  id: string
  /** Item code, unique, e.g. BB001; items added before codes existed have none until edited. */
  code?: string
  name: string
  /** kg, roll, pcs… */
  unit: string
  /** Optional heading, e.g. Benang. */
  group: string
  /** Optional department code (`departments`); "" or missing = none. */
  department?: string
  /** Its inventory account (linked to inventory in Daftar akun, e.g. 105101); needed for HPP bulanan. */
  account?: string
  /** Asli / Kotor / Bersih / Daur ulang; missing = not set. */
  condition?: Condition | ""
  /** Dirty items: the id of the item it becomes after washing (suggested as Cuci / recycle output). */
  cleanTo?: string
  /** Warn when stock is below this; null or missing = no warning. */
  minStock?: number | null
  stock: number
  active: boolean
}

export const CONDITIONS = { original: "Asli", dirty: "Kotor (perlu dicuci)", clean: "Bersih", recycled: "Daur ulang" } as const
export type Condition = keyof typeof CONDITIONS

/**
 * What made a movement (Gudang production flow). Missing = typed in Stok masuk / keluar (a correction or
 * opening stock) or, with `source`, made by a journal.
 */
export const MOVEMENT_KINDS = { truck: "Truk masuk", wash: "Cuci", recycle: "Recycle", extruder: "Extruder", laminasi: "Laminasi" } as const
export type MovementKind = keyof typeof MOVEMENT_KINDS

/** The document a movement belongs to, e.g. { path: "truckWeighings", id, number: "TM/26K00001" }. */
export type MovementRef = { path: string; id: string; number: string }

export const movementKindLabel = (m: Pick<InventoryMovement, "kind" | "source">) => (m.kind ? MOVEMENT_KINDS[m.kind] : m.source ? "Jurnal" : "Koreksi / manual")

export type InventoryMovement = {
  id: string
  item: string
  /** Copied so the history reads without the item list. */
  itemCode?: string
  itemName: string
  unit: string
  /** YYYY-MM-DD */
  date: string
  in: number
  out: number
  /** Stock of the item right after this movement was saved. */
  stockAfter: number
  note: string
  /** Movements saved together share it. */
  batch: string
  by: { uid: string; email: string | null }
  /** ISO time it was saved; orders movements of the same date. */
  savedAt: string
  /** Made by journaling (or cancelling) a bank row on an inventory-linked account. */
  source?: MovementSource
  /**
   * Rupiah value: what an "in" cost (purchase, opening stock), or the exact value an "out" takes away
   * (a cancelled purchase). Without it an in or out is valued at the item's average cost (`lib/costing.ts`).
   */
  value?: number
  kind?: MovementKind
  ref?: MovementRef
  /** Department code (e.g. EXTRUDER) and shift, when the movement belongs to one. */
  department?: string
  shift?: string
}

export type MovementSource = { kind: "journal"; journal: string; number: string }

export const UNITS = ["kg", "roll", "pcs", "meter", "liter", "sak", "karung", "dus"]

/** Quantities keep 3 decimals (grams on kg). */
export const round3 = (n: number) => Math.round(n * 1000) / 1000

export type ItemInput = Pick<InventoryItem, "name" | "unit" | "group"> & {
  code: string
  department: string
  account: string
  condition?: Condition | ""
  cleanTo?: string
  minStock?: number | null
}

/** Letters, digits and . _ - (it is also a document id), stored in capitals. */
export const ITEM_CODE = /^[A-Z0-9][A-Z0-9._-]*$/
export const cleanCode = (code: string) => code.trim().toUpperCase()

/** Next code after the highest of the most used prefix (BB009 → BB010); BRG001 when there are none. */
export function nextCode(codes: (string | undefined)[]) {
  const parts = codes.map((c) => c?.match(/^(.*?)(\d+)$/)).filter((m) => !!m)
  if (!parts.length) return "BRG001"
  const count = new Map<string, number>()
  for (const m of parts) count.set(m[1], (count.get(m[1]) ?? 0) + 1)
  const prefix = [...count].sort((a, b) => b[1] - a[1])[0][0]
  const same = parts.filter((m) => m[1] === prefix)
  const width = Math.max(...same.map((m) => m[2].length))
  return prefix + String(Math.max(...same.map((m) => Number(m[2]))) + 1).padStart(width, "0")
}

/** Reserves `code` for `item` (releasing `previous`); fails when another item has it. */
export async function claimCode(w: Writer, code: string, item: string, previous?: string) {
  if (!ITEM_CODE.test(code)) throw new Error(t("Kode \"{code}\" hanya boleh huruf, angka, titik, garis bawah dan strip.", { code }))
  if (code === previous) return
  const taken = await w.get<{ item: string }>(INVENTORY_CODES, code)
  if (taken && taken.item !== item) throw new Error(t("Kode {code} sudah dipakai bahan baku lain.", { code }))
  await w.set(INVENTORY_CODES, code, { item }, { silent: true })
  if (previous) await w.remove(INVENTORY_CODES, previous, { silent: true })
}
export type MovementInput = { item: string; in: number; out: number; value?: number }

/** Max items per save: each is two documents (movement + item) and their two log entries; Firestore allows 500 writes. */
export const MAX_PER_SAVE = 120

/** Adds an item; an opening stock (with its rupiah value) is saved as its first movement. Returns the id. */
export function addItem(input: ItemInput, opening: { qty: number; date: string; value?: number } | null) {
  return transaction(async (w) => {
    const id = w.newId(INVENTORY_ITEMS)
    const data = clean(input)
    await claimCode(w, data.code, id)
    await w.set(INVENTORY_ITEMS, id, { ...data, stock: 0, active: true })
    if (opening?.qty) await move(w, { item: id, in: opening.qty, out: 0, value: opening.value }, { date: opening.date, note: "Stok awal", batch: w.newId(INVENTORY_MOVEMENTS) })
    return id
  })
}

/** Code, name, unit, group and active; stock only changes through movements. */
export function updateItem(id: string, input: ItemInput & { active: boolean }) {
  return transaction(async (w) => {
    const item = await w.get<InventoryItem>(INVENTORY_ITEMS, id)
    if (!item) throw new Error(t("Bahan baku tidak ditemukan."))
    const data = clean(input)
    await claimCode(w, data.code, id, item.code)
    await w.update(INVENTORY_ITEMS, id, { ...data, active: input.active })
  })
}

/** Saves several items' in/out at once (all or nothing). Returns how many movements were saved. */
export function saveMovements(entries: MovementInput[], meta: { date: string; note: string }) {
  const rows = entries.filter((e) => e.in > 0 || e.out > 0)
  if (!rows.length) throw new Error(t("Isi jumlah masuk atau keluar dulu."))
  if (rows.length > MAX_PER_SAVE) throw new Error(t("Maksimal {n} bahan baku sekali simpan.", { n: MAX_PER_SAVE }))
  return transaction(async (w) => {
    const batch = w.newId(INVENTORY_MOVEMENTS)
    for (const e of rows) await move(w, e, { ...meta, batch })
    return rows.length
  })
}

const clean = (input: ItemInput) => {
  const code = cleanCode(input.code)
  if (!code) throw new Error(t("Kode bahan baku wajib diisi."))
  const extra = {
    ...(input.condition !== undefined && { condition: input.condition }),
    ...(input.cleanTo !== undefined && { cleanTo: input.condition === "dirty" ? input.cleanTo : "" }),
    ...(input.minStock !== undefined && { minStock: input.minStock != null && input.minStock > 0 ? input.minStock : null }),
  }
  return { code, name: input.name.trim(), unit: input.unit.trim(), group: input.group.trim(), department: input.department, account: input.account, ...extra }
}

/** One movement of one item inside a transaction: checks the stock, writes the movement and the new stock. */
export type MoveMeta = {
  date: string
  note: string
  batch: string
  source?: MovementSource
  kind?: MovementKind
  ref?: MovementRef
  department?: string
  shift?: string
}

/** Returns the item as it was before the movement. */
export async function move(w: Writer, e: MovementInput, meta: MoveMeta) {
  if (e.in < 0 || e.out < 0) throw new Error(t("Jumlah tidak boleh minus."))
  const item = await w.get<InventoryItem>(INVENTORY_ITEMS, e.item)
  if (!item) throw new Error(t("Bahan baku tidak ditemukan."))
  if (!item.active) throw new Error(t("{name} tidak aktif.", { name: item.name }))
  const stock = round3(item.stock + e.in - e.out)
  if (stock < 0) throw new Error(t("Stok {name} tidak cukup: ada {stock} {unit}, keluar {out} {unit}.", { name: item.name, stock: formatNumber(item.stock), out: formatNumber(e.out), unit: item.unit }))
  const user = auth.currentUser!
  const movement: Omit<InventoryMovement, "id"> = {
    item: e.item,
    itemCode: item.code ?? "",
    itemName: item.name,
    unit: item.unit,
    date: meta.date,
    in: round3(e.in),
    out: round3(e.out),
    stockAfter: stock,
    note: meta.note.trim(),
    batch: meta.batch,
    by: { uid: user.uid, email: user.email },
    savedAt: new Date().toISOString(),
    ...(meta.source && { source: meta.source }),
    ...(e.value != null && e.value > 0 && { value: Math.round(e.value * 100) / 100 }),
    ...(meta.kind && { kind: meta.kind }),
    ...(meta.ref && { ref: meta.ref }),
    ...(meta.department && { department: meta.department }),
    ...(meta.shift && { shift: meta.shift }),
  }
  await w.set(INVENTORY_MOVEMENTS, w.newId(INVENTORY_MOVEMENTS), movement)
  await w.update(INVENTORY_ITEMS, e.item, { stock })
  return item
}

/** "BB001 · Terpal bekas" */
export const itemLabel = (i: Pick<InventoryItem, "code" | "name">) => (i.code ? `${i.code} · ${i.name}` : i.name)
