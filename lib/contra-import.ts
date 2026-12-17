import readXlsxFile from "read-excel-file/browser"
import writeXlsxFile from "write-excel-file/browser"

import type { Account } from "@/lib/accounts"
import type { BankTransaction } from "@/lib/bank-book"
import { amountOf } from "@/lib/bank-import"
import { withBusy } from "@/lib/busy"
import { t } from "@/lib/i18n"

/**
 * Akun lawan import (Jurnal buku bank): fills the contra account of rows already in the bank book, never adds
 * rows. The template is downloaded from the page with the bank's not yet journaled rows; the user types the
 * 6-digit account in "Akun lawan" and uploads it back. Rows are matched by the "ID baris" column, or, when it
 * is empty, by voucher number + amount (only when exactly one row of this bank fits). An empty "Akun lawan"
 * leaves the row as it is.
 */

type Cell = string | number | boolean | Date | null

export type ContraSheet = { name: string; cells: Cell[][] }

export const CONTRA_COLUMNS = [
  { label: "Nomor voucher", required: false, example: "BBK.25.10.0012", width: 17 },
  { label: "Tanggal", required: false, example: "15/10/2025", width: 12 },
  { label: "Nama", required: false, example: "PT Sumber Benang", width: 24 },
  { label: "Keterangan", required: false, example: "Pembelian benang PP", width: 40 },
  { label: "Masuk (Rp)", required: false, example: "", width: 16 },
  { label: "Keluar (Rp)", required: false, example: "25.006.000", width: 16 },
  { label: "Akun lawan", required: true, example: "105101", width: 13 },
  { label: "Nama akun lawan", required: false, example: "(otomatis)", width: 30 },
  { label: "ID baris", required: true, example: "(jangan diubah)", width: 24 },
] as const

const ACCOUNT_SHEET = "Daftar akun"

export type ContraRow = {
  /** Excel row number. */
  row: number
  /** Matched bank row. */
  id?: string
  number: string
  description: string
  amount: number
  /** Saved contra account ("" = none). */
  from: string
  /** Contra account from the file. */
  to: string
  status: "change" | "same"
  error?: string
}

const text = (c: Cell | undefined) => (c == null ? "" : c instanceof Date ? "" : String(c).replace(/\s+/g, " ").trim())
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "")

const rowText = (r: BankTransaction) => [r.name, r.description].filter(Boolean).join(" · ")

/** The bank's not yet journaled rows (as shown on the page) with their current contra, plus a sheet of active accounts. */
export async function downloadContraTemplate(fileName: string, rows: BankTransaction[], accounts: Account[]) {
  const header = CONTRA_COLUMNS.map((c) => ({
    value: c.label,
    fontWeight: "bold" as const,
    wrap: true,
    ...(c.required ? { backgroundColor: "#000000", textColor: "#FFFFFF" } : { backgroundColor: "#FFF2CC" }),
  }))
  const money = (n: number) => (n ? { value: n, format: "#,##0.00" } : null)
  const data = rows.map((r, i) => [
    { value: r.number },
    // A date-only ISO string parses as UTC midnight, which is what Excel serial dates need.
    { value: new Date(r.date), format: "dd/mm/yyyy" },
    { value: r.name },
    { value: [r.description, r.descriptionZh].filter(Boolean).join(" ") },
    money(Math.max(r.amount, 0)),
    money(Math.max(-r.amount, 0)),
    // Where the user types: the current contra, if any, as text so it stays 6 digits.
    { value: r.contra ?? "", type: String, format: "@", backgroundColor: "#FFF2CC" },
    { type: "Formula" as const, value: `IF(G${i + 2}="","",IFERROR(VLOOKUP(TEXT(G${i + 2},"0"),'${ACCOUNT_SHEET}'!$A:$B,2,FALSE),"Akun tidak ada"))` },
    { value: r.id, textColor: "#808080" },
  ])
  const list = accounts
    .filter((a) => a.active)
    .map((a) => [{ value: a.code, type: String }, { value: a.nameId }])
  await withBusy(t("Membuat file…"), () =>
    writeXlsxFile([
      { data: [header, ...data], sheet: "AKUN LAWAN", columns: CONTRA_COLUMNS.map((c) => ({ width: c.width })), stickyRowsCount: 1 },
      { data: [[{ value: "Nomor akun", fontWeight: "bold" as const }, { value: "Nama akun", fontWeight: "bold" as const }], ...list], sheet: ACCOUNT_SHEET, columns: [{ width: 12 }, { width: 45 }], stickyRowsCount: 1 },
    ]).toFile(fileName)
  )
}

