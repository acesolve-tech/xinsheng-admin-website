import { transaction } from "@/lib/db"
import { t } from "@/lib/i18n"

/**
 * Suppliers of raw material (client: Laporan_Bahan_Baku · SUPPLIER, A code · B name), `suppliers/{code}`.
 * Picked on Truk masuk. The code never changes; suppliers are deactivated, never deleted.
 */
export const SUPPLIERS = "suppliers"

export type Supplier = { id: string; code: string; name: string; active: boolean }

const CODE = /^[A-Z0-9][A-Z0-9._-]*$/

export const supplierLabel = (s: Pick<Supplier, "code" | "name">) => (s.name ? `${s.code} · ${s.name}` : s.code)

export function saveSupplier(input: Omit<Supplier, "id">, isNew: boolean) {
  const code = input.code.trim().toUpperCase()
  if (!CODE.test(code)) throw new Error(t("Kode hanya boleh huruf, angka, titik, garis bawah dan strip."))
  if (!input.name.trim()) throw new Error(t("Nama supplier wajib diisi."))
  const data = { code, name: input.name.trim(), active: input.active }
  return transaction(async (w) => {
    const current = await w.get(SUPPLIERS, code)
    if (isNew && current) throw new Error(t("Supplier {code} sudah ada.", { code }))
    if (!isNew && !current) throw new Error(t("Supplier {code} tidak ditemukan.", { code }))
    await (isNew ? w.set(SUPPLIERS, code, data) : w.update(SUPPLIERS, code, data))
  })
}
