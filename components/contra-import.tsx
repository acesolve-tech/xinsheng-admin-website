"use client"

import { useRef, useState } from "react"
import { UploadIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable } from "@/components/data-table"
import { SimpleSelect } from "@/components/simple-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import type { Account } from "@/lib/accounts"
import type { BankTransaction } from "@/lib/bank-book"
import { withBusy } from "@/lib/busy"
import { buildContra, readContra, type ContraRow, type ContraSheet } from "@/lib/contra-import"
import { t } from "@/lib/i18n"
import { setContra } from "@/lib/journal"
import { formatNumber } from "@/lib/utils"

/** Rows per setContra call: each row is a write plus a log entry; Firestore allows 500 writes. */
const CHUNK = 225

/** Akun lawan template → preview → contra accounts of existing bank rows (no rows are added). */
export function ContraImport({
  bankName,
  rows,
  accounts,
  bankAccount,
  onDone,
}: {
  bankName: string
  rows: BankTransaction[]
  accounts: Account[]
  bankAccount: string
  onDone: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState("")
  const [sheets, setSheets] = useState<ContraSheet[] | null>(null)
  const [sheet, setSheet] = useState("")
  const [list, setList] = useState<ContraRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const name = new Map(accounts.map((a) => [a.code, a.nameId]))
  const label = (code: string) => (code ? `${code} · ${name.get(code) ?? "?"}` : "—")

  async function load(f: File | undefined) {
    setSheets(null)
    setSheet("")
    setList(null)
    setError(null)
    if (!f) return
    setFile(f.name)
    try {
      const all = await readContra(f)
      setSheets(all)
      if (all.length === 1) choose(all[0].name, all)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  function choose(name: string, all = sheets) {
    setSheet(name)
    setList(null)
    setError(null)
    const found = all?.find((s) => s.name === name)
    if (!found) return
    const result = buildContra(found.cells, rows, accounts, bankAccount)
    if (!result.length) return setError(t("Tidak ada baris dengan kolom \"Akun lawan\" terisi di sheet \"{name}\".", { name }))
    setList(result)
  }

  const all = list ?? []
  const ready = all.filter((r) => !r.error && r.status === "change")
  const same = all.filter((r) => !r.error && r.status === "same").length
  const failed = all.filter((r) => r.error).length

  async function save() {
    setSaving(true)
    setError(null)
    // One setContra call per account (it sets one account on many rows).
    const byAccount = new Map<string, string[]>()
    for (const r of ready) byAccount.set(r.to, [...(byAccount.get(r.to) ?? []), r.id!])
    let saved = 0
    try {
      await withBusy(t("Menyimpan akun lawan…"), async () => {
        for (const [account, ids] of byAccount) for (let i = 0; i < ids.length; i += CHUNK) saved += await setContra(ids.slice(i, i + CHUNK), account)
      })
      toast.success(t("Akun lawan {n} baris {bank} diisi dari {file}.", { n: saved, bank: bankName, file }))
      onDone()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (saved) toast.success(t("{n} baris sudah tersimpan sebelum gagal.", { n: saved }))
      setError(saved ? `${message} ${t("{n} baris pertama sudah tersimpan; import lagi untuk sisanya (yang sudah sama dilewati).", { n: saved })}` : message)
    }
    setSaving(false)
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{t("Import akun lawan")} · {bankName}</DialogTitle>
        <DialogDescription>
          {t(
            "Hanya mengisi akun lawan baris buku bank yang sudah ada, tidak menambah baris. Pakai file dari \"Unduh template akun lawan\": isi kolom Akun lawan (nomor 6 digit, lihat sheet Daftar akun), jangan ubah kolom ID baris. Akun lawan yang kosong dibiarkan seperti sekarang."
          )}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center gap-2">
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
          <FieldLabel htmlFor="contraSheet">{t("Pilih sheet yang diimport ({n} sheet di file ini)", { n: sheets.length })}</FieldLabel>
          <SimpleSelect id="contraSheet" value={sheet} onChange={(name) => choose(name)} required placeholder={t("Pilih sheet")} options={sheets.map((s) => ({ value: s.name, label: s.name }))} />
        </Field>
      )}

      {list && (
        <>
          <DataTable
            columns={[
              { header: t("Baris"), cell: (r) => r.row, className: "tabular-nums" },
              { header: t("Nomor"), cell: (r) => r.number || "—" },
              { header: t("Keterangan"), cell: (r) => <span className="whitespace-normal">{r.description}</span>, className: "max-w-72" },
              { header: t("Jumlah (Rp)"), cell: (r) => (r.amount ? formatNumber(r.amount) : ""), className: "text-right tabular-nums" },
              { header: t("Akun lawan sekarang"), cell: (r) => <span className="whitespace-normal">{label(r.from)}</span> },
              { header: t("Akun lawan baru"), cell: (r) => <span className="whitespace-normal">{label(r.to)}</span> },
              {
                header: t("Status"),
                cell: (r) =>
                  r.error ? (
                    <span className="text-xs whitespace-normal text-destructive">{r.error}</span>
                  ) : r.status === "change" ? (
                    <Badge variant="success">{t("Diisi")}</Badge>
                  ) : (
                    <Badge variant="outline">{t("Sudah sama")}</Badge>
                  ),
                className: "max-w-64",
              },
            ]}
            data={all.map((r) => ({ ...r, id: String(r.row) }))}
            loading={false}
            error={null}
            empty={t("Tidak ada baris.")}
            rowClassName={(r) => (r.error || r.status === "same" ? "text-muted-foreground" : undefined)}
          />
          <p className="text-sm">
            {t("{n} baris diisi", { n: ready.length })} · {t("{n} sudah sama", { n: same })}
            {failed > 0 && <> · {t("{n} bermasalah (tidak disimpan)", { n: failed })}</>}
          </p>
          <Button className="w-fit" onClick={save} disabled={saving || !ready.length}>
            {saving ? t("Menyimpan…") : t("Simpan akun lawan {n} baris", { n: ready.length })}
          </Button>
        </>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
