"use client"

import { useState } from "react"
import { ListPlusIcon, PencilIcon, PlusIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCollection } from "@/hooks/use-collection"
import { ACCOUNTS, type Account } from "@/lib/accounts"
import { t } from "@/lib/i18n"
import { REPORT_LINES, STANDARD_REPORT_LINES, addStandardReportLines, saveReportLine, statementOf, type ReportLine } from "@/lib/report-lines"

export default function ReportLinesPage() {
  const lines = useCollection<ReportLine>(REPORT_LINES, { orderBy: "code" })
  const accounts = useCollection<Account>(ACCOUNTS)
  const [search, setSearch] = useState("")
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState<ReportLine | "new" | null>(null)
  const [busy, setBusy] = useState(false)

  const used = new Map<string, number>()
  for (const a of accounts.data) if (a.reportLine) used.set(a.reportLine, (used.get(a.reportLine) ?? 0) + 1)
  const existing = new Set(lines.data.map((l) => l.code))
  const missing = STANDARD_REPORT_LINES.filter(([code]) => !existing.has(code)).length

  const q = search.trim().toLowerCase()
  // Neraca first, then Laba rugi, each by number.
  const shown = lines.data
    .filter((l) => (showInactive || l.active) && (!q || [l.code, l.name].some((v) => v?.toLowerCase().includes(q))))
    .sort((a, b) => b.code.slice(0, 2).localeCompare(a.code.slice(0, 2)) || a.code.localeCompare(b.code, undefined, { numeric: true }))

  async function addStandard() {
    setBusy(true)
    try {
      const n = await addStandardReportLines()
      toast.success(t("{n} baris laporan standar ditambahkan.", { n }))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  const columns: Column<ReportLine>[] = [
    { header: t("Kode"), cell: (l) => <span className="font-medium">{l.code}</span> },
    { header: t("Nama"), cell: (l) => (l.name && l.name !== l.code ? l.name : <span className="text-muted-foreground">{t("Belum diberi nama")}</span>) },
    { header: t("Jumlah akun"), cell: (l) => used.get(l.code) ?? 0, className: "text-right tabular-nums" },
    { header: t("Status"), cell: (l) => !l.active && <Badge variant="outline">{t("Nonaktif")}</Badge> },
    {
      header: "",
      cell: (l) => (
        <Button size="sm" variant="outline" onClick={() => setEditing(l)} aria-label={t("Ubah {code}", { code: l.code })}>
          <PencilIcon />
          {t("Ubah")}
        </Button>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="w-full sm:w-72" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Cari kode atau nama…")} aria-label={t("Cari baris laporan")} />
        <Field orientation="horizontal" className="w-auto">
          <Checkbox id="inactive" checked={showInactive} onCheckedChange={setShowInactive} />
          <FieldLabel htmlFor="inactive">{t("Tampilkan nonaktif")}</FieldLabel>
        </Field>
        <span className="text-sm text-muted-foreground">{t("{n} baris", { n: shown.length })}</span>
        {!lines.loading && missing > 0 && (
          <Button variant="outline" className="ml-auto" onClick={addStandard} disabled={busy}>
            <ListPlusIcon />
            {t("Tambah {n} baris standar", { n: missing })}
          </Button>
        )}
        <Button className={missing > 0 && !lines.loading ? undefined : "ml-auto"} onClick={() => setEditing("new")}>
          <PlusIcon />
          {t("Tambah baris")}
        </Button>
      </div>

      <DataTable
        columns={columns}
        {...lines}
        data={shown}
        empty={lines.data.length ? t("Tidak ada baris yang cocok.") : t("Belum ada baris laporan. Klik Tambah baris standar untuk mengisi daftar NERACA dan LABARUGI.")}
        groupBy={(l) => t(statementOf(l.code) || "Lainnya")}
        rowClassName={(l) => (l.active ? undefined : "text-muted-foreground")}
      />
      <p className="text-xs text-muted-foreground">
        {t("Baris laporan menentukan di baris mana sebuah akun muncul pada Neraca (NR..) atau Laba rugi (LR..). Beberapa akun boleh memakai baris yang sama; nilainya dijumlahkan.")}
      </p>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          {editing && <LineForm line={editing === "new" ? null : editing} taken={existing} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Add (line = null) or edit; the code is locked once saved. */
function LineForm({ line, taken, onDone }: { line: ReportLine | null; taken: Set<string>; onDone: () => void }) {
  const [code, setCode] = useState(line?.code ?? "")
  const [name, setName] = useState(line?.name && line.name !== line.code ? line.name : "")
  const [active, setActive] = useState(line?.active !== false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const c = code.trim().toUpperCase()
    if (!line && taken.has(c)) return setError(t("Kode {code} sudah ada.", { code: c }))
    setError(null)
    setBusy(true)
    try {
      await saveReportLine({ code: c, name, active }, !line)
      toast.success(t(line ? "Baris laporan {code} disimpan." : "Baris laporan {code} ditambahkan.", { code: c }))
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{line ? t("Ubah baris {code}", { code: line.code }) : t("Tambah baris laporan")}</DialogTitle>
      </DialogHeader>
      <div className="my-6 flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="code">{t("Kode")}</FieldLabel>
          <Input id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="NR01" disabled={!!line} required />
          {!line && <FieldDescription>{t("NR.. = Neraca, LR.. = Laba rugi. Tidak bisa diubah setelah disimpan.")}</FieldDescription>}
        </Field>
        <Field>
          <FieldLabel htmlFor="name">{t("Nama")}</FieldLabel>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Kas & bank" required />
        </Field>
        {line && (
          <Field orientation="horizontal">
            <Checkbox id="active" checked={active} onCheckedChange={setActive} />
            <FieldLabel htmlFor="active">{t("Aktif")}</FieldLabel>
          </Field>
        )}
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
