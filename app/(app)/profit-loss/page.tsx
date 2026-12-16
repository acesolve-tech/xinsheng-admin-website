"use client"

import { useState } from "react"
import Link from "next/link"
import { DownloadIcon, FileTextIcon } from "lucide-react"
import { toast } from "sonner"

import { JournalFilterField, useJournalFilter } from "@/components/journal-filter"
import { MonthPicker } from "@/components/month-picker"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldLabel } from "@/components/ui/field"
import { useCollection } from "@/hooks/use-collection"
import { useLedger } from "@/hooks/use-ledger"
import { lastDay, nextMonth } from "@/lib/ledger"
import { REPORT_LINES, type ReportLine } from "@/lib/report-lines"
import { labaRugi } from "@/lib/statements"
import { withBusy } from "@/lib/busy"
import { downloadLabaRugiPdf } from "@/lib/pdf-report"
import { cn, downloadCsv, formatDay, formatReport as money, today } from "@/lib/utils"

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]

/**
 * Laba rugi of a month and of the year up to that month in the client's LAPORAN LABA RUGI format (every
 * LR line, block totals, Laba kotor, Laba (rugi) sebelum pajak). Like Neraca it can be built from chosen
 * bank accounts / journal sources, and the shown statement exports to CSV.
 */
export default function ProfitLossPage() {
  const ledger = useLedger()
  const lines = useCollection<ReportLine>(REPORT_LINES)
  const filter = useJournalFilter(ledger.journals)
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [details, setDetails] = useState(false)
  const [y, m] = month.split("-")
  const end = `${nextMonth(month)}-01`
  const lr = labaRugi(filter.journals, ledger.accounts, lines.data, [
    { from: `${month}-01`, to: end },
    { from: `${y}-01-01`, to: end },
  ])
  const periods = [`${MONTHS[Number(m) - 1]} ${y}`, `Jan–${MONTHS[Number(m) - 1]} ${y}`]
  const cogsPosted = ledger.journals.some((j) => j.id === `HPP-${month}`)
  const range = `${formatDay(`${y}-01-01`)} s/d ${formatDay(lastDay(month))}`

  const exportCsv = () => {
    const rows: (string | number)[][] = [["LAPORAN LABA RUGI"], [`PERIODE ${range.toUpperCase()}`]]
    if (filter.filtered) rows.push([`DARI: ${filter.labels.join(" + ")}`])
    rows.push([], ["Keterangan", ...periods])
    for (const i of lr.items) {
      if (i.kind === "heading") rows.push([i.label.toUpperCase()])
      else rows.push([(i.kind === "item" ? "    " : "") + (i.kind === "item" ? i.label : i.label.toUpperCase()), ...i.values.map(Math.round)])
    }
    downloadCsv(`laba-rugi-${month}${filter.slug}.csv`, rows)
    toast.success(`Laba rugi ${periods[0]} diekspor ke CSV`)
  }

  const exportPdf = () =>
    withBusy("Membuat PDF…", () =>
      downloadLabaRugiPdf(
        `laba-rugi-${month}${filter.slug}.pdf`,
        { title: "LAPORAN LABA RUGI", period: `PERIODE ${range.toUpperCase()}`, source: filter.filtered ? filter.labels.join(" + ") : undefined },
        periods,
        lr.items
      )
    )
      .then(() => toast.success(`Laba rugi ${periods[0]} diekspor ke PDF`))
      .catch((err) => toast.error(err instanceof Error ? err.message : String(err)))

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <MonthPicker month={month} onChange={setMonth} />
        <span className="text-sm text-muted-foreground">Periode {range}</span>
        <Button variant="outline" className="w-full sm:ml-auto sm:w-auto" onClick={exportPdf} disabled={ledger.loading}>
          <FileTextIcon />
          Ekspor PDF
        </Button>
        <Button variant="outline" className="w-full sm:w-auto" onClick={exportCsv} disabled={ledger.loading}>
          <DownloadIcon />
          Ekspor CSV
        </Button>
      </div>
      <JournalFilterField filter={filter} report="Laba rugi">
        <Field orientation="horizontal" className="w-auto">
          <Checkbox id="details" checked={details} onCheckedChange={setDetails} />
          <FieldLabel htmlFor="details">Tampilkan rincian akun</FieldLabel>
        </Field>
      </JournalFilterField>
      {!ledger.loading && !cogsPosted && filter.includes("cogs") && (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          HPP {month} belum diposting, jadi pemakaian bahan baku belum masuk ke laba rugi. Posting di HPP bulanan.
        </p>
      )}
      {lr.missing > 0 && (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          {lr.missing} akun belum punya baris laporan dan tampil sendiri (mungkin di bagian yang salah). Atur di Daftar akun → Baris laporan.
        </p>
      )}
      {ledger.loading ? (
        <p className="text-sm text-muted-foreground">Memuat…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="px-4 py-2.5 font-medium text-foreground">Laporan laba rugi</th>
                {periods.map((p) => (
                  <th key={p} className="px-4 py-2.5 text-right font-medium whitespace-nowrap">
                    {p}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lr.items.map((i) =>
                i.kind === "heading" ? (
                  <tr key={i.key} className="border-b">
                    <td colSpan={periods.length + 1} className="px-4 pt-4 pb-1 text-xs font-semibold tracking-wide text-brand uppercase">
                      {i.label}
                    </td>
                  </tr>
                ) : (
                  <tr
                    key={i.key}
                    className={cn(
                      "border-b align-top",
                      i.kind === "subtotal" && "bg-muted/40 font-medium",
                      i.kind === "result" && "bg-brand-soft/60 font-semibold text-brand",
                      i.kind === "item" && !i.values.some((v) => Math.round(v)) && "text-muted-foreground"
                    )}
                  >
                    <td className={cn("px-4 py-1.5", i.kind === "item" && "pl-6", i.kind !== "item" && "py-2")}>
                      <div className="flex flex-wrap items-center gap-2">
                        {i.lines.length > 0 && (
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {i.lines.length > 1 ? `${i.lines[0]}–${i.lines[i.lines.length - 1]}` : i.lines[0]}
                          </span>
                        )}
                        {i.accounts.length === 1 ? (
                          <Link href={`/ledger?account=${i.accounts[0]}`} className="hover:underline">
                            {i.label}
                          </Link>
                        ) : (
                          i.label
                        )}
                        {i.missing && <Badge variant="warning">Tanpa baris laporan</Badge>}
                      </div>
                      {details && i.kind === "item" && i.accounts.length > 0 && (
                        <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                          {i.accounts.map((a) => (
                            <Link key={a} href={`/ledger?account=${a}`} className="hover:underline">
                              {ledger.label(a)}
                            </Link>
                          ))}
                        </div>
                      )}
                    </td>
                    {i.values.map((v, n) => (
                      <td key={n} className={cn("px-4 py-1.5 text-right tabular-nums whitespace-nowrap", i.kind !== "item" && "py-2")}>
                        {money(v)}
                      </td>
                    ))}
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
