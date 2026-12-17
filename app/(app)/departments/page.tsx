"use client"

import { useState } from "react"
import Link from "next/link"
import { FactoryIcon, PencilIcon, PlusIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCollection } from "@/hooks/use-collection"
import { DEPARTMENTS, addProductionDepartments, saveDepartment, type Department } from "@/lib/departments"
import { INVENTORY_ITEMS, type InventoryItem } from "@/lib/inventory"
import { t } from "@/lib/i18n"

export default function DepartmentsPage() {
  const departments = useCollection<Department>(DEPARTMENTS, { orderBy: "code" })
  const items = useCollection<InventoryItem>(INVENTORY_ITEMS)
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState<Department | "new" | null>(null)

  const used = new Map<string, number>()
  for (const i of items.data) if (i.department) used.set(i.department, (used.get(i.department) ?? 0) + 1)
  const shown = departments.data.filter((d) => showInactive || d.active !== false)

  const columns: Column<Department>[] = [
    { header: t("Kode"), cell: (d) => <span className="font-medium">{d.code}</span> },
    { header: t("Nama"), cell: (d) => d.name },
    {
      header: t("Bahan baku"),
      cell: (d) =>
        used.get(d.code) ? (
          <Link className="underline underline-offset-4" href={`/inventory?department=${encodeURIComponent(d.code)}`}>
            {t("{n} bahan baku", { n: used.get(d.code) })}
          </Link>
        ) : (
          <span className="text-muted-foreground">0</span>
        ),
      className: "text-right tabular-nums",
    },
    { header: t("Status"), cell: (d) => d.active === false && <Badge variant="outline">{t("Nonaktif")}</Badge> },
    {
      header: "",
      cell: (d) => (
        <Button size="sm" variant="outline" onClick={() => setEditing(d)} aria-label={t("Ubah {code}", { code: d.code })}>
          <PencilIcon />
          {t("Ubah")}
        </Button>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Field orientation="horizontal" className="w-auto">
          <Checkbox id="inactive" checked={showInactive} onCheckedChange={setShowInactive} />
          <FieldLabel htmlFor="inactive">{t("Tampilkan nonaktif")}</FieldLabel>
        </Field>
        <span className="text-sm text-muted-foreground">{t("{n} departemen", { n: shown.length })}</span>
        <Button
          variant="outline"
          className="ml-auto"
          onClick={async () => {
            try {
              const added = await addProductionDepartments()
              toast.success(added.length ? t("Departemen {codes} ditambahkan.", { codes: added.join(", ") }) : t("Departemen produksi sudah lengkap."))
            } catch (err) {
              toast.error(err instanceof Error ? err.message : String(err))
            }
          }}
        >
          <FactoryIcon />
          {t("Tambah departemen produksi")}
        </Button>
        <Button onClick={() => setEditing("new")}>
          <PlusIcon />
          {t("Tambah departemen")}
        </Button>
      </div>
      <DataTable
        columns={columns}
        {...departments}
        data={shown}
        empty={t("Belum ada departemen.")}
        rowClassName={(d) => (d.active === false ? "text-muted-foreground" : undefined)}
      />

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          {editing && <DepartmentForm department={editing === "new" ? null : editing} taken={new Set(departments.data.map((d) => d.code))} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Add (department = null) or edit; the code is locked once saved. */
function DepartmentForm({ department, taken, onDone }: { department: Department | null; taken: Set<string>; onDone: () => void }) {
  const [code, setCode] = useState(department?.code ?? "")
  const [name, setName] = useState(department?.name ?? "")
  const [active, setActive] = useState(department?.active !== false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const c = code.trim().toUpperCase()
    if (!department && taken.has(c)) return setError(t("Kode {code} sudah ada.", { code: c }))
    setError(null)
    setBusy(true)
    try {
      await saveDepartment({ code: c, name, active }, !department)
      toast.success(department ? t("Departemen {code} disimpan.", { code: c }) : t("Departemen {code} ditambahkan.", { code: c }))
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{department ? t("Ubah departemen {code}", { code: department.code }) : t("Tambah departemen")}</DialogTitle>
      </DialogHeader>
      <div className="my-6 flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="code">{t("Kode")}</FieldLabel>
          <Input id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="LOOM" disabled={!!department} required />
          {!department && <FieldDescription>{t("Tidak bisa diubah setelah disimpan.")}</FieldDescription>}
        </Field>
        <Field>
          <FieldLabel htmlFor="name">{t("Nama")}</FieldLabel>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Loom 织布" required />
        </Field>
        {department && (
          <Field orientation="horizontal">
            <Checkbox id="active" checked={active} onCheckedChange={setActive} />
            <FieldLabel htmlFor="active">{t("Aktif")}</FieldLabel>
          </Field>
        )}
        {error && <FieldError>{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>{t("Batal")}</DialogClose>
        <Button type="submit" disabled={busy}>
          {busy ? t("Menyimpan…") : t("Simpan")}
        </Button>
      </DialogFooter>
    </form>
  )
}
