import { doc, getDoc } from "firebase/firestore"
import readXlsxFile from "read-excel-file/browser"
import writeXlsxFile from "write-excel-file/browser"

import type { Account } from "@/lib/accounts"
import { round2 } from "@/lib/bank-book"
import { amountOf, dateOf } from "@/lib/bank-import"
import { withBusy } from "@/lib/busy"
import { db } from "@/lib/firebase"
import { t } from "@/lib/i18n"
import { JOURNALS, OPENING_ID, importedJournalId, saveManualJournal, type Journal } from "@/lib/journal"

/**
 * Jurnal umum import from the client's journal workbook, sheet JURNAL: one journal line per row under a
 * header row with Source, Date, Doc. No, Customer/Vendor, Account No, Descriptions, (描写), Debet Rp.,
 * Credit Rp. Columns are found by their header, so another column order still reads.
 *
 * Lines with the same Source + Doc. No are one journal, saved as Jurnal umum (own JV number, the client's
 * number kept in `ref`, fixed id so a document can't come in twice). Bank lines (Source "Bank …") come in
 * through Buku bank → Jurnal buku bank and SALDO AWAL through Saldo awal, so both are left out.
 */

type Cell = string | number | boolean | Date | null

export type JournalSheet = { name: string; cells: Cell[][] }

export type ImportLine = { row: number; account: string; description: string; debit: number; credit: number }

export type ImportJournal = {
  /** The client's document number (Doc. No). */
  ref: string
  source: string
  date: string
  description: string
  lines: ImportLine[]
  debit: number
  credit: number
  /** Why it can't be saved. */
  error?: string
  warnings: string[]
}

export type ParsedJournals = {
  journals: ImportJournal[]
  /** Lines left out on purpose, per Source (bank, opening balance). */
  skipped: { source: string; lines: number; reason: string }[]
}

const text = (c: Cell | undefined) => (c == null ? "" : c instanceof Date ? c.toISOString() : String(c).trim())

/** The client's JURNAL layout (header row 1). `required` = must be filled; columns are found by header name. */
export const JOURNAL_COLUMNS = [
  { col: "A", label: "Source", required: false, width: 14 },
  { col: "B", label: "Date", required: true, width: 12 },
  { col: "C", label: "Doc. No", required: true, width: 16 },
  { col: "D", label: "Customer/Vendor", required: false, width: 24 },
  { col: "E", label: "Account No", required: true, width: 12 },
  { col: "F", label: "Descriptions", required: false, width: 36 },
  { col: "G", label: "描写", required: false, width: 20 },
  { col: "H", label: "Debet Rp.", required: true, width: 16 },
  { col: "I", label: "Credit Rp.", required: true, width: 16 },
] as const

/** One example journal (a purchase invoice): rows with the same Source + Doc. No form one journal. */
export const JOURNAL_EXAMPLE: (string | number | null)[][] = [
  ["Pembelian", "05/01/2026", "PI.2601.0001", "PT Contoh Supplier", 610101, "Biaya sparepart mesin", "机器配件费用", 10000000, null],
  ["Pembelian", "05/01/2026", "PI.2601.0001", "PT Contoh Supplier", 106101, "PPN masukan", "进项税", 1100000, null],
  ["Pembelian", "05/01/2026", "PI.2601.0001", "PT Contoh Supplier", 201101, "Hutang usaha", "应付账款", null, 11100000],
]

/** Sheet JURNAL with the header row and the example journal. */
export async function downloadJournalTemplate() {
  await writeXlsxFile(
    [
      JOURNAL_COLUMNS.map((c) => ({ value: c.label, fontWeight: "bold" as const })),
      ...JOURNAL_EXAMPLE.map((r) => r.map((value) => (value == null ? null : { value }))),
    ],
    { sheet: "JURNAL", columns: JOURNAL_COLUMNS.map((c) => ({ width: c.width })) }
  ).toFile("template-jurnal-umum.xlsx")
}

export async function readJournalBook(file: File): Promise<JournalSheet[]> {
  return (await withBusy(t("Membaca file…"), () => readXlsxFile(file))).map((s) => ({ name: s.sheet, cells: s.data as Cell[][] }))
}

