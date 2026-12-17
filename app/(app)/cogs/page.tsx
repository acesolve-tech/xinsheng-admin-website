"use client"

import { useState } from "react"
import { BookCheckIcon } from "lucide-react"
import { toast } from "sonner"

import { JournalFilterField, useJournalFilter } from "@/components/journal-filter"
import { JournalView } from "@/components/journal-view"
import { MonthPicker } from "@/components/month-picker"
import { NumberInput } from "@/components/number-input"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { useCollection } from "@/hooks/use-collection"
import { useLedger } from "@/hooks/use-ledger"
import { COGS_ACCOUNTS, computeCogs, monthValues, postCogs, valueMovements } from "@/lib/costing"
import { INVENTORY_ITEMS, INVENTORY_MOVEMENTS, type InventoryItem, type InventoryMovement } from "@/lib/inventory"
import { cancelJournal } from "@/lib/journal"
import { t } from "@/lib/i18n"
import { cn, formatNumber, today } from "@/lib/utils"

/**
 * The month's cost of goods sold from stock usage and production costs, posted as one HPP journal.
 * Like Laba rugi / Neraca, the production costs can be shown from some bank accounts / sources only
 * (view only). Stock usage has no company or bank, so it always counts all stock, and posting always
 * uses every journal, so a filtered view can never be posted.
 */
