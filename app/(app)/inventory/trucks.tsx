"use client"

import { useState } from "react"
import { DownloadIcon, PencilIcon, PlusIcon, UsersIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { MonthPicker } from "@/components/month-picker"
import { NumberInput } from "@/components/number-input"
import { SimpleSelect } from "@/components/simple-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCollection } from "@/hooks/use-collection"
import { itemLabel, round3, type InventoryItem } from "@/lib/inventory"
import { exportRows, monthRange } from "@/lib/production"
import { SUPPLIERS, saveSupplier, supplierLabel, type Supplier } from "@/lib/suppliers"
import { TRUCKS, netOf, saveTruck, type TruckWeighing } from "@/lib/truck"
import { formatDay, formatNumber, today } from "@/lib/utils"
import { t } from "@/lib/i18n"

/** Truk masuk: weighings of the month, the weighing form and the supplier list. */
export function Trucks({ items, initialSearch }: { items: InventoryItem[]; initialSearch: string }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [from, to] = monthRange(month)
  const trucks = useCollection<TruckWeighing>(TRUCKS, { where: [["date", ">=", from], ["date", "<", to]] })
  const suppliers = useCollection<Supplier>(SUPPLIERS, { orderBy: "code" })
  const [search, setSearch] = useState(initialSearch)
  const [adding, setAdding] = useState(false)
  const [managing, setManaging] = useState(false)

  const q = search.trim().toLowerCase()
  const shown = trucks.data
    .filter((r) => !q || [r.number, r.plate, r.driver, r.supplierName, r.itemCode, r.itemName].some((v) => v?.toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  const totalNet = round3(shown.reduce((s, r) => s + r.net, 0))
  // Dirty and clean raw material both come in by truck; inactive items don't.
  const choosable = items.filter((i) => i.active)
  const activeSuppliers = suppliers.data.filter((s) => s.active !== false)

  const columns: Column<TruckWeighing>[] = [
    {
      header: t("No. / tanggal"),
      cell: (r) => (
        <div>
          <div className="font-medium whitespace-nowrap">{r.number}</div>
          <div className="text-xs text-muted-foreground">{formatDay(r.date)}</div>
        </div>
      ),
    },
    {
      header: t("Truk"),
      cell: (r) => (
        <div>
          <div className="font-medium">{r.plate}</div>
          <div className="text-xs text-muted-foreground">{[r.driver, r.supplierName].filter(Boolean).join(" · ")}</div>
        </div>
      ),
    },
    { header: t("Bahan baku"), cell: (r) => itemLabel({ code: r.itemCode, name: r.itemName }) },
    { header: t("Berat 1 / 2 (kg)"), cell: (r) => `${formatNumber(r.weight1)} / ${formatNumber(r.weight2)}`, className: "hidden text-right tabular-nums md:table-cell" },
    { header: t("Neto (kg)"), cell: (r) => <span className="font-semibold text-success">{formatNumber(r.net)}</span>, className: "text-right tabular-nums" },
    { header: t("Catatan"), cell: (r) => <span className="text-xs whitespace-normal">{r.notes}</span>, className: "hidden lg:table-cell" },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <Input className="w-full sm:w-56" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Cari no., plat, supplier…")} aria-label={t("Cari truk")} />
        <span className="text-sm text-muted-foreground">
          {t("{n} truk · neto", { n: shown.length })} <strong>{formatNumber(totalNet)} kg</strong>
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!shown.length}
          onClick={() =>
            exportRows(`Truk_masuk_${month}.xlsx`, "TIMBANGAN", [
              { header: "No.", value: (r: TruckWeighing) => r.number, width: 16 },
              { header: "Tanggal", value: (r) => r.date, width: 12 },
              { header: "No. polisi", value: (r) => r.plate },
              { header: "Sopir", value: (r) => r.driver },
              { header: "Supplier", value: (r) => r.supplierName, width: 24 },
              { header: "Kode", value: (r) => r.itemCode },
              { header: "Bahan baku", value: (r) => r.itemName, width: 28 },
              { header: "Berat 1 (kg)", value: (r) => r.weight1 },
              { header: "Berat 2 (kg)", value: (r) => r.weight2 },
              { header: "Neto (kg)", value: (r) => r.net },
              { header: "Catatan", value: (r) => r.notes, width: 30 },
            ], shown).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          {t("Unduh Excel")}
        </Button>
        <Button variant="outline" onClick={() => setManaging(true)}>
          <UsersIcon />
          {t("Supplier")}
        </Button>
        <Button onClick={() => setAdding(true)} disabled={!choosable.length || !activeSuppliers.length}>
          <PlusIcon />
          {t("Truk masuk")}
        </Button>
      </div>
      {!suppliers.loading && !activeSuppliers.length && <p className="text-sm text-warning">{t("Tambahkan supplier dulu lewat tombol Supplier.")}</p>}

      <DataTable columns={columns} {...trucks} data={shown} empty={t("Belum ada truk masuk bulan ini.")} />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-2xl">{adding && <TruckForm items={choosable} suppliers={activeSuppliers} onDone={() => setAdding(false)} />}</DialogContent>
      </Dialog>
      <Dialog open={managing} onOpenChange={setManaging}>
        <DialogContent className="sm:max-w-2xl">{managing && <SupplierList suppliers={suppliers.data} loading={suppliers.loading} />}</DialogContent>
      </Dialog>
    </div>
  )
}

function TruckForm({ items, suppliers, onDone }: { items: InventoryItem[]; suppliers: Supplier[]; onDone: () => void }) {
  const [date, setDate] = useState(today)
  const [plate, setPlate] = useState("")
  const [driver, setDriver] = useState("")
  const [supplier, setSupplier] = useState("")
  const [item, setItem] = useState("")
  const [weight1, setWeight1] = useState<number | null>(null)
  const [weight2, setWeight2] = useState<number | null>(null)
  const [notes, setNotes] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const net = netOf(weight1, weight2)
  const unit = items.find((i) => i.id === item)?.unit ?? "kg"

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const number = await saveTruck({ date, plate, driver, supplier, item, weight1, weight2, notes })
      toast.success(t("{number} disimpan: {qty} {unit} masuk stok.", { number, qty: formatNumber(net), unit }))
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="min-w-0">
      <DialogHeader>
        <DialogTitle>{t("Truk masuk")}</DialogTitle>
        <DialogDescription>{t("Neto (berat 1 − berat 2) langsung masuk stok bahan baku.")}</DialogDescription>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="tdate">{t("Tanggal")}</FieldLabel>
          <Input id="tdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="tplate">{t("No. polisi")}</FieldLabel>
          <Input id="tplate" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} placeholder="B 1234 XYZ" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="tdriver">{t("Sopir")}</FieldLabel>
          <Input id="tdriver" value={driver} onChange={(e) => setDriver(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="tsupplier">{t("Supplier")}</FieldLabel>
          <SimpleSelect id="tsupplier" value={supplier} onChange={setSupplier} options={suppliers.map((s) => ({ value: s.code, label: supplierLabel(s) }))} placeholder={t("Pilih supplier")} required />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="titem">{t("Bahan baku")}</FieldLabel>
          <SimpleSelect id="titem" value={item} onChange={setItem} options={items.map((i) => ({ value: i.id, label: itemLabel(i) }))} placeholder={t("Pilih bahan baku")} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="tw1">{t("Berat 1 · isi (kg)")}</FieldLabel>
          <NumberInput id="tw1" value={weight1} onChange={setWeight1} placeholder="0" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="tw2">{t("Berat 2 · kosong (kg)")}</FieldLabel>
          <NumberInput id="tw2" value={weight2} onChange={setWeight2} placeholder="0" required />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="tnotes">{t("Catatan")}</FieldLabel>
          <Input id="tnotes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className={`sm:col-span-2 rounded-lg px-3 py-2 text-sm ${net != null && net <= 0 ? "bg-warning-soft text-warning" : "bg-muted/50"}`}>
          {t("Neto:")} <strong className="text-base tabular-nums">{net == null ? "—" : `${formatNumber(net)} kg`}</strong>
          {net != null && net <= 0 && ` · ${t("berat 2 harus lebih kecil dari berat 1")}`}
        </div>
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>{t("Batal")}</DialogClose>
        <Button type="submit" disabled={busy || net == null || net <= 0}>
          {busy ? t("Menyimpan…") : t("Simpan")}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Supplier list (client: SUPPLIER sheet) with add / edit in the same dialog. */
function SupplierList({ suppliers, loading }: { suppliers: Supplier[]; loading: boolean }) {
  const [editing, setEditing] = useState<Supplier | "new" | null>(null)
  const columns: Column<Supplier>[] = [
    { header: t("Kode"), cell: (s) => <span className="font-medium">{s.code}</span> },
    { header: t("Nama"), cell: (s) => s.name },
    { header: t("Status"), cell: (s) => s.active === false && <Badge variant="outline">{t("Nonaktif")}</Badge> },
    {
      header: "",
      cell: (s) => (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => setEditing(s)}>
            <PencilIcon />
            {t("Ubah")}
          </Button>
        </div>
      ),
    },
  ]
  if (editing) return <SupplierForm supplier={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
  return (
    <div className="min-w-0">
      <DialogHeader>
        <DialogTitle>{t("Supplier")}</DialogTitle>
        <DialogDescription>{t("Supplier bahan baku yang dipilih saat Truk masuk.")}</DialogDescription>
      </DialogHeader>
      <div className="my-4 flex flex-col gap-2">
        <Button size="sm" className="self-end" onClick={() => setEditing("new")}>
          <PlusIcon />
          {t("Tambah supplier")}
        </Button>
        <DataTable columns={columns} data={suppliers} loading={loading} error={null} empty={t("Belum ada supplier.")} />
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>{t("Tutup")}</DialogClose>
      </DialogFooter>
    </div>
  )
}

function SupplierForm({ supplier, onDone }: { supplier: Supplier | null; onDone: () => void }) {
  const [code, setCode] = useState(supplier?.code ?? "")
  const [name, setName] = useState(supplier?.name ?? "")
  const [active, setActive] = useState(supplier?.active !== false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await saveSupplier({ code, name, active }, !supplier)
      toast.success(t("Supplier {code} disimpan.", { code: code.toUpperCase() }))
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{supplier ? t("Ubah supplier {code}", { code: supplier.code }) : t("Tambah supplier")}</DialogTitle>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="scode">{t("Kode")}</FieldLabel>
          <Input id="scode" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="SUP001" disabled={!!supplier} required />
          {!supplier && <FieldDescription>{t("Tidak bisa diubah setelah disimpan.")}</FieldDescription>}
        </Field>
        <Field>
          <FieldLabel htmlFor="sname">{t("Nama")}</FieldLabel>
          <Input id="sname" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        {supplier && (
          <Field orientation="horizontal" className="sm:col-span-2">
            <Checkbox id="sactive" checked={active} onCheckedChange={setActive} />
            <FieldLabel htmlFor="sactive">{t("Aktif")}</FieldLabel>
          </Field>
        )}
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <Button variant="outline" type="button" onClick={onDone}>
          {t("Kembali")}
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? t("Menyimpan…") : t("Simpan")}
        </Button>
      </DialogFooter>
    </form>
  )
}