type Layout = Record<"source" | "date" | "doc" | "party" | "account" | "description" | "descriptionZh" | "debit" | "credit", number> & { first: number }

function layoutOf(cells: Cell[][]): Layout | null {
  for (let r = 0; r < Math.min(cells.length, 15); r++) {
    const head = (cells[r] ?? []).map((c) => text(c).toLowerCase())
    const at = (...names: string[]) => head.findIndex((v) => names.some((n) => v.startsWith(n)))
    const doc = at("doc", "no. bukti", "nomor bukti", "voucher")
    const account = at("account no", "no. akun", "nomor akun", "akun")
    const debit = at("debet", "debit")
    const credit = at("credit", "kredit")
    if (doc < 0 || account < 0 || debit < 0 || credit < 0) continue
    const description = at("description", "keterangan")
    return {
      first: r + 1,
      source: at("source", "sumber"),
      date: at("date", "tanggal"),
      doc,
      party: at("customer", "vendor", "nama"),
      account,
      description,
      descriptionZh: head.findIndex((v) => v.startsWith("描写")),
      debit,
      credit,
    }
  }
  return null
}

/** True when the sheet has the journal headers (Doc. No, Account No, Debet, Credit). */
export const isJournalSheet = (sheet: JournalSheet) => !!layoutOf(sheet.cells)

/** Sources that come in elsewhere: bank lines through Buku bank, the opening balance through Saldo awal. */
function skipReason(source: string) {
  if (/^bank\b/i.test(source)) return t("Masuk lewat Buku bank → Jurnal buku bank.")
  if (/saldo\s*awal|opening/i.test(source)) return t("Saldo awal diisi di halaman Saldo awal.")
  return null
}

/**
 * Reads the sheet into journals. `accounts` = Daftar akun (a line needs an active account without an
 * inventory link); `openingDate` = date of Saldo awal (earlier journals are already in it: warned).
 * Returns null when the sheet isn't a journal sheet.
 */
