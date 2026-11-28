import { transaction } from "@/lib/db"
import { nextNumber, savedBy, type SavedBy, type Shift } from "@/lib/production"

/**
 * Barang jadi (finished tarpaulin rolls). Products are `products/{code}` (the removed version's shape, so
 * its 123 imported products read again) with their live stock in `fgRolls` / `fgGw` / `fgNw` (new field
 * names: the removed version's `fgQty` is ignored). Every change is a `finishedMovements` doc: Packing
 * (PCK/…, rolls in) or Koreksi (KBJ/…, in or out). Stock never goes below zero; movements are never edited
 * or deleted (a mistake is fixed with a Koreksi). Delivery is out of scope for now.
 */
export const PRODUCTS = "products"
export const FINISHED_MOVEMENTS = "finishedMovements"

export type Product = {
  id: string
  code: string
  /** Loom base cloth, e.g. 兰灰布 ABU. */
  loom: string
  /** e.g. A2B */
  type: string
  /** e.g. 2x100m */
  size: string
  /** e.g. "BLUE/ORANGE 蓝橙" */
  colour: string
  colourZh?: string
  grossKg: number | null
  /** Paper core kg. */
  tubeKg: number | null
  netKg: number | null
  print: string
  unit?: string
  active: boolean
  fgRolls?: number
  fgGw?: number
  fgNw?: number
}

export const productLabel = (p: Pick<Product, "code" | "type" | "size" | "colour">) => [p.code, [p.type, p.size, p.colour].filter(Boolean).join(" ")].filter(Boolean).join(" · ")

export const FINISHED_KINDS = { packing: "Packing", correction: "Koreksi" } as const
export type FinishedKind = keyof typeof FINISHED_KINDS

export type FinishedMovement = SavedBy & {
  id: string
  number: string
  kind: FinishedKind
  date: string
  shift?: string
  product: string
  productLabel: string
  /** + in, − out */
  rolls: number
  gw: number
  nw: number
  /** Stock right after this movement. */
  rollsAfter: number
  sticker?: string
  packingGw?: number | null
  overPct?: number | null
  remarks: string
}

const round3 = (n: number) => Math.round(n * 1000) / 1000

export type PackingInput = {
  date: string
  shift: Shift | ""
  product: string
  rolls: number | null
  gw: number | null
  nw: number | null
  sticker: string
  packingGw: number | null
  overPct: number | null
  remarks: string
}

async function post(kind: FinishedKind, input: { date: string; shift?: string; product: string; rolls: number; gw: number; nw: number; remarks: string; sticker?: string; packingGw?: number | null; overPct?: number | null }) {
  return transaction(async (w) => {
    const p = await w.get<Product>(PRODUCTS, input.product)
    if (!p) throw new Error("Produk tidak ditemukan.")
    if (p.active === false) throw new Error(`Produk ${p.code} tidak aktif.`)
    const rolls = round3((p.fgRolls ?? 0) + input.rolls)
    const gw = round3((p.fgGw ?? 0) + input.gw)
    const nw = round3((p.fgNw ?? 0) + input.nw)
    if (rolls < 0) throw new Error(`Stok ${p.code} tidak cukup: ada ${p.fgRolls ?? 0} roll.`)
    const id = w.newId(FINISHED_MOVEMENTS)
    const number = await nextNumber(w, kind === "packing" ? "PCK" : "KBJ", input.date)
    const movement: Omit<FinishedMovement, "id"> = {
      number,
      kind,
      date: input.date,
      ...(input.shift && { shift: input.shift }),
      product: input.product,
      productLabel: productLabel(p),
      rolls: round3(input.rolls),
      gw: round3(input.gw),
      nw: round3(input.nw),
      rollsAfter: rolls,
      ...(input.sticker && { sticker: input.sticker }),
      ...(input.packingGw != null && { packingGw: input.packingGw }),
      ...(input.overPct != null && { overPct: input.overPct }),
      remarks: input.remarks.trim(),
      ...savedBy(),
    }
    await w.set(FINISHED_MOVEMENTS, id, movement)
    // Weights can't go below zero either; rounding leftovers are cleared when the last roll leaves.
    await w.update(PRODUCTS, input.product, { fgRolls: rolls, fgGw: rolls ? Math.max(gw, 0) : 0, fgNw: rolls ? Math.max(nw, 0) : 0 })
    return number
  })
}

/** Packing: finished rolls of one product into stock. */
export function savePacking(f: PackingInput) {
  if (!f.shift) throw new Error("Pilih shift.")
  if (!f.product) throw new Error("Pilih produk.")
  if (!f.rolls || f.rolls <= 0 || !Number.isInteger(f.rolls)) throw new Error("Jumlah roll harus bilangan bulat lebih dari 0.")
  if (f.gw == null || f.gw <= 0 || f.nw == null || f.nw <= 0) throw new Error("GW dan NW harus lebih dari 0.")
  return post("packing", { date: f.date, shift: f.shift, product: f.product, rolls: f.rolls, gw: f.gw, nw: f.nw, remarks: f.remarks, sticker: f.sticker.trim(), packingGw: f.packingGw, overPct: f.overPct })
}

/** Koreksi: rolls (and weights) in or out of a product's stock, with a reason. */
export function saveFinishedCorrection(f: { date: string; product: string; direction: "in" | "out" | ""; rolls: number | null; gw: number | null; nw: number | null; reason: string }) {
  if (!f.product) throw new Error("Pilih produk.")
  if (!f.direction) throw new Error("Pilih masuk atau keluar.")
  if (!f.rolls || f.rolls <= 0 || !Number.isInteger(f.rolls)) throw new Error("Jumlah roll harus bilangan bulat lebih dari 0.")
  if (!f.reason.trim()) throw new Error("Alasan koreksi wajib diisi.")
  const sign = f.direction === "in" ? 1 : -1
  return post("correction", { date: f.date, product: f.product, rolls: sign * f.rolls, gw: sign * (f.gw ?? 0), nw: sign * (f.nw ?? 0), remarks: f.reason })
}

const PRODUCT_CODE = /^[A-Z0-9][A-Z0-9._-]*$/

export type ProductInput = Omit<Product, "id" | "fgRolls" | "fgGw" | "fgNw">

export function saveProduct(input: ProductInput, isNew: boolean) {
  const code = input.code.trim().toUpperCase()
  if (!PRODUCT_CODE.test(code)) throw new Error("Kode hanya boleh huruf, angka, titik, garis bawah dan strip.")
  const data = { ...input, code, loom: input.loom.trim(), type: input.type.trim(), size: input.size.trim(), colour: input.colour.trim(), colourZh: (input.colourZh ?? "").trim(), print: input.print.trim() }
  return transaction(async (w) => {
    const current = await w.get(PRODUCTS, code)
    if (isNew && current) throw new Error(`Produk ${code} sudah ada.`)
    if (!isNew && !current) throw new Error(`Produk ${code} tidak ditemukan.`)
    await (isNew ? w.set(PRODUCTS, code, { ...data, fgRolls: 0, fgGw: 0, fgNw: 0 }) : w.update(PRODUCTS, code, data))
  })
}
