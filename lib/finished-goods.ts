import { t } from "@/lib/i18n"
import { transaction } from "@/lib/db"
import { nextNumber, savedBy, type SavedBy, type Shift } from "@/lib/production"

/**
 * Barang jadi (client: STOCK_TERPAL · IN; products from TYPE_TERPAL_DAN_BAHAN_BAKU · TERPAL).
 * Products are `products/{code}` (the removed version's shape, so its imported products read again) with
 * their live stock in `fgRolls` / `fgGw` / `fgNw`. Every change is a `finishedMovements` doc: Packing
 * (PCK/…, rolls in), or the opposite movement that cancels a Packing entry (rolls out, never below zero).
 * Movements are never edited. Quantities only.
 */
export const PRODUCTS = "products"
export const FINISHED_MOVEMENTS = "finishedMovements"
export const PACKING_DEPARTMENT = "PACKING"

export type Product = {
  id: string
  code: string
  /** e.g. A2B */
  type: string
  /** e.g. 2x100m */
  size: string
  /** e.g. BLUE/ORANGE */
  colour: string
  /** Gross kg per roll. */
  grossKg: number | null
  /** Paper tube kg per roll. */
  tubeKg: number | null
  active: boolean
  fgRolls?: number
  fgGw?: number
  fgNw?: number
}

export const productLabel = (p: Pick<Product, "code" | "type" | "size" | "colour">) => [p.code, [p.type, p.size, p.colour].filter(Boolean).join(" ")].filter(Boolean).join(" · ")

export const FINISHED_KINDS = { packing: "Packing", cancel: "Batal packing" } as const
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
  /** Packing entries: set when cancelled. Cancel movements: the Packing entry they cancel. */
  cancelled?: boolean
  cancels?: string
  remarks: string
}

const round3 = (n: number) => Math.round(n * 1000) / 1000

/** GW = rolls × gross; NW = rolls × (gross − paper tube); over % = (packing GW − GW) ÷ GW. */
export function packingWeights(p: Pick<Product, "grossKg" | "tubeKg"> | undefined, rolls: number | null, packingGw: number | null) {
  if (!p || !rolls || p.grossKg == null) return null
  const gw = round3(rolls * p.grossKg)
  const nw = round3(rolls * (p.grossKg - (p.tubeKg ?? 0)))
  const overPct = packingGw != null && gw > 0 ? Math.round(((packingGw - gw) / gw) * 10000) / 100 : null
  return { gw, nw, overPct }
}

export type PackingInput = { date: string; shift: Shift | ""; product: string; rolls: number | null; sticker: string; packingGw: number | null }

/** Packing: finished rolls of one product into stock. Returns the PCK number. */
export function savePacking(f: PackingInput) {
  if (!f.shift) throw new Error(t("Pilih shift."))
  if (!f.product) throw new Error(t("Pilih produk."))
  if (!f.rolls || f.rolls <= 0 || !Number.isInteger(f.rolls)) throw new Error(t("Jumlah roll harus bilangan bulat lebih dari 0."))
  if (f.packingGw != null && f.packingGw <= 0) throw new Error(t("GW packing harus lebih dari 0, atau dikosongkan."))
  const shift = f.shift
  const rolls = f.rolls
  return transaction(async (w) => {
    const p = await w.get<Product>(PRODUCTS, f.product)
    if (!p) throw new Error(t("Produk tidak ditemukan."))
    if (p.active === false) throw new Error(t("Produk {code} tidak aktif.", { code: p.code }))
    const weights = packingWeights(p, rolls, f.packingGw)
    if (!weights) throw new Error(t("Isi dulu gross kg produk {code} di tab Produk.", { code: p.code }))
    const after = (p.fgRolls ?? 0) + rolls
    const id = w.newId(FINISHED_MOVEMENTS)
    const number = await nextNumber(w, "PCK", f.date)
    const movement: Omit<FinishedMovement, "id"> = {
      number,
      kind: "packing",
      date: f.date,
      shift,
      product: f.product,
      productLabel: productLabel(p),
      rolls,
      gw: weights.gw,
      nw: weights.nw,
      rollsAfter: after,
      ...(f.sticker.trim() && { sticker: f.sticker.trim() }),
      packingGw: f.packingGw,
      overPct: weights.overPct,
      remarks: "",
      ...savedBy(),
    }
    await w.set(FINISHED_MOVEMENTS, id, movement)
    await w.update(PRODUCTS, f.product, { fgRolls: after, fgGw: round3((p.fgGw ?? 0) + weights.gw), fgNw: round3((p.fgNw ?? 0) + weights.nw) })
    return number
  })
}