export async function readContra(file: File): Promise<ContraSheet[]> {
  return (await withBusy(t("Membaca file…"), () => readXlsxFile(file))).map((s) => ({ name: s.sheet, cells: s.data as Cell[][] })).filter((s) => s.name !== ACCOUNT_SHEET)
}

/** Columns found from the header row; the template's order when there is none. */
function layout(cells: Cell[][]) {
  const at = cells.slice(0, 5).findIndex((r) => r.some((c) => norm(text(c)) === "akunlawan"))
  if (at < 0) return { start: 0, number: 0, inCol: 4, outCol: 5, contra: 6, id: 8 }
  const head = cells[at].map((c) => norm(text(c)))
  const find = (...names: string[]) => head.findIndex((h) => names.some((n) => h.startsWith(n)))
  return { start: at + 1, number: find("nomorvoucher", "nomor", "voucher"), inCol: find("masuk"), outCol: find("keluar"), contra: head.indexOf("akunlawan"), id: find("idbaris", "id") }
}

/** One preview row per filled "Akun lawan"; rows of other banks, journaled rows and unknown accounts get an error. */
export function buildContra(cells: Cell[][], rows: BankTransaction[], accounts: Account[], bankAccount: string): ContraRow[] {
  const L = layout(cells)
  const byId = new Map(rows.map((r) => [r.id, r]))
  const account = new Map(accounts.map((a) => [a.code, a]))
  const seen = new Map<string, number>()
  const out: ContraRow[] = []
  cells.slice(L.start).forEach((r, i) => {
    const row = L.start + i + 1
    const to = text(r[L.contra])
    if (!to) return
    const id = L.id >= 0 ? text(r[L.id]) : ""
    const number = L.number >= 0 ? text(r[L.number]).toUpperCase() : ""
    const amount = (L.inCol >= 0 ? amountOf(r[L.inCol]) || 0 : 0) - (L.outCol >= 0 ? amountOf(r[L.outCol]) || 0 : 0)
    const base = { row, number, description: "", amount, from: "", to, status: "same" as const }

    let found: BankTransaction | undefined
    if (id) {
      found = byId.get(id)
      if (!found) return out.push({ ...base, error: t("ID baris tidak ada di rekening ini (file dari rekening lain, atau barisnya sudah dihapus).") })
    } else {
      const fits = rows.filter((x) => x.number === number && (!amount || Math.abs(x.amount - amount) < 0.005))
      if (!number) return out.push({ ...base, error: t("ID baris dan nomor voucher kosong.") })
      if (fits.length !== 1)
        return out.push({ ...base, error: fits.length
            ? t(amount ? "{n} baris cocok dengan {number} dan jumlah ini; isi kolom ID baris." : "{n} baris cocok dengan {number}; isi kolom ID baris.", { n: fits.length, number })
            : t(amount ? "Tidak ada baris {number} dengan jumlah ini." : "Tidak ada baris {number}.", { number }) })
      found = fits[0]
    }

    const result: ContraRow = { ...base, id: found.id, number: found.number, description: rowText(found), amount: found.amount, from: found.contra ?? "", status: (found.contra ?? "") === to ? "same" : "change" }
    const a = account.get(to)
    const error = found.journal
      ? t("Sudah dijurnal; batalkan jurnalnya dulu.")
      : found.opening
        ? t("Baris saldo awal tidak dijurnal.")
        : !/^\d{6}$/.test(to)
          ? t("\"{code}\" bukan nomor akun 6 digit.", { code: to })
          : !a
            ? t("Akun {code} tidak ada di Daftar akun.", { code: to })
            : !a.active
              ? t("Akun {code} tidak aktif.", { code: to })
              : to === bankAccount
                ? t("{code} adalah akun bank ini sendiri.", { code: to })
                : seen.has(found.id)
                  ? t("Baris yang sama sudah ada di baris Excel {row}.", { row: seen.get(found.id) })
                  : undefined
    seen.set(found.id, seen.get(found.id) ?? row)
    out.push(error ? { ...result, error } : result)
  })
  return out
}
