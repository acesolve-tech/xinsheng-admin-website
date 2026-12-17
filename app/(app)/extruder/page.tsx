"use client"

import { Suspense, useState } from "react"
import { useSearchParams } from "next/navigation"
import { DownloadIcon, PlusIcon, TargetIcon, TrashIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { MonthPicker } from "@/components/month-picker"
import { NumberInput } from "@/components/number-input"
import { SimpleSelect } from "@/components/simple-select"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCollection, useDocument } from "@/hooks/use-collection"
import { EXTRUDER_ISSUES, isExtruderItem, saveExtruderIssue, type ExtruderIssue } from "@/lib/extruder"
import { INVENTORY_ITEMS, itemLabel, round3, type InventoryItem } from "@/lib/inventory"
import {
  PRODUCTION_SETTINGS,
  SETTINGS,
  SHIFT_OPTIONS,
  exportRows,
  mergeLines,
  monthRange,
  productionSettings,
  saveProductionSettings,
  type ProductionSettings,
  type Shift,
} from "@/lib/production"
import { cn, formatDay, formatNumber, today } from "@/lib/utils"
import { t } from "@/lib/i18n"

export default function ExtruderPage() {
  return (
    <Suspense>
      <Extruder />
    </Suspense>
  )
}

function Extruder() {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [from, to] = monthRange(month)
  const issues = useCollection<ExtruderIssue>(EXTRUDER_ISSUES, { where: [["date", ">=", from], ["date", "<", to]] })
  const todays = useCollection<ExtruderIssue>(EXTRUDER_ISSUES, { where: [["date", "==", today()]] })
  const items = useCollection<InventoryItem>(INVENTORY_ITEMS, { orderBy: "name" })
  const settings = productionSettings(useDocument<ProductionSettings>(SETTINGS, PRODUCTION_SETTINGS).data)
  const choosable = items.data.filter(isExtruderItem)
  const [item, setItem] = useState("")
  const [search, setSearch] = useState(useSearchParams().get("q") ?? "")
  const [adding, setAdding] = useState(false)
  const [editingTarget, setEditingTarget] = useState(false)

  const q = search.trim().toLowerCase()
  const shown = issues.data
    .filter((i) => (!item || i.lines.some((l) => l.item === item)) && (!q || [i.number, i.note, ...i.lines.flatMap((l) => [l.code, l.name])].some((v) => v?.toLowerCase().includes(q))))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  // With an item filter, totals count only that item's kg.
  const kgOf = (i: ExtruderIssue) => (item ? round3(i.lines.filter((l) => l.item === item).reduce((s, l) => s + l.qty, 0)) : i.total)
  const todayTotal = round3(todays.data.reduce((s, i) => s + i.total, 0))
  const byDay = new Map<string, number>()
  for (const i of issues.data) byDay.set(i.date, round3((byDay.get(i.date) ?? 0) + i.total))
  const monthTotal = round3([...byDay.values()].reduce((s, v) => s + v, 0))
  const average = byDay.size ? monthTotal / byDay.size : 0
  const pct = settings.extruderTarget ? Math.min(100, (todayTotal / settings.extruderTarget) * 100) : 0

  const columns: Column<ExtruderIssue>[] = [
    { header: t("No."), cell: (i) => <span className="font-medium whitespace-nowrap">{i.number}</span> },
    { header: t("Shift"), cell: (i) => i.shift },
    {
      header: t("Bahan baku"),
      cell: (i) => (
        <div className="text-sm">
          {i.lines.map((l) => (
            <div key={l.item} className={cn(item && l.item !== item && "text-muted-foreground")}>
              {itemLabel(l)}: <span className="tabular-nums">{formatNumber(l.qty)} kg</span>
            </div>
          ))}
          {i.note && <div className="text-xs text-muted-foreground">{i.note}</div>}
        </div>
      ),
    },
    { header: t("Total (kg)"), cell: (i) => <span className="font-semibold">{formatNumber(kgOf(i))}</span>, className: "text-right tabular-nums" },
    { header: t("Dicatat oleh"), cell: (i) => <span className="text-xs">{i.by?.email}</span>, className: "hidden md:table-cell" },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded-xl border px-4 py-3">
          <div className="text-sm text-muted-foreground">{t("Hari ini ({date})", { date: formatDay(today()) })}</div>
          <div className="text-lg font-semibold tabular-nums">
            {formatNumber(todayTotal)} / {formatNumber(settings.extruderTarget)} kg
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", todayTotal >= settings.extruderTarget ? "bg-success" : "bg-brand")} style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="rounded-xl border px-4 py-3">
          <div className="text-sm text-muted-foreground">{t("Bulan ini")}</div>
          <div className="text-lg font-semibold tabular-nums">{formatNumber(monthTotal)} kg</div>
          <div className="text-xs text-muted-foreground">
            {t("rata-rata {kg} kg/hari ({days} hari)", { kg: formatNumber(Math.round(average)), days: byDay.size })}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-xl border px-4 py-3">
          <div>
            <div className="text-sm text-muted-foreground">{t("Target harian")}</div>
            <div className="text-lg font-semibold tabular-nums">± {formatNumber(settings.extruderTarget)} kg</div>
          </div>
          <Button variant="outline" size="sm" onClick={() => setEditingTarget(true)}>
            <TargetIcon />
            {t("Ubah target")}
          </Button>
        </div>
      </div>

      <DailyChart month={month} byDay={byDay} target={settings.extruderTarget} />

      {!items.loading && !choosable.length && (
        <p className="text-sm text-warning">
          {t("Belum ada bahan baku untuk Extruder. Di Stok bahan baku, pilih departemen Extruder pada bahan bakunya (bahan dengan kondisi Kotor tidak bisa dipilih).")}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <div className="w-full sm:w-64">
          <SimpleSelect id="eitem" value={item} onChange={setItem} options={[{ value: "", label: t("Semua bahan baku") }, ...items.data.map((i) => ({ value: i.id, label: itemLabel(i) }))]} placeholder={t("Semua bahan baku")} />
        </div>
        <Input className="w-full sm:w-56" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Cari no. atau bahan…")} aria-label={t("Cari pemakaian")} />
        <span className="text-sm text-muted-foreground">
          {t("{n} catatan", { n: shown.length })} · <strong>{formatNumber(round3(shown.reduce((s, i) => s + kgOf(i), 0)))} kg</strong>
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!shown.length}
          onClick={() =>
            exportRows(
              `Extruder_${month}.xlsx`,
              "OUT",
              [
                { header: "No.", value: (r: { i: ExtruderIssue; l: ExtruderIssue["lines"][number] }) => r.i.number, width: 16 },
                { header: "Tanggal", value: (r) => r.i.date, width: 12 },
                { header: "Shift", value: (r) => r.i.shift, width: 8 },
                { header: "Departemen", value: () => "EXTRUDER" },
                { header: "Kode", value: (r) => r.l.code },
                { header: "Bahan baku", value: (r) => r.l.name, width: 30 },
                { header: "Kg", value: (r) => r.l.qty },
                { header: "Catatan", value: (r) => r.i.note, width: 24 },
              ],
              shown.flatMap((i) => i.lines.filter((l) => !item || l.item === item).map((l) => ({ i, l })))
            ).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          {t("Unduh Excel")}
        </Button>
        <Button onClick={() => setAdding(true)} disabled={!choosable.length}>
          <PlusIcon />
          {t("Catat pemakaian")}
        </Button>
      </div>

      <DataTable
        columns={columns}
        {...issues}
        data={shown}
        groupBy={(i) => `${formatDay(i.date)} · ${formatNumber(byDay.get(i.date) ?? 0)} kg`}
        empty={t("Belum ada bahan baku keluar ke Extruder bulan ini.")}
      />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-2xl">{adding && <IssueForm items={choosable} onDone={() => setAdding(false)} />}</DialogContent>
      </Dialog>
      <Dialog open={editingTarget} onOpenChange={setEditingTarget}>
        <DialogContent className="sm:max-w-md">{editingTarget && <TargetForm settings={settings} onDone={() => setEditingTarget(false)} />}</DialogContent>
      </Dialog>
    </div>
  )
}

/** One bar per day of the month, with the target as a line. */
function DailyChart({ month, byDay, target }: { month: string; byDay: Map<string, number>; target: number }) {
  const [y, m] = month.split("-").map(Number)
  const days = new Date(y, m, 0).getDate()
  const max = Math.max(target * 1.25, ...byDay.values(), 1)
  return (
    <div className="rounded-xl border px-3 pt-3 pb-2">
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="font-medium">{t("Pemakaian per hari")}</span>
        <span className="text-xs text-muted-foreground">{t("garis = target {kg} kg", { kg: formatNumber(target) })}</span>
      </div>
      <div className="relative flex h-32 items-end gap-px">
        <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-brand" style={{ bottom: `${(target / max) * 100}%` }} />
        {Array.from({ length: days }, (_, i) => {
          const date = `${month}-${String(i + 1).padStart(2, "0")}`
          const kg = byDay.get(date) ?? 0
          return (
            <div key={date} className="flex h-full flex-1 items-end" title={`${formatDay(date)}: ${formatNumber(kg)} kg`}>
              <div className={cn("w-full rounded-t-sm", kg >= target ? "bg-success" : "bg-brand/70")} style={{ height: `${(kg / max) * 100}%` }} />
            </div>
          )
        })}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted-foreground tabular-nums">
        <span>1</span>
        <span>{Math.ceil(days / 2)}</span>
        <span>{days}</span>
      </div>
    </div>
  )
}

type Line = { item: string; qty: number | null }

function IssueForm({ items, onDone }: { items: InventoryItem[]; onDone: () => void }) {
  const [date, setDate] = useState(today)
  // The Excel records one entry per day (shift A&B).
  const [shift, setShift] = useState<Shift | "">("A&B")
  const [lines, setLines] = useState<Line[]>([{ item: "", qty: null }])
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const byId = new Map(items.map((i) => [i.id, i]))
  const merged = mergeLines(lines)
  const total = round3(merged.reduce((s, l) => s + l.qty, 0))
  const short = merged.filter((l) => (byId.get(l.item)?.stock ?? 0) < l.qty)
  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const number = await saveExtruderIssue({ date, shift, lines, note })
      toast.success(t("{number} disimpan: {kg} kg keluar ke Extruder.", { number, kg: formatNumber(total) }))
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="min-w-0">
      <DialogHeader>
        <DialogTitle>{t("Catat pemakaian Extruder")}</DialogTitle>
        <DialogDescription>{t("Bahan baku yang diambil Extruder; stoknya langsung berkurang. Bahan kotor tidak muncul (harus dicuci dulu).")}</DialogDescription>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="edate">{t("Tanggal")}</FieldLabel>
          <Input id="edate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="eshift">{t("Shift")}</FieldLabel>
          <SimpleSelect id="eshift" value={shift} onChange={(v) => setShift(v as Shift)} options={SHIFT_OPTIONS} placeholder={t("Pilih shift")} required />
        </Field>
        <div className="sm:col-span-2 flex flex-col gap-2">
          <span className="text-sm font-medium">{t("Bahan baku")}</span>
          {lines.map((l, i) => {
            const item = byId.get(l.item)
            const over = item && l.qty != null && l.qty > item.stock
            return (
              <div key={i} className="grid grid-cols-[1fr_8rem_auto] items-start gap-2">
                <div>
                  <SimpleSelect
                    id={`eline-${i}`}
                    value={l.item}
                    onChange={(v) => setLine(i, { item: v })}
                    options={items.map((o) => ({ value: o.id, label: t("{item} (stok {stock} {unit})", { item: itemLabel(o), stock: formatNumber(o.stock), unit: o.unit }) }))}
                    placeholder={t("Pilih bahan baku")}
                  />
                  {over && (
                    <div className="mt-1 text-xs text-destructive">
                      {t("Stok {label} tidak cukup. Tersedia {stock} {unit}, diminta {qty} {unit}.", { label: item.code || item.name, stock: formatNumber(item.stock), qty: formatNumber(l.qty), unit: item.unit })}
                    </div>
                  )}
                </div>
                <NumberInput value={l.qty} onChange={(v) => setLine(i, { qty: v })} placeholder="kg" aria-label={t("Kg baris {n}", { n: i + 1 })} />
                <Button type="button" variant="outline" size="icon" onClick={() => setLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : [{ item: "", qty: null }])} aria-label={t("Hapus baris")} title={t("Hapus baris")}>
                  <TrashIcon />
                </Button>
              </div>
            )
          })}
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setLines([...lines, { item: "", qty: null }])}>
            <PlusIcon />
            {t("Tambah bahan baku")}
          </Button>
        </div>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="enote">{t("Catatan")}</FieldLabel>
          <Input id="enote" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="sm:col-span-2 rounded-lg bg-muted/50 px-3 py-2 text-sm">
          {t("Total:")} <strong className="text-base tabular-nums">{formatNumber(total)} kg</strong>
        </div>
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>{t("Batal")}</DialogClose>
        <Button type="submit" disabled={busy || !merged.length || short.length > 0}>
          {busy ? t("Menyimpan…") : t("Simpan")}
        </Button>
      </DialogFooter>
    </form>
  )
}

function TargetForm({ settings, onDone }: { settings: ProductionSettings; onDone: () => void }) {
  const [target, setTarget] = useState<number | null>(settings.extruderTarget)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await saveProductionSettings({ extruderTarget: target ?? 0 })
      toast.success(t("Target Extruder disimpan."))
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{t("Target Extruder")}</DialogTitle>
      </DialogHeader>
      <div className="my-6 flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="target">{t("Kebutuhan bahan baku per hari (kg)")}</FieldLabel>
          <NumberInput id="target" value={target} onChange={setTarget} required />
          <FieldDescription>{t("Dari catatan klien: ± 15.000 kg bahan baku per hari.")}</FieldDescription>
        </Field>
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
