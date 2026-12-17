"use client"

import { useState } from "react"
import { DownloadIcon, PlusIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { MonthPicker } from "@/components/month-picker"
import { NumberInput } from "@/components/number-input"
import { SimpleSelect } from "@/components/simple-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCollection } from "@/hooks/use-collection"
import { itemLabel, round3, type InventoryItem } from "@/lib/inventory"
import { PROCESS_RUNS, PROCESS_TYPES, cleanItemFor, saveProcessing, shrinkageOf, type ProcessRun, type ProcessType } from "@/lib/processing"
import { exportRows, monthRange } from "@/lib/production"
import { formatDay, formatNumber, today } from "@/lib/utils"
import { t } from "@/lib/i18n"

/** Cuci / recycle: dirty item − kg, clean item + kg, shrinkage = the difference. */
export function Processing({ items, initialSearch }: { items: InventoryItem[]; initialSearch: string }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [from, to] = monthRange(month)
  const runs = useCollection<ProcessRun>(PROCESS_RUNS, { where: [["date", ">=", from], ["date", "<", to]] })
  const [search, setSearch] = useState(initialSearch)
  const [adding, setAdding] = useState(false)

  const q = search.trim().toLowerCase()
  const shown = runs.data
    .filter((r) => !q || [r.number, r.dirtyCode, r.dirtyName, r.cleanCode, r.cleanName, r.reason].some((v) => v?.toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  const dirtyItems = items.filter((i) => i.active && i.condition === "dirty")
  const sum = (pick: (r: ProcessRun) => number) => round3(shown.reduce((s, r) => s + pick(r), 0))

  const columns: Column<ProcessRun>[] = [
    {
      header: t("No. / tanggal"),
      cell: (r) => (
        <div>
          <div className="font-medium whitespace-nowrap">{r.number}</div>
          <div className="text-xs text-muted-foreground">{formatDay(r.date)}</div>
        </div>
      ),
    },
    { header: t("Jenis"), cell: (r) => <Badge variant="brand">{PROCESS_TYPES[r.type] ? t(PROCESS_TYPES[r.type]) : r.type}</Badge> },
    {
      header: t("Kotor → bersih"),
      cell: (r) => (
        <div className="text-sm">
          <div>
            {itemLabel({ code: r.dirtyCode, name: r.dirtyName })}: <span className="tabular-nums">−{formatNumber(r.dirtyKg)} kg</span>
          </div>
          <div className="text-success">
            {itemLabel({ code: r.cleanCode, name: r.cleanName })}: <span className="tabular-nums">+{formatNumber(r.cleanKg)} kg</span>
          </div>
        </div>
      ),
    },
    {
      header: t("Susut"),
      cell: (r) => (
        <div>
          <div className="font-semibold">{formatNumber(r.shrinkage)} kg</div>
          <div className="text-xs text-muted-foreground">{formatNumber(r.shrinkagePct)}%</div>
        </div>
      ),
      className: "text-right tabular-nums",
    },
    { header: t("Alasan"), cell: (r) => <span className="text-xs whitespace-normal">{r.reason}</span>, className: "hidden md:table-cell" },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <Input className="w-full sm:w-56" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Cari no. atau bahan…")} aria-label={t("Cari cuci / recycle")} />
        <span className="text-sm text-muted-foreground">
          {t("kotor")} <strong>{formatNumber(sum((r) => r.dirtyKg))} kg</strong> → {t("bersih")} <strong className="text-success">{formatNumber(sum((r) => r.cleanKg))} kg</strong> · {t("susut")}{" "}
          {formatNumber(sum((r) => r.shrinkage))} kg
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!shown.length}
          onClick={() =>
            exportRows(`Cuci_recycle_${month}.xlsx`, "HASIL CUCI", [
              { header: "No.", value: (r: ProcessRun) => r.number, width: 16 },
              { header: "Tanggal", value: (r) => r.date, width: 12 },
              { header: "Jenis", value: (r) => PROCESS_TYPES[r.type] },
              { header: "Kode kotor", value: (r) => r.dirtyCode },
              { header: "Bahan kotor", value: (r) => r.dirtyName, width: 26 },
              { header: "Kg kotor", value: (r) => r.dirtyKg },
              { header: "Kode bersih", value: (r) => r.cleanCode },
              { header: "Bahan bersih", value: (r) => r.cleanName, width: 26 },
              { header: "Kg bersih", value: (r) => r.cleanKg },
              { header: "Susut kg", value: (r) => r.shrinkage },
              { header: "Susut %", value: (r) => r.shrinkagePct },
              { header: "Alasan", value: (r) => r.reason, width: 30 },
            ], shown).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          {t("Unduh Excel")}
        </Button>
        <Button onClick={() => setAdding(true)} disabled={!dirtyItems.length}>
          <PlusIcon />
          {t("Catat cuci / recycle")}
        </Button>
      </div>
      {!dirtyItems.length && <p className="text-sm text-warning">{t("Belum ada bahan baku dengan kondisi Kotor. Atur di tab Stok → Ubah bahan baku → Kondisi.")}</p>}

      <DataTable columns={columns} {...runs} data={shown} empty={t("Belum ada cuci / recycle bulan ini.")} />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-2xl">{adding && <ProcessForm items={items.filter((i) => i.active)} dirtyItems={dirtyItems} onDone={() => setAdding(false)} />}</DialogContent>
      </Dialog>
    </div>
  )
}

function ProcessForm({ items, dirtyItems, onDone }: { items: InventoryItem[]; dirtyItems: InventoryItem[]; onDone: () => void }) {
  const [type, setType] = useState<ProcessType | "">("")
  const [date, setDate] = useState(today)
  const [dirty, setDirty] = useState("")
  const [dirtyKg, setDirtyKg] = useState<number | null>(null)
  const [clean, setClean] = useState("")
  const [cleanKg, setCleanKg] = useState<number | null>(null)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const dirtyItem = items.find((i) => i.id === dirty)
  const over = dirtyItem && dirtyKg != null && dirtyKg > dirtyItem.stock
  const shrink = shrinkageOf(dirtyKg, cleanKg)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const number = await saveProcessing({ type, date, dirty, dirtyKg, clean, cleanKg, reason })
      toast.success(t("{number} disimpan.", { number }))
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="min-w-0">
      <DialogHeader>
        <DialogTitle>{t("Catat cuci / recycle")}</DialogTitle>
        <DialogDescription>{t("Bahan kotor berkurang, bahan bersih bertambah.")}</DialogDescription>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="pdate">{t("Tanggal")}</FieldLabel>
          <Input id="pdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="ptype">{t("Jenis")}</FieldLabel>
          <SimpleSelect id="ptype" value={type} onChange={(v) => setType(v as ProcessType)} options={Object.entries(PROCESS_TYPES).map(([value, label]) => ({ value, label: t(label) }))} placeholder={t("Pilih jenis")} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="pdirty">{t("Bahan kotor")}</FieldLabel>
          <SimpleSelect
            id="pdirty"
            value={dirty}
            onChange={(v) => {
              setDirty(v)
              setClean(cleanItemFor(items.find((i) => i.id === v), items))
            }}
            options={dirtyItems.map((i) => ({ value: i.id, label: t("{item} (stok {stock} {unit})", { item: itemLabel(i), stock: formatNumber(i.stock), unit: i.unit }) }))}
            placeholder={t("Pilih bahan kotor")}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="pdirtykg">{t("Kg kotor")}</FieldLabel>
          <NumberInput id="pdirtykg" value={dirtyKg} onChange={setDirtyKg} placeholder="0" required />
          {over && (
            <p className="text-xs text-destructive">
              {t("Stok tidak cukup. Tersedia {stock} {unit}.", { stock: formatNumber(dirtyItem.stock), unit: dirtyItem.unit })}
            </p>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor="pclean">{t("Bahan bersih")}</FieldLabel>
          <SimpleSelect id="pclean" value={clean} onChange={setClean} options={items.filter((i) => i.id !== dirty && i.condition !== "dirty").map((i) => ({ value: i.id, label: itemLabel(i) }))} placeholder={t("Pilih bahan bersih")} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="pcleankg">{t("Kg bersih")}</FieldLabel>
          <NumberInput id="pcleankg" value={cleanKg} onChange={setCleanKg} placeholder="0" required />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="preason">{t("Alasan susut")}</FieldLabel>
          <Input id="preason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("Air, kotoran, plastik rusak…")} />
        </Field>
        <div className="sm:col-span-2 rounded-lg bg-muted/50 px-3 py-2 text-sm">
          {t("Susut:")} <strong className="text-base tabular-nums">{shrink ? `${formatNumber(shrink.kg)} kg (${formatNumber(shrink.pct)}%)` : "—"}</strong>
        </div>
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>{t("Batal")}</DialogClose>
        <Button type="submit" disabled={busy || !!over}>
          {busy ? t("Menyimpan…") : t("Simpan")}
        </Button>
      </DialogFooter>
    </form>
  )
}
