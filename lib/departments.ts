import { addRecord, transaction, updateRecord } from "@/lib/db"
import { PRODUCTION_DEPARTMENTS } from "@/lib/production"
import { t } from "@/lib/i18n"

/**
 * Departments: `departments/{code}` (same shape as the earlier version's, so its data reads again).
 * The code never changes; departments are deactivated, never deleted. Inventory items may name one.
 */
export const DEPARTMENTS = "departments"

export type Department = { id: string; code: string; name: string; active: boolean }

export const DEPARTMENT_CODE = /^[A-Z0-9][A-Z0-9._-]*$/

export const departmentLabel = (d: Pick<Department, "code" | "name">) => (d.name && d.name !== d.code ? `${d.code} · ${d.name}` : d.code)

export function saveDepartment(input: Omit<Department, "id">, isNew: boolean) {
  const code = input.code.trim().toUpperCase()
  if (!DEPARTMENT_CODE.test(code)) throw new Error(t("Kode hanya boleh huruf, angka, titik, garis bawah dan strip."))
  const data = { ...input, code, name: input.name.trim() }
  return isNew ? addRecord(DEPARTMENTS, data, code) : updateRecord(DEPARTMENTS, code, data)
}

/** Adds the missing production departments (Extruder, Loom, Laminasi, Packing). Returns the codes added. */
export function addProductionDepartments() {
  return transaction(async (w) => {
    const added: string[] = []
    for (const d of PRODUCTION_DEPARTMENTS) {
      if (await w.get(DEPARTMENTS, d.code)) continue
      await w.set(DEPARTMENTS, d.code, { code: d.code, name: d.name, active: true })
      added.push(d.code)
    }
    return added
  })
}
