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
    .filter((t) => !q || [t.number, t.plate, t.driver, t.supplierName, t.itemCode, t.itemName].some((v) => v?.toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  const totalNet = round3(shown.reduce((s, t) => s + t.net, 0))
  // Dirty and clean raw material both come in by truck; inactive items don't.
  const choosable = items.filter((i) => i.active)
  const activeSuppliers = suppliers.data.filter((s) => s.active !== false)

  const columns: Column<TruckWeighing>[] = [
    {
      header: "No. / tanggal",
      cell: (t) => (
        <div>
          <div className="font-medium whitespace-nowrap">{t.number}</div>
          <div className="text-xs text-muted-foreground">{formatDay(t.date)}</div>
        </div>
      ),
    },
    {
      header: "Truk",
      cell: (t) => (
        <div>
          <div className="font-medium">{t.plate}</div>
          <div className="text-xs text-muted-foreground">{[t.driver, t.supplierName].filter(Boolean).join(" · ")}</div>
        </div>
      ),
    },
    { header: "Bahan baku", cell: (t) => itemLabel({ code: t.itemCode, name: t.itemName }) },
    { header: "Berat 1 / 2 (kg)", cell: (t) => `${formatNumber(t.weight1)} / ${formatNumber(t.weight2)}`, className: "hidden text-right tabular-nums md:table-cell" },
    { header: "Neto (kg)", cell: (t) => <span className="font-semibold text-success">{formatNumber(t.net)}</span>, className: "text-right tabular-nums" },
    { header: "Catatan", cell: (t) => <span className="text-xs whitespace-normal">{t.notes}</span>, className: "hidden lg:table-cell" },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <Input className="w-full sm:w-56" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari no., plat, supplier…" aria-label="Cari truk" />
        <span className="text-sm text-muted-foreground">
          {shown.length} truk · neto <strong>{formatNumber(totalNet)} kg</strong>
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!shown.length}
          onClick={() =>
            exportRows(`Truk_masuk_${month}.xlsx`, "TIMBANGAN", [
              { header: "No.", value: (t: TruckWeighing) => t.number, width: 16 },
              { header: "Tanggal", value: (t) => t.date, width: 12 },
              { header: "No. polisi", value: (t) => t.plate },
              { header: "Sopir", value: (t) => t.driver },
              { header: "Supplier", value: (t) => t.supplierName, width: 24 },
              { header: "Kode", value: (t) => t.itemCode },
              { header: "Bahan baku", value: (t) => t.itemName, width: 28 },
              { header: "Berat 1 (kg)", value: (t) => t.weight1 },
              { header: "Berat 2 (kg)", value: (t) => t.weight2 },
              { header: "Neto (kg)", value: (t) => t.net },
              { header: "Catatan", value: (t) => t.notes, width: 30 },
            ], shown).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          Unduh Excel
        </Button>
        <Button variant="outline" onClick={() => setManaging(true)}>
          <UsersIcon />
          Supplier
        </Button>
        <Button onClick={() => setAdding(true)} disabled={!choosable.length || !activeSuppliers.length}>
          <PlusIcon />
          Truk masuk
        </Button>
      </div>
      {!suppliers.loading && !activeSuppliers.length && <p className="text-sm text-warning">Tambahkan supplier dulu lewat tombol Supplier.</p>}

      <DataTable columns={columns} {...trucks} data={shown} empty="Belum ada truk masuk bulan ini." />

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
      toast.success(`${number} disimpan: ${formatNumber(net)} ${unit} masuk stok.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="min-w-0">
      <DialogHeader>
        <DialogTitle>Truk masuk</DialogTitle>
        <DialogDescription>Neto (berat 1 − berat 2) langsung masuk stok bahan baku.</DialogDescription>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="tdate">Tanggal</FieldLabel>
          <Input id="tdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="tplate">No. polisi</FieldLabel>
          <Input id="tplate" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} placeholder="B 1234 XYZ" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="tdriver">Sopir</FieldLabel>
          <Input id="tdriver" value={driver} onChange={(e) => setDriver(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="tsupplier">Supplier</FieldLabel>
          <SimpleSelect id="tsupplier" value={supplier} onChange={setSupplier} options={suppliers.map((s) => ({ value: s.code, label: supplierLabel(s) }))} placeholder="Pilih supplier" required />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="titem">Bahan baku</FieldLabel>
          <SimpleSelect id="titem" value={item} onChange={setItem} options={items.map((i) => ({ value: i.id, label: itemLabel(i) }))} placeholder="Pilih bahan baku" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="tw1">Berat 1 · isi (kg)</FieldLabel>
          <NumberInput id="tw1" value={weight1} onChange={setWeight1} placeholder="0" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="tw2">Berat 2 · kosong (kg)</FieldLabel>
          <NumberInput id="tw2" value={weight2} onChange={setWeight2} placeholder="0" required />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="tnotes">Catatan</FieldLabel>
          <Input id="tnotes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className={`sm:col-span-2 rounded-lg px-3 py-2 text-sm ${net != null && net <= 0 ? "bg-warning-soft text-warning" : "bg-muted/50"}`}>
          Neto: <strong className="text-base tabular-nums">{net == null ? "—" : `${formatNumber(net)} kg`}</strong>
          {net != null && net <= 0 && " · berat 2 harus lebih kecil dari berat 1"}
        </div>
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Batal</DialogClose>
        <Button type="submit" disabled={busy || net == null || net <= 0}>
          {busy ? "Menyimpan…" : "Simpan"}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Supplier list (client: SUPPLIER sheet) with add / edit in the same dialog. */
function SupplierList({ suppliers, loading }: { suppliers: Supplier[]; loading: boolean }) {
  const [editing, setEditing] = useState<Supplier | "new" | null>(null)
  const columns: Column<Supplier>[] = [
    { header: "Kode", cell: (s) => <span className="font-medium">{s.code}</span> },
    { header: "Nama", cell: (s) => s.name },
    { header: "Status", cell: (s) => s.active === false && <Badge variant="outline">Nonaktif</Badge> },
    {
      header: "",
      cell: (s) => (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => setEditing(s)}>
            <PencilIcon />
            Ubah
          </Button>
        </div>
      ),
    },
  ]
  if (editing) return <SupplierForm supplier={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
  return (
    <div className="min-w-0">
      <DialogHeader>
        <DialogTitle>Supplier</DialogTitle>
        <DialogDescription>Supplier bahan baku yang dipilih saat Truk masuk.</DialogDescription>
      </DialogHeader>
      <div className="my-4 flex flex-col gap-2">
        <Button size="sm" className="self-end" onClick={() => setEditing("new")}>
          <PlusIcon />
          Tambah supplier
        </Button>
        <DataTable columns={columns} data={suppliers} loading={loading} error={null} empty="Belum ada supplier." />
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Tutup</DialogClose>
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
      toast.success(`Supplier ${code.toUpperCase()} disimpan.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{supplier ? `Ubah supplier ${supplier.code}` : "Tambah supplier"}</DialogTitle>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="scode">Kode</FieldLabel>
          <Input id="scode" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="SUP001" disabled={!!supplier} required />
          {!supplier && <FieldDescription>Tidak bisa diubah setelah disimpan.</FieldDescription>}
        </Field>
        <Field>
          <FieldLabel htmlFor="sname">Nama</FieldLabel>
          <Input id="sname" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        {supplier && (
          <Field orientation="horizontal" className="sm:col-span-2">
            <Checkbox id="sactive" checked={active} onCheckedChange={setActive} />
            <FieldLabel htmlFor="sactive">Aktif</FieldLabel>
          </Field>
        )}
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <Button variant="outline" type="button" onClick={onDone}>
          Kembali
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Menyimpan…" : "Simpan"}
        </Button>
      </DialogFooter>
    </form>
  )
}
