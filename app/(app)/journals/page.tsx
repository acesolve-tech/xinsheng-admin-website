"use client"

import { useState } from "react"
import { EyeIcon, FileUpIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { JournalImport } from "@/components/journal-import"
import { JournalView } from "@/components/journal-view"
import { MonthPicker } from "@/components/month-picker"
import { NumberInput } from "@/components/number-input"
import { SimpleSelect } from "@/components/simple-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCollection } from "@/hooks/use-collection"
import { ACCOUNTS, type Account } from "@/lib/accounts"
import { t } from "@/lib/i18n"
import { round2 } from "@/lib/bank-book"
import { JOURNALS, SOURCE_LABELS, cancelJournal, isLedgerJournal, saveManualJournal, type Journal, type LineInput } from "@/lib/journal"
import { nextMonth } from "@/lib/ledger"
import { formatDay, formatNumber, today } from "@/lib/utils"

// A function: labels are translated when shown (lib/i18n).
const sources = () => [{ value: "", label: t("Semua sumber") }, ...Object.entries(SOURCE_LABELS).map(([value, label]) => ({ value, label: t(label) }))]

const CANCEL_NOTE: Record<Journal["source"]["kind"], string> = {
  bank: "Baris buku banknya kembali menjadi belum dijurnal (stok bahan baku yang ikut berubah dibalik).",
  manual: "",
  opening: "Saldo awal semua akun hilang sampai disimpan lagi.",
  cogs: "HPP bulan itu bisa dihitung dan diposting ulang di HPP bulanan.",
}

/**
 * The journals of one month only (the whole ledger when the month is cleared) plus the accounts, so this
 * page doesn't download every journal ever made. Same shape as useLedger().
 */
function useMonthJournals(month: string) {
  const journals = useCollection<Journal>(
    JOURNALS,
    month ? { where: [["date", ">=", `${month}-01`], ["date", "<", `${nextMonth(month)}-01`]] } : { where: [["total", ">=", 0]] }
  )
  const accounts = useCollection<Account>(ACCOUNTS, { orderBy: "code" })
  const byCode = new Map(accounts.data.map((a) => [a.code, a]))
  return {
    journals: journals.data.filter(isLedgerJournal),
    accounts: accounts.data,
    label: (code: string) => `${code} · ${byCode.get(code)?.nameId ?? "?"}`,
    loading: journals.loading || accounts.loading,
    error: journals.error ?? accounts.error,
  }
}

/** Every journal of a month, from any source; manual journals are added here. */
export default function JournalsPage() {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const ledger = useMonthJournals(month)
  const [source, setSource] = useState("")
  const [search, setSearch] = useState("")
  const [viewing, setViewing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [busy, setBusy] = useState(false)

  const q = search.trim().toLowerCase()
  const shown = ledger.journals
    .filter((j) => (!month || j.date.startsWith(month)) && (!source || j.source.kind === source))
    .filter((j) => !q || [j.number, j.ref, j.description, ...j.accounts, ...j.lines.map((l) => l.description)].some((v) => v?.toLowerCase().includes(q)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number, undefined, { numeric: true }))
  const total = round2(shown.reduce((s, j) => s + j.total, 0))

  async function cancel(j: Journal) {
    const note = CANCEL_NOTE[j.source.kind]
    if (!confirm([t("Batalkan jurnal {number}?", { number: j.number }), note && t(note)].filter(Boolean).join(" "))) return
    setBusy(true)
    try {
      await cancelJournal(j.id)
      toast.success(t("Jurnal {number} dibatalkan.", { number: j.number }))
      setViewing(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  const columns: Column<Journal>[] = [
    { header: t("Tanggal"), cell: (j) => formatDay(j.date) },
    { header: t("Nomor"), cell: (j) => (
        <div className="whitespace-nowrap">
          <div className="font-medium">{j.number}</div>
          {j.ref && <div className="text-xs text-muted-foreground">{j.ref}</div>}
        </div>
      ),
    },
    { header: t("Sumber"), cell: (j) => <Badge variant={j.source.kind === "manual" ? "outline" : "brand"}>{t(SOURCE_LABELS[j.source.kind])}</Badge> },
    {
      header: t("Keterangan"),
      cell: (j) => (
        <div className="whitespace-normal">
          <div>{j.description}</div>
          <div className="text-xs text-muted-foreground">{j.accounts.map(ledger.label).join(" · ")}</div>
        </div>
      ),
    },
    { header: t("Total"), cell: (j) => formatNumber(j.total), className: "text-right tabular-nums" },
    {
      header: "",
      cell: (j) => (
        <Button size="sm" variant="outline" onClick={() => setViewing(j.id)} aria-label={t("Lihat {number}", { number: j.number })}>
          <EyeIcon />
          {t("Lihat")}
        </Button>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <div className="w-full sm:w-44">
          <SimpleSelect id="source" value={source} onChange={setSource} options={sources()} placeholder={t("Semua sumber")} />
        </div>
        <Input className="w-full sm:w-64" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Cari nomor, keterangan, akun…")} aria-label={t("Cari jurnal")} />
        <span className="text-sm text-muted-foreground">
          {t("{n} jurnal · total {total}", { n: shown.length, total: formatNumber(total) })}
        </span>
        <Button className="sm:ml-auto" variant="outline" onClick={() => setImporting(true)} disabled={ledger.loading}>
          <FileUpIcon />
          {t("Import jurnal umum")}
        </Button>
        <Button onClick={() => setAdding(true)} disabled={ledger.loading}>
          <PlusIcon />
          {t("Jurnal baru")}
        </Button>
      </div>
      <DataTable columns={columns} data={shown} loading={ledger.loading} error={ledger.error} empty={t("Belum ada jurnal bulan ini.")} />
      <p className="text-xs text-muted-foreground">
        {t("Jurnal tidak bisa diubah; batalkan lalu buat lagi. Jurnal buku bank dibuat di Jurnal buku bank, saldo awal di Saldo awal, HPP di HPP bulanan.")}
      </p>

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="sm:max-w-3xl">
          {viewing && <JournalView journal={ledger.journals.find((j) => j.id === viewing)} label={ledger.label} busy={busy} onCancel={cancel} />}
        </DialogContent>
      </Dialog>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-4xl">{adding && <ManualJournal accounts={ledger.accounts} onDone={() => setAdding(false)} />}</DialogContent>
      </Dialog>
      <Dialog open={importing} onOpenChange={(o) => !o && setImporting(false)}>
        <DialogContent className="sm:max-w-5xl">{importing && <JournalImport accounts={ledger.accounts} onDone={() => setImporting(false)} />}</DialogContent>
      </Dialog>
    </div>
  )
}

const emptyLine = (): LineInput => ({ account: "", description: "", debit: null, credit: null })

/** A balanced journal typed by hand (penyusutan, koreksi, transaksi kredit…). */
function ManualJournal({ accounts, onDone }: { accounts: Account[]; onDone: () => void }) {
  const [date, setDate] = useState(today)
  const [description, setDescription] = useState("")
  const [lines, setLines] = useState<LineInput[]>([emptyLine(), emptyLine()])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Inventory accounts move only with the stock (Jurnal buku bank, Saldo awal, HPP bulanan).
  const options = accounts.filter((a) => a.active && !a.link).map((a) => ({ value: a.code, label: `${a.code} · ${a.nameId}` }))
  const set = (i: number, patch: Partial<LineInput>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const debit = round2(lines.reduce((s, l) => s + (l.debit ?? 0), 0))
  const credit = round2(lines.reduce((s, l) => s + (l.credit ?? 0), 0))

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const number = await saveManualJournal({ date, description, lines })
      toast.success(t("Jurnal {number} disimpan.", { number }))
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{t("Jurnal baru")}</DialogTitle>
        <DialogDescription>{t("Nomor JV dibuat otomatis. Debit dan kredit harus sama. Akun persediaan bahan baku tidak bisa dipakai di sini.")}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor="jdate">{t("Tanggal")}</FieldLabel>
          <Input id="jdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="jdesc">{t("Keterangan")}</FieldLabel>
          <Input id="jdesc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("Penyusutan mesin November")} required />
        </Field>
      </div>
      <div className="flex flex-col gap-2">
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_8.5rem_8.5rem_auto]">
            <SimpleSelect id={`acc-${i}`} value={l.account} onChange={(account) => set(i, { account })} options={options} placeholder={t("Pilih akun")} />
            <Input value={l.description} onChange={(e) => set(i, { description: e.target.value })} placeholder={t("Keterangan baris")} aria-label={t("Keterangan baris")} />
            <NumberInput value={l.debit} onChange={(debit) => set(i, { debit, ...(debit ? { credit: null } : {}) })} placeholder={t("Debit")} aria-label={t("Debit")} />
            <NumberInput value={l.credit} onChange={(credit) => set(i, { credit, ...(credit ? { debit: null } : {}) })} placeholder={t("Kredit")} aria-label={t("Kredit")} />
            <Button type="button" size="icon-sm" variant="ghost" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} disabled={lines.length <= 2} aria-label={t("Hapus baris")}>
              <Trash2Icon />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" size="sm" variant="outline" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
            <PlusIcon />
            {t("Tambah baris")}
          </Button>
          <span className={debit === credit ? "text-sm text-muted-foreground" : "text-sm text-warning"}>
            {t("Debit {debit} · Kredit {credit}", { debit: formatNumber(debit), credit: formatNumber(credit) })}
            {debit !== credit && ` · ${t("selisih {value}", { value: formatNumber(round2(debit - credit)) })}`}
          </span>
        </div>
      </div>
      {error && <FieldError>{error}</FieldError>}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>{t("Batal")}</DialogClose>
        <Button type="submit" disabled={busy || !debit || debit !== credit}>
          {busy ? t("Menyimpan…") : t("Simpan jurnal")}
        </Button>
      </DialogFooter>
    </form>
  )
}
