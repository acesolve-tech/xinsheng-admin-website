import { transaction } from "@/lib/db"
import { INVENTORY_ITEMS, move, round3, type InventoryItem } from "@/lib/inventory"
import { nextNumber, savedBy, type SavedBy } from "@/lib/production"
import { SUPPLIERS, type Supplier } from "@/lib/suppliers"
import { t } from "@/lib/i18n"

/**
 * Truk masuk (client: Laporan_Bahan_Baku · TIMBANGAN), `truckWeighings/{auto id}`, number TM/26K00001.
 * Weight 1 (full) − weight 2 (empty) = net, which goes into the raw material's stock as a "Truk masuk"
 * movement. Saved weighings are final; a mistake is fixed with an opposite movement in Stok masuk / keluar.
 */
export const TRUCKS = "truckWeighings"

export type TruckWeighing = SavedBy & {
  id: string
  number: string
  /** YYYY-MM-DD */
  date: string
  plate: string
  driver: string
  /** Supplier code (`suppliers`) and its name at the time. */
  supplier: string
  supplierName: string
  item: string
  itemCode: string
  itemName: string
  weight1: number
  weight2: number
  net: number
  notes: string
  /** Set when the item is test data (code UJI-…), so Data uji can delete it. */
  test?: boolean
}

export type TruckInput = { date: string; plate: string; driver: string; supplier: string; item: string; weight1: number | null; weight2: number | null; notes: string }

export const netOf = (weight1: number | null, weight2: number | null) => (weight1 == null || weight2 == null ? null : round3(weight1 - weight2))

/** Saves a weighing and adds the net to stock. Returns the TM number. */
export function saveTruck(input: TruckInput) {
  if (!input.plate.trim()) throw new Error(t("No. polisi wajib diisi."))
  if (!input.supplier) throw new Error(t("Pilih supplier."))
  if (!input.item) throw new Error(t("Pilih bahan baku."))
  if (!(input.weight1 && input.weight1 > 0) || !(input.weight2 && input.weight2 > 0)) throw new Error(t("Berat 1 dan berat 2 harus lebih dari 0."))
  const net = netOf(input.weight1, input.weight2)!
  if (net <= 0) throw new Error(t("Berat 2 (kosong) harus lebih kecil dari berat 1 (isi)."))
  return transaction(async (w) => {
    const item = await w.get<InventoryItem>(INVENTORY_ITEMS, input.item)
    if (!item?.active) throw new Error(t("Bahan baku tidak ditemukan atau tidak aktif."))
    const supplier = await w.get<Supplier>(SUPPLIERS, input.supplier)
    if (!supplier) throw new Error(t("Supplier tidak ditemukan."))
    const id = w.newId(TRUCKS)
    const number = await nextNumber(w, "TM", input.date)
    const plate = input.plate.trim().toUpperCase()
    await move(w, { item: input.item, in: net, out: 0 }, { date: input.date, note: `Truk masuk ${plate} · ${supplier.name}`, batch: id, kind: "truck", ref: { path: TRUCKS, id, number } })
    const truck: Omit<TruckWeighing, "id"> = {
      number,
      date: input.date,
      plate,
      driver: input.driver.trim(),
      supplier: supplier.code,
      supplierName: supplier.name,
      item: input.item,
      itemCode: item.code ?? "",
      itemName: item.name,
      weight1: round3(input.weight1!),
      weight2: round3(input.weight2!),
      net,
      notes: input.notes.trim(),
      test: /^UJI-/i.test(item.code ?? ""),
      ...savedBy(),
    }
    await w.set(TRUCKS, id, truck)
    return number
  })
}
