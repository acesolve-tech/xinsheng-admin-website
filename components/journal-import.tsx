"use client"

import { Fragment, useRef, useState } from "react"
import { DownloadIcon, UploadIcon } from "lucide-react"
import { toast } from "sonner"

import { SimpleSelect } from "@/components/simple-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import type { Account } from "@/lib/accounts"
import { withBusy } from "@/lib/busy"
import { t } from "@/lib/i18n"
import {
  JOURNAL_COLUMNS,
  JOURNAL_EXAMPLE,
  buildJournals,
  downloadJournalTemplate,
  importedRefs,
  isJournalSheet,
  openingDate,
  readJournalBook,
  saveImportedJournals,
  type ImportJournal,
  type JournalSheet,
  type ParsedJournals,
} from "@/lib/journal-import"
import { cn, formatDay, formatNumber } from "@/lib/utils"

type Preview = ParsedJournals & { done: Set<string> }

/** Client's journal workbook (sheet JURNAL) → preview → each document saved as Jurnal umum. */
export function JournalImport({ accounts, onDone }: { accounts: Account[]; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState("")
  const [sheets, setSheets] = useState<JournalSheet[] | null>(null)
  const [sheet, setSheet] = useState("")
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function load(f: File | undefined) {
    setSheets(null)
    setSheet("")
    setPreview(null)
    setError(null)
    if (!f) return
    setFile(f.name)
    try {
      const all = (await readJournalBook(f)).filter(isJournalSheet)
      if (!all.length) return setError(t("Tidak ada sheet jurnal (kolom Doc. No, Account No, Debet, Credit) di file ini."))
      setSheets(all)
      const auto = all.length === 1 ? all[0] : all.find((s) => /jurnal|journal/i.test(s.name))
      if (auto) await choose(auto.name, all)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  async function choose(name: string, all = sheets) {
    setSheet(name)
    setPreview(null)
    setError(null)
    const found = all?.find((s) => s.name === name)
    if (!found) return
    try {
      await withBusy(t("Memeriksa jurnal…"), async () => {
        const parsed = buildJournals(found.cells, accounts, await openingDate())
        if (!parsed?.journals.length) throw new Error(t("Tidak ada jurnal yang bisa diimport di sheet \"{sheet}\".", { sheet: name }))
        setPreview({ ...parsed, done: await importedRefs(parsed.journals) })
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const journals = preview?.journals ?? []
  const status = (j: ImportJournal) => (preview?.done.has(j.ref) ? "done" : j.error ? "error" : "ready")
  const ready = journals.filter((j) => status(j) === "ready")
  const count = (s: string) => journals.filter((j) => status(j) === s).length

  async function save() {
    setSaving(true)
    setError(null)
    try {
      const saved = await saveImportedJournals(ready)
      toast.success(t("{n} jurnal dari {file} disimpan ke Jurnal umum.", { n: saved.length, file }))
      onDone()
    } catch (err) {
      const saved = (err as { saved?: string[] }).saved ?? []
      if (saved.length) toast.success(t("{n} jurnal sudah tersimpan sebelum gagal.", { n: saved.length }))
      setError(`${err instanceof Error ? err.message : String(err)}${saved.length ? ` ${t("Import lagi untuk sisanya; yang sudah tersimpan dilewati.")}` : ""}`)
    }
    setSaving(false)
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{t("Import jurnal umum")}</DialogTitle>
        <DialogDescription>
          {t(
            "File jurnal klien (sheet JURNAL): satu baris per baris jurnal, dengan kolom Source, Date, Doc. No, Customer/Vendor, Account No, Descriptions, Debet Rp. dan Credit Rp. Baris dengan Doc. No yang sama menjadi satu jurnal dengan nomor JV baru; Doc. No asli tetap disimpan. Baris bank dan saldo awal dilewati karena masuk lewat Buku bank dan Saldo awal."
          )}
        </DialogDescription>
      </DialogHeader>

      {!preview && <TemplatePreview />}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => downloadJournalTemplate().catch((err) => toast.error(err.message))}>
          <DownloadIcon />
          {t("Unduh template")}
        </Button>
        <Button type="button" onClick={() => input.current?.click()} disabled={saving}>
          <UploadIcon />
          {t("Unggah file")}
        </Button>
        {file && <span className="truncate text-sm text-muted-foreground">{file}</span>}
        <input
          ref={input}
          type="file"
          accept=".xlsx"
          className="hidden"
          onChange={(e) => {
            load(e.target.files?.[0])
            e.target.value = "" // so the same file can be chosen again
          }}
        />
      </div>

      {sheets && sheets.length > 1 && (
        <Field className="w-full sm:w-96">
          <FieldLabel htmlFor="jsheet">{t("Pilih sheet yang diimport ({n} sheet di file ini)", { n: sheets.length })}</FieldLabel>
          <SimpleSelect id="jsheet" value={sheet} onChange={(v) => choose(v)} options={sheets.map((s) => ({ value: s.name, label: s.name }))} placeholder={t("Pilih sheet")} />
        </Field>
      )}

      {preview && (
        <>
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="success">{t("{n} siap disimpan", { n: count("ready") })}</Badge>
            {!!count("done") && <Badge variant="brand">{t("{n} sudah pernah diimport", { n: count("done") })}</Badge>}
            {!!count("error") && <Badge variant="destructive">{t("{n} bermasalah (tidak disimpan)", { n: count("error") })}</Badge>}
            {preview.skipped.map((s) => (
              <Badge key={s.source} variant="outline" title={s.reason}>
                {t("{source}: {n} baris dilewati", { source: s.source, n: s.lines })}
              </Badge>
            ))}
          </div>
          {preview.skipped.length > 0 && (
            <ul className="text-xs text-muted-foreground">
              {preview.skipped.map((s) => (
                <li key={s.source}>
                  {s.source}: {s.reason}
                </li>
              ))}
            </ul>
          )}

          <div className="max-h-[50vh] overflow-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-left">
                <tr>
                  <th className="px-3 py-2 font-medium">{t("Akun")}</th>
                  <th className="px-3 py-2 font-medium">{t("Keterangan")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("Debit")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("Kredit")}</th>
                </tr>
              </thead>
              <tbody>
                {journals.map((j) => {
                  const s = status(j)
                  return (
                    <Fragment key={`${j.source}|${j.ref}|${j.lines[0]?.row}`}>
                      <tr className="border-t bg-muted/40">
                        <td colSpan={4} className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{j.ref || "—"}</span>
                            <span className="text-muted-foreground">{formatDay(j.date)}</span>
                            <Badge variant="outline">{j.source || "—"}</Badge>
                            {s === "ready" && <Badge variant="success">{t("Siap")}</Badge>}
                            {s === "done" && <Badge variant="brand">{t("Sudah diimport")}</Badge>}
                            {s === "error" && <Badge variant="destructive">{t("Tidak disimpan")}</Badge>}
                            <span className="truncate text-muted-foreground">{j.description}</span>
                          </div>
                          {s === "error" && <p className="mt-1 text-xs text-destructive">{j.error}</p>}
                          {j.warnings.map((w) => (
                            <p key={w} className="mt-1 text-xs text-warning">
                              {w}
                            </p>
                          ))}
                        </td>
                      </tr>
                      {j.lines.map((l) => (
                        <tr key={l.row} className="border-t">
                          <td className="px-3 py-1.5 whitespace-nowrap">
                            {l.account} <span className="text-muted-foreground">{accounts.find((a) => a.code === l.account)?.nameId ?? ""}</span>
                          </td>
                          <td className="px-3 py-1.5">{l.description}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{l.debit ? formatNumber(l.debit) : ""}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{l.credit ? formatNumber(l.credit) : ""}</td>
                        </tr>
                      ))}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {error && <FieldError>{error}</FieldError>}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>{t("Batal")}</DialogClose>
        <Button type="button" onClick={save} disabled={saving || !ready.length}>
          {saving ? t("Menyimpan…") : t("Simpan {n} jurnal", { n: ready.length })}
        </Button>
      </DialogFooter>
    </div>
  )
}

/** The expected JURNAL sheet: column letters, row numbers, black header = must be filled. */
function TemplatePreview() {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="overflow-x-auto rounded-md border">
        <table className="w-max border-collapse text-xs">
          <thead>
            <tr className="bg-muted text-muted-foreground">
              <th className="w-8 border-r border-b" />
              {JOURNAL_COLUMNS.map((c) => (
                <th key={c.col} className="border-r border-b px-2 py-0.5 font-normal last:border-r-0">
                  {c.col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border-r border-b bg-muted px-2 py-1 text-center text-muted-foreground">1</td>
              {JOURNAL_COLUMNS.map((c) => (
                <td key={c.col} className={cn("border-r border-b px-2 py-1 font-semibold whitespace-nowrap last:border-r-0", c.required && "bg-black text-white")}>
                  {c.label}
                </td>
              ))}
            </tr>
            {JOURNAL_EXAMPLE.map((r, i) => (
              <tr key={i}>
                <td className="border-r border-b bg-muted px-2 py-1 text-center text-muted-foreground">{i + 2}</td>
                {r.map((value, j) => (
                  <td key={j} className={cn("border-r border-b px-2 py-1 whitespace-nowrap last:border-r-0", typeof value === "number" && j >= 7 && "text-right tabular-nums")}>
                    {value == null ? "" : typeof value === "number" && j >= 7 ? formatNumber(value) : String(value)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          "Header hitam wajib diisi (Date, Doc. No, Account No, Debet/Credit). Baris dengan Source + Doc. No yang sama = satu jurnal, dan harus seimbang. Account No = nomor 6 digit di Daftar akun. Kolom dicari dari nama header, jadi urutan kolom yang berbeda tetap terbaca."
        )}
      </p>
    </div>
  )
}