/** Cancels a Packing entry with an opposite movement (rolls out); refused when the rolls are no longer in stock. */
export function cancelPacking(id: string, reason: string) {
  if (!reason.trim()) throw new Error(t("Alasan wajib diisi."))
  return transaction(async (w) => {
    const m = await w.get<FinishedMovement>(FINISHED_MOVEMENTS, id)
    if (!m || m.kind !== "packing") throw new Error(t("Data packing tidak ditemukan."))
    if (m.cancelled) throw new Error(t("{number} sudah dibatalkan.", { number: m.number }))
    const p = await w.get<Product>(PRODUCTS, m.product)
    if (!p) throw new Error(t("Produk tidak ditemukan."))
    const after = (p.fgRolls ?? 0) - m.rolls
    if (after < 0) throw new Error(t("Stok {code} tinggal {stock} roll; tidak bisa membatalkan {rolls} roll.", { code: p.code, stock: p.fgRolls ?? 0, rolls: m.rolls }))
    const cancelId = w.newId(FINISHED_MOVEMENTS)
    const cancel: Omit<FinishedMovement, "id"> = {
      number: m.number,
      kind: "cancel",
      date: m.date,
      ...(m.shift && { shift: m.shift }),
      product: m.product,
      productLabel: m.productLabel,
      rolls: -m.rolls,
      gw: -m.gw,
      nw: -m.nw,
      rollsAfter: after,
      cancels: id,
      remarks: reason.trim(),
      ...savedBy(),
    }
    await w.set(FINISHED_MOVEMENTS, cancelId, cancel)
    await w.update(FINISHED_MOVEMENTS, id, { cancelled: true })
    // Rounding leftovers are cleared when the last roll leaves.
    await w.update(PRODUCTS, m.product, { fgRolls: after, fgGw: after ? Math.max(round3((p.fgGw ?? 0) - m.gw), 0) : 0, fgNw: after ? Math.max(round3((p.fgNw ?? 0) - m.nw), 0) : 0 })
  })
}

const PRODUCT_CODE = /^[A-Z0-9][A-Z0-9._-]*$/

export type ProductInput = Pick<Product, "code" | "type" | "size" | "colour" | "grossKg" | "tubeKg" | "active">

export function saveProduct(input: ProductInput, isNew: boolean) {
  const code = input.code.trim().toUpperCase()
  if (!PRODUCT_CODE.test(code)) throw new Error(t("Kode hanya boleh huruf, angka, titik, garis bawah dan strip."))
  if (!(input.grossKg && input.grossKg > 0)) throw new Error(t("Gross kg harus lebih dari 0."))
  if (input.tubeKg != null && (input.tubeKg < 0 || input.tubeKg >= input.grossKg)) throw new Error(t("Kg paper tube harus di antara 0 dan gross kg."))
  const data = { code, type: input.type.trim(), size: input.size.trim(), colour: input.colour.trim(), grossKg: input.grossKg, tubeKg: input.tubeKg ?? 0, active: input.active }
  return transaction(async (w) => {
    const current = await w.get(PRODUCTS, code)
    if (isNew && current) throw new Error(t("Produk {code} sudah ada.", { code }))
    if (!isNew && !current) throw new Error(t("Produk {code} tidak ditemukan.", { code }))
    await (isNew ? w.set(PRODUCTS, code, { ...data, fgRolls: 0, fgGw: 0, fgNw: 0 }) : w.update(PRODUCTS, code, data))
  })
}
