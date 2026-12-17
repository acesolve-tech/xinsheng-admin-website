"use client"

import { useRef, useState } from "react"
import { DownloadIcon, UploadIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable } from "@/components/data-table"
import { SimpleSelect } from "@/components/simple-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { ACCOUNT_TYPES, type Account } from "@/lib/accounts"
import { t } from "@/lib/i18n"
import { COA_COLUMNS, COA_EXAMPLE, buildCoa, countAccounts, downloadCoaTemplate, readCoa, saveCoa, type CoaSheet, type ParsedCoa } from "@/lib/account-import"
import { cn } from "@/lib/utils"

/** Accounts per transaction: each is a document and a log entry; Firestore allows 500 writes. */
const CHUNK = 150

/** COA workbook → pick one sheet → preview → new and changed accounts into Daftar akun. */
export function AccountImport({ accounts, onDone }: { accounts: Account[]; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState("")
  const [sheets, setSheets] = useState<CoaSheet[] | null>(null)
  const [sheet, setSheet] = useState("")
  const [parsed, setParsed] = useState<ParsedCoa | null>(null)
  const [withUpdates, setWithUpdates] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function load(f: File | undefined) {
    setSheets(null)
    setSheet("")
    setParsed(null)
    setError(null)
    if (!f) return
    setFile(f.name)
    try {
      const all = await readCoa(f)
      setSheets(all)
      // A workbook with several sheets: the user picks one first.
      if (all.length === 1) choose(all[0].name, all)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  function choose(name: string, all = sheets) {
    setSheet(name)
    setParsed(null)
    setError(null)
    const found = all?.find((s) => s.name === name)
    if (!found) return
    const result = buildCoa(found.cells, accounts)
    if (!result.rows.length) return setError(t("Tidak ada nomor akun 6 digit di kolom A sheet \"{sheet}\".", { sheet: name }))
    setParsed(result)
  }

  const rows = parsed?.rows ?? []
  const count = (status: "new" | "update" | "same") => rows.filter((r) => !r.error && r.status === status).length
  const ready = rows.filter((r) => !r.error && (r.status === "new" || (withUpdates && r.status === "update")))

  async function save() {
    setSaving(true)
    setError(null)
    let saved = 0
    try {
      for (let i = 0; i < ready.length; i += CHUNK) saved += await saveCoa(ready.slice(i, i + CHUNK))
      toast.success(t("{n} akun dari sheet {sheet} disimpan ke Daftar akun.", { n: saved, sheet }))
      onDone()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (saved) toast.success(t("{n} akun sudah tersimpan sebelum gagal.", { n: saved }))
      setError(saved ? `${message} ${t("{n} akun pertama sudah tersimpan; import lagi untuk sisanya.", { n: saved })}` : message)
    }
    setSaving(false)
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{t("Import daftar akun")}</DialogTitle>
        <DialogDescription>
          {t(
            "Format COA seperti file asli, tanpa baris header. Baris tanpa nomor adalah judul grup untuk akun di bawahnya. Tipe dan saldo normal ditebak dari digit pertama nomor; baris laporan diisi nanti. Akun yang sudah ada hanya diperbarui nama dan grupnya."
          )}
        </DialogDescription>
      </DialogHeader>

      <TemplatePreview />

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => downloadCoaTemplate().catch((err) => toast.error(err.message))}>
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
          <FieldLabel htmlFor="sheet">{t("Pilih sheet yang diimport ({n} sheet di file ini)", { n: sheets.length })}</FieldLabel>
          <SimpleSelect
            id="sheet"
            value={sheet}
            onChange={(name) => choose(name)}
            required
            placeholder={t("Pilih sheet")}
            options={sheets.map((s) => {
              const n = countAccounts(s)
              return { value: s.name, label: `${s.name} · ${n ? t("{n} akun", { n }) : t("tidak ada nomor akun")}` }
            })}
          />
        </Field>
      )}

      {parsed && (
        <>
          {parsed.skipped.length > 0 && (
            <details className="text-sm text-muted-foreground">
              <summary>{t("{n} baris dilewati", { n: parsed.skipped.length })}</summary>
              <ul className="mt-1 list-inside list-disc">
                {parsed.skipped.map((s) => (
                  <li key={s.row}>
                    {t("Baris {row}: {reason}", { row: s.row, reason: s.reason })}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <DataTable
            columns={[
              { header: t("Baris"), cell: (r) => r.row, className: "tabular-nums" },
              { header: t("Nomor"), cell: (r) => <span className="font-medium tabular-nums">{r.code}</span> },
              {
                header: t("Nama"),
                cell: (r) => (
                  <div className="whitespace-normal">
                    <div className="font-medium">{r.nameId}</div>
                    {r.nameEn !== r.nameId && <div className="text-xs text-muted-foreground">{r.nameEn}</div>}
                  </div>
                ),
              },
              {
                header: t("Grup"),
                cell: (r) => (
                  <div className="whitespace-normal">
                    <div>{r.group || "—"}</div>
                    {r.accountGroup !== r.group && <div className="text-xs text-muted-foreground">{r.accountGroup}</div>}
                  </div>
                ),
                className: "hidden md:table-cell",
              },
              { header: t("Tipe"), cell: (r) => (r.type ? t(ACCOUNT_TYPES[r.type].label) : "—") },
              {
                header: t("Status"),
                cell: (r) => (
                  <div className="flex flex-col items-start gap-1 text-xs whitespace-normal">
                    {r.error ? (
                      <span className="text-destructive">{r.error}</span>
                    ) : r.status === "new" ? (
                      <Badge variant="success">{t("Baru")}</Badge>
                    ) : r.status === "update" ? (
                      <Badge variant="brand" title={r.changes.join(", ")}>
                        {t("Diperbarui: {changes}", { changes: r.changes.join(", ") })}
                      </Badge>
                    ) : (
                      <Badge variant="outline">{t("Sudah sama")}</Badge>
                    )}
                    {r.warnings.map((w) => (
                      <span key={w} className="text-warning">
                        {w}
                      </span>
                    ))}
                  </div>
                ),
                className: "max-w-64",
              },
            ]}
            data={rows.map((r) => ({ ...r, id: String(r.row) }))}
            loading={false}
            error={null}
            empty={t("Tidak ada akun.")}
            rowClassName={(r) => (ready.some((x) => x.row === r.row) ? undefined : "text-muted-foreground")}
          />
          {count("update") > 0 && (
            <Field orientation="horizontal" className="w-auto">
              <Checkbox id="updates" checked={withUpdates} onCheckedChange={setWithUpdates} />
              <FieldLabel htmlFor="updates">{t("Perbarui nama dan grup {n} akun yang sudah ada", { n: count("update") })}</FieldLabel>
            </Field>
          )}
          <p className="text-sm">
            {t("{new} akun baru · {update} berbeda dengan yang tersimpan · {same} sudah sama", { new: count("new"), update: count("update"), same: count("same") })}
            {rows.some((r) => r.error) && <> · {t("{n} bermasalah (tidak disimpan)", { n: rows.filter((r) => r.error).length })}</>}
          </p>
          <Button className="w-fit" onClick={save} disabled={saving || !ready.length}>
            {saving ? t("Menyimpan…") : t("Simpan {n} akun", { n: ready.length })}
          </Button>
        </>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

/** The expected sheet, laid out like the client's COA: column letters, row numbers, bold = group heading. */
function TemplatePreview() {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="overflow-x-auto rounded-md border">
        <table className="w-max border-collapse text-xs">
          <thead>
            <tr className="bg-muted text-muted-foreground">
              <th className="w-8 border-r border-b" />
              {COA_COLUMNS.map((c) => (
                <th key={c.col} className="border-r border-b px-2 py-0.5 font-normal last:border-r-0">
                  {c.col} · <span className={cn(c.required && "font-semibold text-foreground")}>{t(c.label)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COA_EXAMPLE.map((r, i) => (
              <tr key={i} className={cn(r[0] == null && "bg-muted/60 font-semibold")}>
                <td className="border-r border-b bg-muted px-2 py-1 text-center font-normal text-muted-foreground">{i + 1}</td>
                {r.map((value, j) => (
                  <td key={j} className="min-w-24 border-r border-b px-2 py-1 whitespace-nowrap last:border-r-0">
                    {value == null ? "" : String(value)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        {t("Tanpa baris header. Baris tanpa nomor (tebal) = judul grup: B Inggris, C Indonesia. Kalau nama Indonesia kosong, nama Inggris yang dipakai.")}
      </p>
    </div>
  )
}