export default function CogsPage() {
  const ledger = useLedger()
  const filter = useJournalFilter(ledger.journals)
  const items = useCollection<InventoryItem>(INVENTORY_ITEMS)
  const movements = useCollection<InventoryMovement>(INVENTORY_MOVEMENTS)
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [wipEnd, setWipEnd] = useState<number | null>(null)
  const [fgEnd, setFgEnd] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  const posted = ledger.journals.find((j) => j.id === `HPP-${month}`)
  const months = monthValues(items.data, valueMovements(movements.data), month)
  const cogsOf = (journals: typeof ledger.journals) =>
    computeCogs({
      month,
      journals,
      accounts: ledger.accounts,
      months,
      wipEnd: posted ? (posted.cogs?.wipEnd ?? 0) : (wipEnd ?? 0),
      fgEnd: posted ? (posted.cogs?.fgEnd ?? 0) : (fgEnd ?? 0),
    })
  // Everything: what is posted and checked against the posted journal.
  const all = cogsOf(ledger.journals)
  // What is shown: the chosen sources only when filtered.
  const c = filter.filtered ? cogsOf(filter.journals) : all
  // A posted month whose stock or costs changed afterwards.
  const stale = posted && (posted.cogs?.usage !== all.usageTotal || posted.cogs?.costs !== all.costsTotal || posted.cogs?.cogs !== all.cogs)
  const loading = ledger.loading || items.loading || movements.loading

  async function run(action: () => Promise<string>, done: (n: string) => string) {
    setBusy(true)
    try {
      toast.success(done(await action()))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  const row = (label: string, value: number, opts: { strong?: boolean; sign?: "+" | "−"; note?: string } = {}) => (
    <tr key={label} className={cn("border-b last:border-0", opts.strong && "bg-brand-soft/60 font-medium text-brand")}>
      <td className="px-3 py-2">
        {opts.sign && <span className="mr-2 text-muted-foreground">{opts.sign}</span>}
        {label}
        {opts.note && <div className="text-xs text-muted-foreground">{opts.note}</div>}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{formatNumber(value)}</td>
    </tr>
  )

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <MonthPicker month={month} onChange={setMonth} />
        {posted ? <Badge variant="success">{t("Sudah diposting: {number}", { number: posted.number })}</Badge> : <Badge variant="warning">{t("Belum diposting")}</Badge>}
      </div>
      <p className="text-sm text-muted-foreground">
        {t(
          "Bahan baku yang dipakai (nilai rata-rata) dan biaya produksi (akun 5xxxxx) bulan ini masuk ke barang dalam proses ({wip}), lalu barang jadi ({fg}), lalu HPP ({cogs}). Isi nilai barang dalam proses dan barang jadi yang masih tersisa di akhir bulan; 0 bila semua produksi sudah terjual.",
          COGS_ACCOUNTS
        )}
      </p>
      <JournalFilterField filter={filter} report="Biaya produksi" />
      {filter.filtered && (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          {t(
            "Hanya untuk dilihat: biaya produksi dihitung dari pilihan di atas, tetapi pemakaian bahan baku tetap dari semua stok (stok tidak dipisah per rekening). Saldo awal barang dalam proses / barang jadi hanya ikut bila HPP bulanan dipilih. Posting HPP selalu memakai semua data, jadi kosongkan pilihan dulu untuk memposting."
          )}
        </p>
      )}
      {stale && (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          {t("Data bulan ini berubah setelah HPP diposting (sekarang HPP {value}). Batalkan lalu posting ulang.", { value: formatNumber(all.cogs) })}
        </p>
      )}

      {!posted && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="wip">{t("Barang dalam proses akhir bulan (Rp)")}</FieldLabel>
            <NumberInput id="wip" value={wipEnd} onChange={setWipEnd} placeholder="0" />
            <FieldDescription>{t("Dari hitung fisik produksi yang belum selesai.")}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="fg">{t("Barang jadi akhir bulan (Rp)")}</FieldLabel>
            <NumberInput id="fg" value={fgEnd} onChange={setFgEnd} placeholder="0" />
            <FieldDescription>{t("Barang jadi yang belum terjual.")}</FieldDescription>
          </Field>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <tbody>
            {c.usage.map((u) => row(`${t("Pemakaian bahan baku")} · ${ledger.label(u.account)}`, u.value, { sign: "+" }))}
            {!c.usage.length && row(t("Pemakaian bahan baku"), 0, { sign: "+", note: t("Belum ada stok keluar (pemakaian) bulan ini.") })}
            {c.costs.map((x) => row(`${t("Biaya produksi")} · ${ledger.label(x.account)}`, x.amount, { sign: "+", note: x.to !== x.account ? t("dialokasikan lewat {account}", { account: x.to }) : undefined }))}
            {row(t("Total biaya produksi"), c.usageTotal + c.costsTotal, { strong: true })}
            {row(t("Barang dalam proses awal bulan"), c.wipBegin, { sign: "+" })}
            {row(t("Barang dalam proses akhir bulan"), c.wipEnd, { sign: "−" })}
            {row(t("Barang selesai diproduksi"), c.manufactured, { strong: true })}
            {row(t("Barang jadi awal bulan"), c.fgBegin, { sign: "+" })}
            {row(t("Barang jadi akhir bulan"), c.fgEnd, { sign: "−" })}
            {row(t("Harga pokok penjualan (HPP)"), c.cogs, { strong: true })}
          </tbody>
        </table>
      </div>

      {all.problems.length > 0 && (
        <ul className="list-inside list-disc rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          {all.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      {posted ? (
        <div className="rounded-xl border p-4">
          <JournalView
            plain
            journal={posted}
            label={ledger.label}
            busy={busy}
            onCancel={(j) => confirm(t("Batalkan HPP {month}?", { month })) && run(() => cancelJournal(j.id), (n) => t("HPP {month} dibatalkan.", { month: n }))}
          />
        </div>
      ) : (
        <Button
          className="w-fit"
          onClick={() => run(() => postCogs(all), (n) => t("HPP {month} diposting.", { month: n }))}
          disabled={busy || loading || filter.filtered || all.problems.length > 0 || !all.lines.length}
          title={filter.filtered ? t("Kosongkan pilihan rekening / jurnal untuk memposting") : undefined}
        >
          <BookCheckIcon />
          {t("Posting HPP {month}", { month })}
        </Button>
      )}
    </div>
  )
}
