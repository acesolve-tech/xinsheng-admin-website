import { transaction, type Writer } from "@/lib/db"
import { INVENTORY_ITEMS, move, round3, type InventoryItem } from "@/lib/inventory"
import { nextNumber, savedBy, type SavedBy } from "@/lib/production"

/**
 * Truk masuk (truck weighing), `truckWeighings/{auto id}`. Weighed full on arrival (weight 1): saved as
 * "Truk di lokasi", no stock change yet. Weighed empty when it leaves (weight 2): only then the raw
 * material goes up by the net (weight 1 − weight 2). A truck still on site can be cancelled with a reason;
 * a weighed-out truck is final (a mistake is fixed with an opposite movement in Stok masuk / keluar).
 */
export const TRUCKS = "truckWeighings"
export const TRUCK_STATUS = { onsite: "Truk di lokasi", stocked: "Masuk stok", cancelled: "Dibatalkan" } as const
export type TruckStatus = keyof typeof TRUCK_STATUS

export type TruckWeighing = SavedBy & {
  id: string
  /** TM/26K00001, assigned on first save. */
  number: string
  /** YYYY-MM-DD */
  date: string
  plate: string
  driver: string
  container: string
  supplier: string
  item: string
  itemCode: string
  itemName: string
  /** HH:MM */
  timeIn: string
  timeOut: string
  weight1: number
  weight2: number | null
  net: number | null
  moisture: number | null
  notes: string
  status: TruckStatus
  cancelReason: string
  /** Set when the item is test data (code UJI-…), so Data uji can delete it. */
  test?: boolean
}

export type ArrivalInput = Pick<TruckWeighing, "date" | "plate" | "driver" | "container" | "supplier" | "item" | "timeIn" | "timeOut" | "weight1" | "weight2" | "moisture" | "notes">

/** Above this many kg net a weighing gets a warning (still allowed). */
export const MAX_NET_KG = 40_000

export const netOf = (weight1: number | null, weight2: number | null) => (weight1 == null || weight2 == null ? null : round3(weight1 - weight2))

/** Shown live and confirmed before saving. */
export function weightWarnings(weight1: number | null, weight2: number | null) {
  const net = netOf(weight1, weight2)
  const warnings: string[] = []
  if (weight1 != null && weight2 != null && weight2 > weight1) warnings.push("Berat 2 (kosong) lebih besar dari berat 1 (isi): neto minus.")
  if (net != null && net > MAX_NET_KG) warnings.push(`Neto di atas ${MAX_NET_KG.toLocaleString("id-ID")} kg.`)
  return warnings
}

export const nowTime = () => new Date().toTimeString().slice(0, 5)

/** Checks weight 2 and returns the weigh-out fields. */
function weighOutPatch(weight1: number, weight2: number, timeOut: string) {
  if (!(weight2 > 0)) throw new Error("Berat 2 harus lebih dari 0.")
  const net = netOf(weight1, weight2)!
  if (net <= 0) throw new Error("Neto harus lebih dari 0: berat 2 (kosong) harus lebih kecil dari berat 1 (isi).")
  return { weight2, net, timeOut, status: "stocked" as const }
}

/** The net goes into stock as a "Truk masuk" movement. */
function stockIn(w: Writer, id: string, t: Pick<TruckWeighing, "item" | "date" | "plate" | "supplier" | "number">, net: number) {
  return move(w, { item: t.item, in: net, out: 0 }, { date: t.date, note: `Truk masuk ${t.plate}${t.supplier ? ` · ${t.supplier}` : ""}`, batch: id, kind: "truck", ref: { path: TRUCKS, id, number: t.number } })
}

/**
 * Saves an arrival (new, or edits one still on site); with weight 2 filled it is weighed out at once.
 * Each truck document is written once per save (Firestore rules see one write).
 */
export function saveArrival(input: ArrivalInput, id?: string) {
  if (!(input.weight1 > 0)) throw new Error("Berat 1 harus lebih dari 0.")
  if (!input.item) throw new Error("Pilih bahan baku.")
  return transaction(async (w) => {
    const item = await w.get<InventoryItem>(INVENTORY_ITEMS, input.item)
    if (!item?.active) throw new Error("Bahan baku tidak ditemukan atau tidak aktif.")
    const { weight2, timeOut, ...arrival } = input
    const data = {
      ...arrival,
      plate: arrival.plate.trim().toUpperCase(),
      driver: arrival.driver.trim(),
      container: arrival.container.trim(),
      supplier: arrival.supplier.trim(),
      notes: arrival.notes.trim(),
      itemCode: item.code ?? "",
      itemName: item.name,
      test: /^UJI-/i.test(item.code ?? ""),
    }
    const out = weight2 != null ? weighOutPatch(input.weight1, weight2, timeOut || nowTime()) : null
    let number: string
    if (id) {
      const current = await w.get<TruckWeighing>(TRUCKS, id)
      if (current?.status !== "onsite") throw new Error("Hanya truk yang masih di lokasi yang bisa diubah.")
      number = current.number
      await w.update(TRUCKS, id, { ...data, ...out })
    } else {
      id = w.newId(TRUCKS)
      number = await nextNumber(w, "TM", input.date)
      await w.set(TRUCKS, id, { ...data, number, timeOut: "", weight2: null, net: null, status: "onsite", cancelReason: "", ...savedBy(), ...out } satisfies Omit<TruckWeighing, "id">)
    }
    if (out) await stockIn(w, id, { ...data, number }, out.net)
    return id
  })
}

/** Weighs a truck on site out and adds the net to stock. */
export function weighOut(id: string, weight2: number, timeOut = nowTime()) {
  return transaction(async (w) => {
    const t = await w.get<TruckWeighing>(TRUCKS, id)
    if (!t) throw new Error("Data truk tidak ditemukan.")
    if (t.status !== "onsite") throw new Error(`${t.number} sudah tidak di lokasi.`)
    const out = weighOutPatch(t.weight1, weight2, timeOut)
    await w.update(TRUCKS, id, out)
    await stockIn(w, id, t, out.net)
  })
}

/** Only a truck still on site; nothing has touched stock yet. */
export function cancelTruck(id: string, reason: string) {
  if (!reason.trim()) throw new Error("Alasan wajib diisi.")
  return transaction(async (w) => {
    const t = await w.get<TruckWeighing>(TRUCKS, id)
    if (t?.status !== "onsite") throw new Error("Hanya truk yang masih di lokasi yang bisa dibatalkan.")
    await w.update(TRUCKS, id, { status: "cancelled", cancelReason: reason.trim() })
  })
}
