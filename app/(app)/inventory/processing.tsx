"use client"

import { useState } from "react"
import { DownloadIcon, PlusIcon, TrashIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { MonthPicker } from "@/components/month-picker"
import { NumberInput } from "@/components/number-input"
import { SimpleSelect } from "@/components/simple-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCollection } from "@/hooks/use-collection"
import { CONDITIONS, itemLabel, round3, type InventoryItem } from "@/lib/inventory"
import { PROCESS_RUNS, PROCESS_TYPES, saveProcessing, shrinkageOf, type ProcessRun, type ProcessType } from "@/lib/processing"
import { exportRows, mergeLines, monthRange } from "@/lib/production"
import { formatDay, formatNumber, today } from "@/lib/utils"

export function Processing({ items, initialSearch }: { items: InventoryItem[]; initialSearch: string }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [from, to] = monthRange(month)
  const runs = useCollection<ProcessRun>(PROCESS_RUNS, { where: [["date", ">=", from], ["date", "<", to]] })
  const [search, setSearch] = useState(initialSearch)
  const [adding, setAdding] = useState(false)

  const q = search.trim().toLowerCase()
  const shown = runs.data
    .filter((r) => !q || [r.number, r.outputName, r.outputCode, ...r.inputs.flatMap((i) => [i.code, i.name])].some((v) => v?.toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  const inputTotal = round3(shown.reduce((s, r) => s + r.inputTotal, 0))
  const cleanTotal = round3(shown.reduce((s, r) => s + r.cleanWeight, 0))

  const columns: Column<ProcessRun>[] = [
    {
      header: "No. / tanggal",
      cell: (r) => (
        <div>
          <div className="font-medium whitespace-nowrap">{r.number}</div>
          <div className="text-xs text-muted-foreground">{formatDay(r.date)}</div>
        </div>
      ),
    },
    { header: "Jenis", cell: (r) => <Badge variant={r.type === "wash" ? "brand" : "outline"}>{PROCESS_TYPES[r.type]}</Badge> },
    {
      header: "Input (kotor)",
      cell: (r) => (
        <div className="text-sm">
          {r.inputs.map((i) => (
            <div key={i.item}>
              {itemLabel(i)}: <span className="tabular-nums">{formatNumber(i.qty)} kg</span>
            </div>
          ))}
        </div>
      ),
    },
    { header: "Hasil (bersih)", cell: (r) => <span>{itemLabel({ code: r.outputCode, name: r.outputName })}: <strong className="tabular-nums">{formatNumber(r.cleanWeight)} kg</strong></span> },
    { header: "Susut", cell: (r) => `${formatNumber(r.shrinkage)} kg (${formatNumber(r.shrinkagePct)}%)`, className: "text-right tabular-nums whitespace-nowrap" },
    { header: "Alasan susut", cell: (r) => r.reason, className: "hidden md:table-cell" },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <Input className="w-full sm:w-64" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari no. atau bahan…" aria-label="Cari cuci / recycle" />
        <span className="text-sm text-muted-foreground">
          {shown.length} proses · input {formatNumber(inputTotal)} kg → bersih <strong>{formatNumber(cleanTotal)} kg</strong>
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
              { header: "Input", value: (r) => r.inputs.map((i) => `${itemLabel(i)} ${i.qty} kg`).join("; "), width: 40 },
              { header: "Total input (kg)", value: (r) => r.inputTotal },
              { header: "Hasil", value: (r) => itemLabel({ code: r.outputCode, name: r.outputName }), width: 28 },
              { header: "Berat basah (kg)", value: (r) => r.wetWeight },
              { header: "Berat bersih (kg)", value: (r) => r.cleanWeight },
              { header: "Susut (kg)", value: (r) => r.shrinkage },
              { header: "Susut %", value: (r) => r.shrinkagePct },
              { header: "Alasan susut", value: (r) => r.reason, width: 30 },
            ], shown).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          Unduh Excel
        </Button>
        <Button onClick={() => setAdding(true)} disabled={!items.some((i) => i.active)}>
          <PlusIcon />
          Catat cuci / recycle
        </Button>
      </div>
      <DataTable columns={columns} {...runs} data={shown} empty="Belum ada cuci / recycle bulan ini." />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-2xl">{adding && <ProcessForm items={items.filter((i) => i.active)} onDone={() => setAdding(false)} />}</DialogContent>
      </Dialog>
    </div>
  )
}

type Line = { item: string; qty: number | null }

function ProcessForm({ items, onDone }: { items: InventoryItem[]; onDone: () => void }) {
  const [type, setType] = useState<ProcessType | "">("")
  const [date, setDate] = useState(today)
  const [lines, setLines] = useState<Line[]>([{ item: "", qty: null }])
  const [output, setOutput] = useState("")
  const [outputTouched, setOutputTouched] = useState(false)
  const [wetWeight, setWetWeight] = useState<number | null>(null)
  const [cleanWeight, setCleanWeight] = useState<number | null>(null)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const byId = new Map(items.map((i) => [i.id, i]))
  const merged = mergeLines(lines)
  const total = round3(merged.reduce((s, l) => s + l.qty, 0))
  const shrink = shrinkageOf(total, cleanWeight)
  const short = merged.filter((l) => (byId.get(l.item)?.stock ?? 0) < l.qty)
  // Dirty items first in the input list.
  const inputOptions = [...items].sort((a, b) => Number(b.condition === "dirty") - Number(a.condition === "dirty") || itemLabel(a).localeCompare(itemLabel(b)))

  const setLine = (i: number, patch: Partial<Line>) => {
    const next = lines.map((l, j) => (j === i ? { ...l, ...patch } : l))
    setLines(next)
    // Suggest the output from the first input's "after washing becomes" pair, until the user picks one.
    if (!outputTouched) setOutput(next.map((l) => byId.get(l.item)?.cleanTo).find(Boolean) ?? "")
  }

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!type) return setError("Pilih jenis: Cuci atau Recycle.")
    setError(null)
    setBusy(true)
    try {
      const number = await saveProcessing({ type, date, inputs: lines, output, wetWeight, cleanWeight, reason })
      toast.success(`${number} disimpan: ${formatNumber(cleanWeight)} kg bersih masuk stok.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="min-w-0">
      <DialogHeader>
        <DialogTitle>Catat cuci / recycle</DialogTitle>
        <DialogDescription>Bahan kotor keluar dari stok, bahan bersih masuk stok. Susut = input − bersih.</DialogDescription>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="ptype">Jenis</FieldLabel>
          <SimpleSelect id="ptype" value={type} onChange={(v) => setType(v as ProcessType)} options={Object.entries(PROCESS_TYPES).map(([value, label]) => ({ value, label }))} placeholder="Pilih Cuci atau Recycle" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="pdate">Tanggal</FieldLabel>
          <Input id="pdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>

        <div className="sm:col-span-2 flex flex-col gap-2">
          <span className="text-sm font-medium">Bahan input (kotor)</span>
          {lines.map((l, i) => {
            const item = byId.get(l.item)
            return (
              <div key={i} className="grid grid-cols-[1fr_8rem_auto] items-start gap-2">
                <div>
                  <SimpleSelect
                    id={`pin-${i}`}
                    value={l.item}
                    onChange={(v) => setLine(i, { item: v })}
                    options={inputOptions.map((o) => ({ value: o.id, label: `${itemLabel(o)} (${formatNumber(o.stock)} ${o.unit}${o.condition ? ` · ${CONDITIONS[o.condition]}` : ""})` }))}
                    placeholder="Pilih bahan kotor"
                  />
                  {item && <div className="mt-1 text-xs text-muted-foreground">Stok {formatNumber(item.stock)} {item.unit}</div>}
                </div>
                <NumberInput value={l.qty} onChange={(v) => setLine(i, { qty: v })} placeholder="kg" aria-label={`Kg input ${i + 1}`} />
                <Button type="button" variant="outline" size="icon" onClick={() => setLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : [{ item: "", qty: null }])} aria-label="Hapus baris" title="Hapus baris">
                  <TrashIcon />
                </Button>
              </div>
            )
          })}
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setLines([...lines, { item: "", qty: null }])}>
            <PlusIcon />
            Tambah bahan input
          </Button>
          <div className="text-sm">
            Total input: <strong className="tabular-nums">{formatNumber(total)} kg</strong>
          </div>
        </div>

        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="poutput">Bahan hasil (bersih)</FieldLabel>
          <SimpleSelect
            id="poutput"
            value={output}
            onChange={(v) => {
              setOutput(v)
              setOutputTouched(true)
            }}
            options={items.filter((o) => !merged.some((m) => m.item === o.id)).map((o) => ({ value: o.id, label: `${itemLabel(o)}${o.condition ? ` · ${CONDITIONS[o.condition]}` : ""}` }))}
            placeholder="Pilih bahan bersih"
            required
          />
          <FieldDescription>Terisi otomatis dari &quot;Setelah dicuci menjadi&quot; bahan kotornya, boleh diganti.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="clean">Berat bersih (kg)</FieldLabel>
          <NumberInput id="clean" value={cleanWeight} onChange={setCleanWeight} placeholder="0" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="wet">Berat basah (kg)</FieldLabel>
          <NumberInput id="wet" value={wetWeight} onChange={setWetWeight} placeholder="0" />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="preason">Alasan susut</FieldLabel>
          <Input id="preason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Mis. kotoran, air, plastik campuran" />
        </Field>
        <div className="sm:col-span-2 rounded-lg bg-muted/50 px-3 py-2 text-sm">
          Susut: <strong className="tabular-nums">{shrink ? `${formatNumber(shrink.kg)} kg (${formatNumber(shrink.pct)}%)` : "—"}</strong>
        </div>
        {cleanWeight != null && cleanWeight > total && <FieldError className="sm:col-span-2">Berat bersih tidak boleh melebihi total input.</FieldError>}
        {short.length > 0 && <FieldError className="sm:col-span-2">Stok tidak cukup: {short.map((l) => itemLabel(byId.get(l.item)!)).join(", ")}.</FieldError>}
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Batal</DialogClose>
        <Button type="submit" disabled={busy || short.length > 0 || !merged.length}>
          {busy ? "Menyimpan…" : "Simpan"}
        </Button>
      </DialogFooter>
    </form>
  )
}
