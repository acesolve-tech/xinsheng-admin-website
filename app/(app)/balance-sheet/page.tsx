"use client"

import { useState } from "react"
import Link from "next/link"
import { DownloadIcon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { MonthPicker } from "@/components/month-picker"
import { MultiSelect } from "@/components/multi-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldLabel } from "@/components/ui/field"
import { useCollection } from "@/hooks/use-collection"
import { useLedger } from "@/hooks/use-ledger"
import { BANKS, bankLabel, type Bank } from "@/lib/bank-book"
import { SOURCE_LABELS, type Journal } from "@/lib/journal"
import { lastDay, nextMonth } from "@/lib/ledger"
import { REPORT_LINES, type ReportLine } from "@/lib/report-lines"
import { neraca, type NeracaItem } from "@/lib/statements"
import { cn, downloadCsv, formatDay, formatNumber, today } from "@/lib/utils"

/** Filter key of a journal: `bank:{bank id}` for Jurnal buku bank, else its source kind (manual, opening, cogs). */
const keyOf = (j: Journal) => (j.source.kind === "bank" ? `bank:${j.source.bank}` : j.source.kind)

/** Whole rupiah like the client's sheet: "-" for zero, negatives in brackets. */
const money = (n: number) => {
  const r = Math.round(n)
  return !r ? "-" : r < 0 ? `(${formatNumber(-r)})` : formatNumber(r)
}

/** "PER 31 DES 2025" */
const perLabel = (month: string) => `PER ${formatDay(lastDay(month)).toUpperCase()}`

/**
 * Neraca at the end of a month in the client's NERACA format (Aktiva left, Passiva right, every NR line),
 * with earnings worked out from the ledger. It can be built from the journals of chosen bank accounts
 * (e.g. only NR, or both REK PT) and/or the other sources; every journal balances, so the filtered Neraca
 * balances too. The shown statement exports to CSV in the same two-column layout.
 */
export default function BalanceSheetPage() {
  const ledger = useLedger()
  const lines = useCollection<ReportLine>(REPORT_LINES)
  const banks = useCollection<Bank>(BANKS)
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [picked, setPicked] = useState<string[]>([])
  const [details, setDetails] = useState(false)
  const filtered = picked.length > 0
  const journals = filtered ? ledger.journals.filter((j) => picked.includes(keyOf(j))) : ledger.journals
  const nr = neraca(journals, ledger.accounts, lines.data, `${nextMonth(month)}-01`)

  const options: { value: string; label: string; chip?: string }[] = [
    ...banks.data
      .filter((b) => b.active || picked.includes(`bank:${b.id}`))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((b) => ({ value: `bank:${b.id}`, label: `Bank ${bankLabel(b)}`, chip: b.name })),
    ...(["manual", "opening", "cogs"] as const).map((k) => ({ value: k, label: SOURCE_LABELS[k] })),
  ]
  const option = (v: string) => options.find((o) => o.value === v)
  const pickedLabels = picked.map((v) => option(v)?.label ?? v)

  const exportCsv = () => {
    const cells = (i?: NeracaItem) =>
      !i ? ["", ""] : [(i.kind === "item" ? "    " : "") + i.label.toUpperCase() + (i.kind === "heading" ? " :" : ""), i.kind === "heading" ? "" : Math.round(i.value)]
    const n = Math.max(nr.left.length, nr.right.length)
    const rows: (string | number)[][] = [["NERACA"], [perLabel(month)]]
    if (filtered) rows.push([`DARI: ${pickedLabels.join(" + ")}`])
    rows.push([])
    for (let i = 0; i < n; i++) rows.push([...cells(nr.left[i]), "", ...cells(nr.right[i])])
    rows.push([], ["TOTAL AKTIVA", Math.round(nr.assets), "", "TOTAL PASSIVA", Math.round(nr.passiva)])
    const suffix = filtered ? `-${picked.map((v) => option(v)?.chip ?? option(v)?.label ?? v).join("-")}` : ""
    downloadCsv(`neraca-${month}${suffix.replace(/[^\w-]+/g, "_")}.csv`, rows)
    toast.success(`Neraca ${formatDay(lastDay(month))} diekspor ke CSV`)
  }

  const column = (title: string, items: NeracaItem[], totalLabel: string, total: number) => (
    <div className="flex flex-col overflow-hidden rounded-xl border">
      <div className="flex items-center justify-between border-b px-4 py-2.5 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{title}</span>
        <span>{formatDay(lastDay(month))}</span>
      </div>
      <div className="flex flex-col text-sm">
        {items.map((i) =>
          i.kind === "heading" ? (
            <div key={i.key} className="border-b px-4 pt-4 pb-1 text-xs font-semibold tracking-wide text-brand uppercase">
              {i.label}
            </div>
          ) : i.kind === "subtotal" ? (
            <div key={i.key} className="flex justify-between gap-3 border-b bg-muted/40 px-4 py-2 font-medium">
              <span>{i.label}</span>
              <span className="tabular-nums">{money(i.value)}</span>
            </div>
          ) : (
            <div key={i.key} className={cn("border-b px-4 py-1.5 pl-6", !Math.round(i.value) && "text-muted-foreground")}>
              <div className="flex justify-between gap-3">
                <span className="flex flex-wrap items-center gap-2">
                  {i.line && <span className="text-xs text-muted-foreground tabular-nums">{i.line}</span>}
                  {i.accounts.length === 1 && !i.computed ? (
                    <Link href={`/ledger?account=${i.accounts[0]}`} className="hover:underline">
                      {i.label}
                    </Link>
                  ) : (
                    <span className={cn(i.computed && "italic")}>{i.label}</span>
                  )}
                  {i.missing && <Badge variant="warning">Tanpa baris laporan</Badge>}
                </span>
                <span className="tabular-nums">{money(i.value)}</span>
              </div>
              {details && i.accounts.length > 0 && (
                <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  {i.accounts.map((a) => (
                    <Link key={a} href={`/ledger?account=${a}`} className="hover:underline">
                      {ledger.label(a)}
                    </Link>
                  ))}
                  {i.computed && <span>+ laba/rugi dihitung dari jurnal</span>}
                </div>
              )}
            </div>
          )
        )}
      </div>
      <div className="mt-auto flex justify-between gap-3 bg-brand-soft/60 px-4 py-2.5 font-semibold text-brand">
        <span>{totalLabel}</span>
        <span className="tabular-nums">{money(total)}</span>
      </div>
    </div>
  )

  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <MonthPicker month={month} onChange={setMonth} />
        {!ledger.loading && (
          <span className={cn("text-sm font-medium", nr.difference ? "text-destructive" : "text-success")}>
            {nr.difference ? `Tidak seimbang: selisih ${formatNumber(nr.difference)}` : "Seimbang: total aktiva = total passiva"}
          </span>
        )}
        <Button variant="outline" className="w-full sm:ml-auto sm:w-auto" onClick={exportCsv} disabled={ledger.loading}>
          <DownloadIcon />
          Ekspor CSV
        </Button>
      </div>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto]">
        <Field>
          <FieldLabel htmlFor="sources">Hitung dari rekening bank / jurnal</FieldLabel>
          <MultiSelect id="sources" value={picked} onChange={setPicked} options={options} placeholder="Semua (ketik untuk mencari rekening)" />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Field orientation="horizontal" className="w-auto">
            <Checkbox id="details" checked={details} onCheckedChange={setDetails} />
            <FieldLabel htmlFor="details">Tampilkan rincian akun</FieldLabel>
          </Field>
          {filtered && (
            <Button variant="ghost" size="sm" onClick={() => setPicked([])}>
              <XIcon />
              Kembali ke semua
            </Button>
          )}
        </div>
      </div>
      {filtered && <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand">Neraca ini hanya dari: {pickedLabels.join(", ")}.</p>}
      {nr.missing > 0 && (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          {nr.missing} akun belum punya baris laporan dan tampil sendiri (mungkin di bagian yang salah). Atur di Daftar akun → Baris laporan.
        </p>
      )}
      {ledger.loading ? (
        <p className="text-sm text-muted-foreground">Memuat…</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {column("Aktiva", nr.left, "Total aktiva", nr.assets)}
          {column("Passiva", nr.right, "Total passiva", nr.passiva)}
        </div>
      )}
    </div>
  )
}
