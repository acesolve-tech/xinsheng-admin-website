"use client"

import { useState } from "react"
import { CircleXIcon, DownloadIcon, PencilIcon, PlusIcon, ScaleIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { MonthPicker } from "@/components/month-picker"
import { NumberInput } from "@/components/number-input"
import { ReasonDialog } from "@/components/reason-dialog"
import { SimpleSelect } from "@/components/simple-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCollection } from "@/hooks/use-collection"
import { itemLabel, type InventoryItem } from "@/lib/inventory"
import { exportRows, monthRange } from "@/lib/production"
import { TRUCKS, TRUCK_STATUS, cancelTruck, netOf, nowTime, saveArrival, weighOut, weightWarnings, type TruckStatus, type TruckWeighing } from "@/lib/truck"
import { cn, formatDay, formatNumber, today } from "@/lib/utils"

const STATUS_BADGE: Record<TruckStatus, "warning" | "success" | "outline"> = { onsite: "warning", stocked: "success", cancelled: "outline" }

/** Truk masuk: trucks of a month plus every truck still on site, whatever its date. */
export function Trucks({ items, initialSearch }: { items: InventoryItem[]; initialSearch: string }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [from, to] = monthRange(month)
  const inMonth = useCollection<TruckWeighing>(TRUCKS, { where: [["date", ">=", from], ["date", "<", to]] })
  const onsite = useCollection<TruckWeighing>(TRUCKS, { where: [["status", "==", "onsite"]] })
  const [status, setStatus] = useState("")
  const [search, setSearch] = useState(initialSearch)
  const [editing, setEditing] = useState<TruckWeighing | "new" | null>(null)
  const [weighing, setWeighing] = useState<TruckWeighing | null>(null)
  const [cancelling, setCancelling] = useState<TruckWeighing | null>(null)

  const all = new Map([...inMonth.data, ...onsite.data].map((t) => [t.id, t]))
  const q = search.trim().toLowerCase()
  const shown = [...all.values()]
    .filter((t) => (!status || t.status === status) && (!q || [t.number, t.plate, t.driver, t.supplier, t.itemCode, t.itemName].some((v) => v?.toLowerCase().includes(q))))
    // Trucks on site first, then newest first.
    .sort((a, b) => Number(b.status === "onsite") - Number(a.status === "onsite") || b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  const stocked = shown.filter((t) => t.status === "stocked")
  const totalNet = stocked.reduce((s, t) => s + (t.net ?? 0), 0)
  const suppliers = [...new Set([...all.values()].map((t) => t.supplier).filter(Boolean))].sort()
  const active = items.filter((i) => i.active)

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
          <div className="text-xs text-muted-foreground">{[t.driver, t.supplier].filter(Boolean).join(" · ")}</div>
        </div>
      ),
    },
    { header: "Bahan baku", cell: (t) => itemLabel({ code: t.itemCode, name: t.itemName }), className: "hidden md:table-cell" },
    { header: "Berat 1", cell: (t) => formatNumber(t.weight1), className: "hidden text-right tabular-nums sm:table-cell" },
    { header: "Berat 2", cell: (t) => formatNumber(t.weight2), className: "hidden text-right tabular-nums sm:table-cell" },
    { header: "Neto (kg)", cell: (t) => <span className="font-semibold">{formatNumber(t.net)}</span>, className: "text-right tabular-nums" },
    {
      header: "Status",
      cell: (t) => (
        <div>
          <Badge variant={STATUS_BADGE[t.status]}>{TRUCK_STATUS[t.status]}</Badge>
          {t.cancelReason && <div className="mt-1 text-xs text-muted-foreground">{t.cancelReason}</div>}
        </div>
      ),
    },
    {
      header: "",
      cell: (t) =>
        t.status === "onsite" && (
          <div className="flex flex-wrap justify-end gap-1">
            <Button size="sm" onClick={() => setWeighing(t)}>
              <ScaleIcon />
              Timbang keluar
            </Button>
            <Button size="sm" variant="outline" onClick={() => setEditing(t)}>
              <PencilIcon />
              Ubah
            </Button>
            <Button size="sm" variant="outline" onClick={() => setCancelling(t)}>
              <CircleXIcon />
              Batalkan
            </Button>
          </div>
        ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <div className="w-full sm:w-44">
          <SimpleSelect
            id="truckStatus"
            value={status}
            onChange={setStatus}
            options={[{ value: "", label: "Semua status" }, ...Object.entries(TRUCK_STATUS).map(([value, label]) => ({ value, label }))]}
            placeholder="Semua status"
          />
        </div>
        <Input className="w-full sm:w-64" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari no., plat, sopir, pemasok…" aria-label="Cari truk" />
        <span className="text-sm text-muted-foreground">
          {shown.length} truk · neto masuk stok <strong>{formatNumber(totalNet)} kg</strong>
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!shown.length}
          onClick={() =>
            exportRows(`Truk_masuk_${month}.xlsx`, "TIMBANGAN", [
              { header: "No.", value: (t: TruckWeighing) => t.number, width: 16 },
              { header: "Tanggal", value: (t) => t.date, width: 12 },
              { header: "Plat", value: (t) => t.plate },
              { header: "Sopir", value: (t) => t.driver },
              { header: "No. kontainer", value: (t) => t.container },
              { header: "Pemasok", value: (t) => t.supplier, width: 24 },
              { header: "Kode", value: (t) => t.itemCode },
              { header: "Bahan baku", value: (t) => t.itemName, width: 28 },
              { header: "Jam masuk", value: (t) => t.timeIn },
              { header: "Jam keluar", value: (t) => t.timeOut },
              { header: "Berat 1 (kg)", value: (t) => t.weight1 },
              { header: "Berat 2 (kg)", value: (t) => t.weight2 },
              { header: "Neto (kg)", value: (t) => t.net },
              { header: "Kadar air %", value: (t) => t.moisture },
              { header: "Status", value: (t) => TRUCK_STATUS[t.status] },
              { header: "Catatan", value: (t) => [t.notes, t.cancelReason].filter(Boolean).join(" · "), width: 30 },
            ], shown).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          Unduh Excel
        </Button>
        <Button onClick={() => setEditing("new")} disabled={!active.length}>
          <PlusIcon />
          Truk datang
        </Button>
      </div>

      <DataTable
        columns={columns}
        loading={inMonth.loading || onsite.loading}
        error={inMonth.error ?? onsite.error}
        data={shown}
        empty="Belum ada truk bulan ini. Klik Truk datang saat truk ditimbang isi."
        rowClassName={(t) => cn(t.status === "onsite" && "bg-warning-soft/40", t.status === "cancelled" && "text-muted-foreground")}
      />

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-2xl">{editing && <ArrivalForm truck={editing === "new" ? null : editing} items={active} suppliers={suppliers} onDone={() => setEditing(null)} />}</DialogContent>
      </Dialog>
      <Dialog open={weighing !== null} onOpenChange={(o) => !o && setWeighing(null)}>
        <DialogContent className="sm:max-w-md">{weighing && <WeighOutForm truck={weighing} onDone={() => setWeighing(null)} />}</DialogContent>
      </Dialog>
      <ReasonDialog
        open={cancelling !== null}
        title={`Batalkan ${cancelling?.number ?? ""}`}
        description="Truk masih di lokasi, jadi stok belum berubah. Data truk tetap tersimpan dengan status Dibatalkan."
        confirmLabel="Batalkan truk"
        onClose={() => setCancelling(null)}
        onConfirm={async (reason) => {
          await cancelTruck(cancelling!.id, reason)
          toast.success(`${cancelling!.number} dibatalkan.`)
        }}
      />
    </div>
  )
}

function Warnings({ weight1, weight2 }: { weight1: number | null; weight2: number | null }) {
  const net = netOf(weight1, weight2)
  const warnings = weightWarnings(weight1, weight2)
  return (
    <div className="sm:col-span-2 flex flex-col gap-1 rounded-lg bg-muted/50 px-3 py-2 text-sm">
      <div>
        Neto: <strong className="text-base tabular-nums">{net == null ? "—" : `${formatNumber(net)} kg`}</strong>
      </div>
      {warnings.map((w) => (
        <div key={w} className="text-warning">
          ⚠ {w}
        </div>
      ))}
    </div>
  )
}

/** Truck arrives (weight 1); weight 2 can be filled at once when both weights are known. */
function ArrivalForm({ truck, items, suppliers, onDone }: { truck: TruckWeighing | null; items: InventoryItem[]; suppliers: string[]; onDone: () => void }) {
  const [date, setDate] = useState(truck?.date ?? today())
  const [plate, setPlate] = useState(truck?.plate ?? "")
  const [driver, setDriver] = useState(truck?.driver ?? "")
  const [container, setContainer] = useState(truck?.container ?? "")
  const [supplier, setSupplier] = useState(truck?.supplier ?? "")
  const [item, setItem] = useState(truck?.item ?? "")
  const [timeIn, setTimeIn] = useState(truck?.timeIn ?? nowTime())
  const [weight1, setWeight1] = useState<number | null>(truck?.weight1 ?? null)
  const [weight2, setWeight2] = useState<number | null>(null)
  const [timeOut, setTimeOut] = useState("")
  const [moisture, setMoisture] = useState<number | null>(truck?.moisture ?? null)
  const [notes, setNotes] = useState(truck?.notes ?? "")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (weight2 != null && weightWarnings(weight1, weight2).length && !confirm(`${weightWarnings(weight1, weight2).join("\n")}\n\nTetap simpan?`)) return
    setError(null)
    setBusy(true)
    try {
      await saveArrival({ date, plate, driver, container, supplier, item, timeIn, timeOut, weight1: weight1 ?? 0, weight2, moisture, notes }, truck?.id)
      toast.success(weight2 != null ? `Truk ${plate.toUpperCase()} ditimbang; neto ${formatNumber(netOf(weight1, weight2))} kg masuk stok.` : `Truk ${plate.toUpperCase()} dicatat, masih di lokasi.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="min-w-0">
      <DialogHeader>
        <DialogTitle>{truck ? `Ubah ${truck.number}` : "Truk datang"}</DialogTitle>
        <DialogDescription>Isi berat 1 saat truk ditimbang isi. Stok baru bertambah setelah ditimbang keluar (berat 2).</DialogDescription>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="tdate">Tanggal</FieldLabel>
          <Input id="tdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={!!truck} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="plate">No. plat</FieldLabel>
          <Input id="plate" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} placeholder="W 9228 RO" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="driver">Sopir</FieldLabel>
          <Input id="driver" value={driver} onChange={(e) => setDriver(e.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="container">No. kontainer</FieldLabel>
          <Input id="container" value={container} onChange={(e) => setContainer(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="supplier">Pemasok</FieldLabel>
          <Input id="supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} list="suppliers" required />
          <datalist id="suppliers">
            {suppliers.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <Field>
          <FieldLabel htmlFor="titem">Bahan baku</FieldLabel>
          <SimpleSelect id="titem" value={item} onChange={setItem} options={items.map((i) => ({ value: i.id, label: itemLabel(i) }))} placeholder="Pilih bahan baku" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="timeIn">Jam masuk</FieldLabel>
          <Input id="timeIn" type="time" value={timeIn} onChange={(e) => setTimeIn(e.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="weight1">Berat 1 – isi (kg)</FieldLabel>
          <NumberInput id="weight1" value={weight1} onChange={setWeight1} placeholder="0" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="moisture">Kadar air (%)</FieldLabel>
          <NumberInput id="moisture" value={moisture} onChange={setMoisture} placeholder="0" />
        </Field>
        <Field>
          <FieldLabel htmlFor="tnotes">Catatan</FieldLabel>
          <Input id="tnotes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="weight2">Berat 2 – kosong (kg)</FieldLabel>
          <NumberInput id="weight2" value={weight2} onChange={setWeight2} placeholder="Isi bila sudah ditimbang kosong" />
          <FieldDescription>Boleh kosong: truk tetap &quot;di lokasi&quot; sampai ditimbang keluar.</FieldDescription>
        </Field>
        {weight2 != null && (
          <Field>
            <FieldLabel htmlFor="timeOut">Jam keluar</FieldLabel>
            <Input id="timeOut" type="time" value={timeOut} onChange={(e) => setTimeOut(e.target.value)} />
          </Field>
        )}
        <Warnings weight1={weight1} weight2={weight2} />
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Batal</DialogClose>
        <Button type="submit" disabled={busy}>
          {busy ? "Menyimpan…" : weight2 != null ? "Simpan & masuk stok" : "Simpan"}
        </Button>
      </DialogFooter>
    </form>
  )
}

function WeighOutForm({ truck, onDone }: { truck: TruckWeighing; onDone: () => void }) {
  const [weight2, setWeight2] = useState<number | null>(null)
  const [timeOut, setTimeOut] = useState(nowTime)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const net = netOf(truck.weight1, weight2)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const warnings = weightWarnings(truck.weight1, weight2)
    if (warnings.length && !confirm(`${warnings.join("\n")}\n\nTetap simpan?`)) return
    setError(null)
    setBusy(true)
    try {
      await weighOut(truck.id, weight2 ?? 0, timeOut)
      toast.success(`${truck.number}: neto ${formatNumber(net)} kg ${truck.itemName} masuk stok.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>Timbang keluar {truck.plate}</DialogTitle>
        <DialogDescription>
          {truck.number} · {truck.itemName} · berat 1 {formatNumber(truck.weight1)} kg
        </DialogDescription>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="w2">Berat 2 – kosong (kg)</FieldLabel>
          <NumberInput id="w2" value={weight2} onChange={setWeight2} placeholder="0" required autoFocus />
        </Field>
        <Field>
          <FieldLabel htmlFor="tout">Jam keluar</FieldLabel>
          <Input id="tout" type="time" value={timeOut} onChange={(e) => setTimeOut(e.target.value)} required />
        </Field>
        <Warnings weight1={truck.weight1} weight2={weight2} />
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Batal</DialogClose>
        <Button type="submit" disabled={busy || weight2 == null}>
          {busy ? "Menyimpan…" : "Simpan & masuk stok"}
        </Button>
      </DialogFooter>
    </form>
  )
}
