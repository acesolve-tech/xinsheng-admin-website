"use client"

import { useState } from "react"
import Link from "next/link"
import { DownloadIcon, FileTextIcon } from "lucide-react"
import { toast } from "sonner"

import { MonthPicker } from "@/components/month-picker"
import { JournalFilterField, useJournalFilter } from "@/components/journal-filter"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldLabel } from "@/components/ui/field"
import { useCollection } from "@/hooks/use-collection"
import { useLedger } from "@/hooks/use-ledger"
import { exportDay, lastDay, nextMonth } from "@/lib/ledger"
import { REPORT_LINES, type ReportLine } from "@/lib/report-lines"
import { neraca, shownLabel, type NeracaItem } from "@/lib/statements"
import { withBusy } from "@/lib/busy"
import { t } from "@/lib/i18n"
import { downloadNeracaPdf } from "@/lib/pdf-report"
import { cn, downloadCsv, formatDay, formatNumber, formatReport as money, today } from "@/lib/utils"

/** "PER 31 DES 2025" (exports, always Indonesian) */
const perLabel = (month: string) => `PER ${exportDay(lastDay(month)).toUpperCase()}`

/**
 * Neraca at the end of a month in the client's NERACA format (Aktiva left, Passiva right, every NR line),
 * with earnings worked out from the ledger. It can be built from the journals of chosen bank accounts
 * (e.g. only NR, or both REK PT) and/or the other sources; every journal balances, so the filtered Neraca
 * balances too. The shown statement exports to CSV in the same two-column layout.
 */
export default function BalanceSheetPage() {
  const ledger = useLedger()
  const lines = useCollection<ReportLine>(REPORT_LINES)
  const filter = useJournalFilter(ledger.journals)
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [details, setDetails] = useState(false)
  const nr = neraca(filter.journals, ledger.accounts, lines.data, `${nextMonth(month)}-01`)

  const exportCsv = () => {
    const cells = (i?: NeracaItem) =>
      !i ? ["", ""] : [(i.kind === "item" ? "    " : "") + i.label.toUpperCase() + (i.kind === "heading" ? " :" : ""), i.kind === "heading" ? "" : Math.round(i.value)]
    const n = Math.max(nr.left.length, nr.right.length)
    const rows: (string | number)[][] = [["NERACA"], [perLabel(month)]]
    if (filter.filtered) rows.push([`DARI: ${filter.labels.join(" + ")}`])
    rows.push([])
    for (let i = 0; i < n; i++) rows.push([...cells(nr.left[i]), "", ...cells(nr.right[i])])
    rows.push([], ["TOTAL AKTIVA", Math.round(nr.assets), "", "TOTAL PASSIVA", Math.round(nr.passiva)])
    downloadCsv(`neraca-${month}${filter.slug}.csv`, rows)
    toast.success(t("Neraca {date} diekspor ke CSV", { date: formatDay(lastDay(month)) }))
  }

  const exportPdf = () =>
    withBusy(t("Membuat PDF…"), () =>
      downloadNeracaPdf(
        `neraca-${month}${filter.slug}.pdf`,
        { title: "NERACA", period: perLabel(month), source: filter.filtered ? filter.labels.join(" + ") : undefined },
        nr.left,
        nr.right,
        { assets: nr.assets, passiva: nr.passiva }
      )
    )
      .then(() => toast.success(t("Neraca {date} diekspor ke PDF", { date: formatDay(lastDay(month)) })))
      .catch((err) => toast.error(err instanceof Error ? err.message : String(err)))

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
              {shownLabel(i)}
            </div>
          ) : i.kind === "subtotal" ? (
            <div key={i.key} className="flex justify-between gap-3 border-b bg-muted/40 px-4 py-2 font-medium">
              <span>{shownLabel(i)}</span>
              <span className="tabular-nums">{money(i.value)}</span>
            </div>
          ) : (
            <div key={i.key} className={cn("border-b px-4 py-1.5 pl-6", !Math.round(i.value) && "text-muted-foreground")}>
              <div className="flex justify-between gap-3">
                <span className="flex flex-wrap items-center gap-2">
                  {i.line && <span className="text-xs text-muted-foreground tabular-nums">{i.line}</span>}
                  {i.accounts.length === 1 && !i.computed ? (
                    <Link href={`/ledger?account=${i.accounts[0]}`} className="hover:underline">
                      {shownLabel(i)}
                    </Link>
                  ) : (
                    <span className={cn(i.computed && "italic")}>{shownLabel(i)}</span>
                  )}
                  {i.missing && <Badge variant="warning">{t("Tanpa baris laporan")}</Badge>}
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
                  {i.computed && <span>{t("+ laba/rugi dihitung dari jurnal")}</span>}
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
            {nr.difference ? t("Tidak seimbang: selisih {value}", { value: formatNumber(nr.difference) }) : t("Seimbang: total aktiva = total passiva")}
          </span>
        )}
        <Button variant="outline" className="w-full sm:ml-auto sm:w-auto" onClick={exportPdf} disabled={ledger.loading}>
          <FileTextIcon />
          {t("Ekspor PDF")}
        </Button>
        <Button variant="outline" className="w-full sm:w-auto" onClick={exportCsv} disabled={ledger.loading}>
          <DownloadIcon />
          {t("Ekspor CSV")}
        </Button>
      </div>
      <JournalFilterField filter={filter} report="Neraca">
        <Field orientation="horizontal" className="w-auto">
          <Checkbox id="details" checked={details} onCheckedChange={setDetails} />
          <FieldLabel htmlFor="details">{t("Tampilkan rincian akun")}</FieldLabel>
        </Field>
      </JournalFilterField>
      {nr.missing > 0 && (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          {t("{n} akun belum punya baris laporan dan tampil sendiri (mungkin di bagian yang salah). Atur di Daftar akun → Baris laporan.", { n: nr.missing })}
        </p>
      )}
      {ledger.loading ? (
        <p className="text-sm text-muted-foreground">{t("Memuat…")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {column(t("Aktiva"), nr.left, t("Total aktiva"), nr.assets)}
          {column(t("Passiva"), nr.right, t("Total passiva"), nr.passiva)}
        </div>
      )}
    </div>
  )
}