export function buildJournals(cells: Cell[][], accounts: Account[], openingDate?: string): ParsedJournals | null {
  const at = layoutOf(cells)
  if (!at) return null
  const get = (c: Cell[], i: number) => (i >= 0 ? c[i] : null)
  const byCode = new Map(accounts.map((a) => [a.code, a]))
  const groups = new Map<string, { source: string; ref: string; rows: Cell[][]; rowNos: number[] }>()
  const skipped = new Map<string, { lines: number; reason: string }>()

  cells.slice(at.first).forEach((c, i) => {
    const debit = amountOf(get(c, at.debit))
    const credit = amountOf(get(c, at.credit))
    // Numbered empty rows, totals without an account.
    if (!debit && !credit) return
    if (!text(get(c, at.account)) && !text(get(c, at.doc))) return
    const source = text(get(c, at.source))
    const reason = skipReason(source)
    if (reason) {
      const s = skipped.get(source) ?? { lines: 0, reason }
      s.lines++
      skipped.set(source, s)
      return
    }
    const ref = text(get(c, at.doc))
    const key = `${source}|${ref || `row-${at.first + i + 1}`}`
    const g = groups.get(key) ?? { source, ref, rows: [], rowNos: [] }
    g.rows.push(c)
    g.rowNos.push(at.first + i + 1)
    groups.set(key, g)
  })

  const refs = new Map<string, number>()
  for (const g of groups.values()) if (g.ref) refs.set(importedJournalId(g.ref), (refs.get(importedJournalId(g.ref)) ?? 0) + 1)

  const journals = [...groups.values()].map(({ source, ref, rows, rowNos }): ImportJournal => {
    const warnings: string[] = []
    const errors: string[] = []
    const dates = [...new Set(rows.map((c) => dateOf(get(c, at.date))).filter(Boolean))].sort()
    const date = dates[0] ?? ""
    if (!date) errors.push(t("Tanggal tidak dikenali."))
    if (dates.length > 1) warnings.push(t("Baris memakai beberapa tanggal; dipakai {date}.", { date }))
    if (!ref) errors.push(t("Doc. No kosong."))
    else if ((refs.get(importedJournalId(ref)) ?? 0) > 1) errors.push(t("Doc. No {ref} dipakai di lebih dari satu Source.", { ref }))

    const lines = rows.map((c, i): ImportLine => {
      const id = text(get(c, at.description))
      const zh = text(get(c, at.descriptionZh))
      const debit = amountOf(get(c, at.debit))
      const credit = amountOf(get(c, at.credit))
      return {
        row: rowNos[i],
        account: text(get(c, at.account)).replace(/\.0+$/, ""),
        description: id || zh,
        debit: Number.isNaN(debit) ? NaN : round2(debit || 0),
        credit: Number.isNaN(credit) ? NaN : round2(credit || 0),
      }
    })
    for (const l of lines) {
      const a = byCode.get(l.account)
      if (Number.isNaN(l.debit) || Number.isNaN(l.credit)) errors.push(t("Baris {row}: Debet/Credit bukan angka.", { row: l.row }))
      else if (l.debit < 0 || l.credit < 0) errors.push(t("Baris {row}: jumlah negatif.", { row: l.row }))
      else if (l.debit && l.credit) errors.push(t("Baris {row}: Debet dan Credit sama-sama terisi.", { row: l.row }))
      if (!/^\d{6}$/.test(l.account)) errors.push(t("Baris {row}: \"{account}\" bukan nomor akun 6 digit.", { row: l.row, account: l.account }))
      else if (!a?.active) errors.push(t("Baris {row}: akun {account} belum ada (atau tidak aktif) di Daftar akun.", { row: l.row, account: l.account }))
      else if (a.link) errors.push(t("Baris {row}: akun {account} terhubung ke inventory; tidak bisa lewat Jurnal umum.", { row: l.row, account: l.account }))
    }
    const debit = round2(lines.reduce((s, l) => s + (l.debit || 0), 0))
    const credit = round2(lines.reduce((s, l) => s + (l.credit || 0), 0))
    if (debit !== credit) errors.push(t("Tidak seimbang: debit {debit} ≠ kredit {credit}.", { debit: debit.toLocaleString("id-ID"), credit: credit.toLocaleString("id-ID") }))
    if (lines.length < 2) errors.push(t("Jurnal perlu minimal dua baris berisi."))
    if (date && openingDate && date <= openingDate) warnings.push(t("Tanggal sebelum Saldo awal ({date}): saldonya mungkin sudah termasuk di Saldo awal.", { date: openingDate }))

    const party = text(get(rows[0], at.party))
    const first = lines.find((l) => l.description)?.description ?? ""
    return {
      ref,
      source,
      date,
      description: [party, first].filter(Boolean).join(" · ") || ref,
      lines,
      debit,
      credit,
      ...(errors.length && { error: [...new Set(errors)].join(" ") }),
      warnings,
    }
  })
  journals.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref, undefined, { numeric: true }))
  return { journals, skipped: [...skipped].map(([source, s]) => ({ source, ...s })) }
}

/** Document numbers of `journals` already imported (one read per journal). */
export async function importedRefs(journals: ImportJournal[]) {
  const found = await Promise.all(
    journals.filter((j) => j.ref).map(async (j) => ((await getDoc(doc(db, JOURNALS, importedJournalId(j.ref)))).exists() ? j.ref : null))
  )
  return new Set(found.filter((r): r is string => !!r))
}

/** Date of the real Saldo awal, if any. */
export async function openingDate() {
  const snap = await getDoc(doc(db, JOURNALS, OPENING_ID))
  return snap.exists() ? (snap.data() as Journal).date : undefined
}

/**
 * Saves each journal as Jurnal umum, one transaction each (all or nothing per journal). Stops at the first
 * failure; returns the JV numbers saved so far either way.
 */
export async function saveImportedJournals(journals: ImportJournal[]) {
  const saved: string[] = []
  await withBusy(t("Menyimpan…"), async () => {
    for (const j of journals) {
      try {
        saved.push(await saveManualJournal({ date: j.date, description: j.description, ref: j.ref, lines: j.lines.map((l) => ({ account: l.account, description: l.description, debit: l.debit || null, credit: l.credit || null })) }))
      } catch (err) {
        throw Object.assign(new Error(`${j.ref}: ${err instanceof Error ? err.message : String(err)}`), { saved })
      }
    }
  })
  return saved
}
