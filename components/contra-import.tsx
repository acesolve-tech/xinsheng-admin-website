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
    if (!result.length) return setError(`Tidak ada baris dengan kolom "Akun lawan" terisi di sheet "${name}".`)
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
      await withBusy("Menyimpan akun lawan…", async () => {
        for (const [account, ids] of byAccount) for (let i = 0; i < ids.length; i += CHUNK) saved += await setContra(ids.slice(i, i + CHUNK), account)
      })
      toast.success(`Akun lawan ${saved} baris ${bankName} diisi dari ${file}.`)
      onDone()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (saved) toast.success(`${saved} baris sudah tersimpan sebelum gagal.`)
      setError(saved ? `${message} ${saved} baris pertama sudah tersimpan; import lagi untuk sisanya (yang sudah sama dilewati).` : message)
    }
    setSaving(false)
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <DialogHeader>
        <DialogTitle>Import akun lawan · {bankName}</DialogTitle>
        <DialogDescription>
          Hanya mengisi akun lawan baris buku bank yang sudah ada, tidak menambah baris. Pakai file dari &quot;Unduh template akun lawan&quot;: isi kolom Akun lawan (nomor 6
          digit, lihat sheet Daftar akun), jangan ubah kolom ID baris. Akun lawan yang kosong dibiarkan seperti sekarang.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={() => input.current?.click()} disabled={saving}>
          <UploadIcon />
          Unggah file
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
          <FieldLabel htmlFor="contraSheet">Pilih sheet yang diimport ({sheets.length} sheet di file ini)</FieldLabel>
          <SimpleSelect id="contraSheet" value={sheet} onChange={(name) => choose(name)} required placeholder="Pilih sheet" options={sheets.map((s) => ({ value: s.name, label: s.name }))} />
        </Field>
      )}

      {list && (
        <>
          <DataTable
            columns={[
              { header: "Baris", cell: (r) => r.row, className: "tabular-nums" },
              { header: "Nomor", cell: (r) => r.number || "—" },
              { header: "Keterangan", cell: (r) => <span className="whitespace-normal">{r.description}</span>, className: "max-w-72" },
              { header: "Jumlah (Rp)", cell: (r) => (r.amount ? formatNumber(r.amount) : ""), className: "text-right tabular-nums" },
              { header: "Akun lawan sekarang", cell: (r) => <span className="whitespace-normal">{label(r.from)}</span> },
              { header: "Akun lawan baru", cell: (r) => <span className="whitespace-normal">{label(r.to)}</span> },
              {
                header: "Status",
                cell: (r) =>
                  r.error ? (
                    <span className="text-xs whitespace-normal text-destructive">{r.error}</span>
                  ) : r.status === "change" ? (
                    <Badge variant="success">Diisi</Badge>
                  ) : (
                    <Badge variant="outline">Sudah sama</Badge>
                  ),
                className: "max-w-64",
              },
            ]}
            data={all.map((r) => ({ ...r, id: String(r.row) }))}
            loading={false}
            error={null}
            empty="Tidak ada baris."
            rowClassName={(r) => (r.error || r.status === "same" ? "text-muted-foreground" : undefined)}
          />
          <p className="text-sm">
            {ready.length} baris diisi · {same} sudah sama
            {failed > 0 && <> · {failed} bermasalah (tidak disimpan)</>}
          </p>
          <Button className="w-fit" onClick={save} disabled={saving || !ready.length}>
            {saving ? "Menyimpan…" : `Simpan akun lawan ${ready.length} baris`}
          </Button>
        </>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
