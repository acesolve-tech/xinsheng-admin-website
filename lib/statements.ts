import { guessType, type Account, type AccountType } from "@/lib/accounts"
import { round2 } from "@/lib/bank-book"
import type { Journal } from "@/lib/journal"
import { isPnl, netByAccount } from "@/lib/ledger"
import type { ReportLine } from "@/lib/report-lines"

/**
 * Neraca and Laba rugi from the ledger. Accounts roll up into their report line (Baris laporan, NR../LR..);
 * an account without one is shown on its own, marked, so nothing is left out. Neraca sections come from
 * the NR number (01–19 current assets, 20–49 fixed assets, 50–55 short-term liabilities, 56–59 long-term,
 * 60+ equity); Laba rugi sections from the account type.
 */

export type StatementRow = {
  key: string
  label: string
  /** Report line code, when the row is one. */
  line?: string
  accounts: string[]
  /** One value per period. */
  values: number[]
  /** An account without a report line. */
  missing?: boolean
  /** Worked out (retained / current earnings), not an account balance. */
  computed?: boolean
}

export type StatementSection = { key: string; label: string; rows: StatementRow[]; totals: number[] }

const bsSection = (line: string | undefined, type: AccountType | null) => {
  const n = line?.startsWith("NR") ? Number(line.slice(2)) : NaN
  if (!Number.isNaN(n)) return n < 20 ? "current" : n < 50 ? "fixed" : n < 56 ? "short" : n < 60 ? "long" : "equity"
  return type === "liability" ? "short" : type === "equity" ? "equity" : "current"
}

const typeOf = (a: Account) => a.type ?? guessType(a.code)

/** Rows of accounts grouped by report line, one value per period (`nets`), shown with `sign`. */
function rowsOf(accounts: Account[], nets: Map<string, number>[], lineName: Map<string, string>, sign: number): StatementRow[] {
  const groups = new Map<string, StatementRow>()
  for (const a of accounts) {
    const values = nets.map((n) => round2(sign * (n.get(a.code) ?? 0)))
    if (values.every((v) => !v)) continue
    const line = a.reportLine?.trim().toUpperCase()
    const key = line || `acc:${a.code}`
    const row = groups.get(key) ?? {
      key,
      label: line ? (lineName.get(line) ?? line) : `${a.code} ${a.nameId}`,
      line: line || undefined,
      accounts: [],
      values: nets.map(() => 0),
      missing: !line,
    }
    row.accounts.push(a.code)
    row.values = row.values.map((v, i) => round2(v + values[i]))
    groups.set(key, row)
  }
  return [...groups.values()].sort((x, y) => (x.line ?? `~${x.accounts[0]}`).localeCompare(y.line ?? `~${y.accounts[0]}`, undefined, { numeric: true }))
}

const total = (rows: StatementRow[], periods: number) => Array.from({ length: periods }, (_, i) => round2(rows.reduce((s, r) => s + r.values[i], 0)))

const PNL_SECTIONS: { key: string; label: string; types: (AccountType | null)[]; sign: 1 | -1 }[] = [
  { key: "revenue", label: "Pendapatan", types: ["revenue"], sign: -1 },
  { key: "production", label: "Harga pokok penjualan & biaya produksi", types: ["production"], sign: 1 },
  { key: "expense", label: "Beban usaha", types: ["expense"], sign: 1 },
  { key: "otherIncome", label: "Pendapatan lain-lain", types: ["otherIncome"], sign: -1 },
  { key: "otherExpense", label: "Beban lain-lain", types: ["otherExpense", null], sign: 1 },
]

/** Laba rugi for several periods at once, each [from, to). */
export function profitLoss(journals: Journal[], accounts: Account[], lines: ReportLine[], periods: { from: string; to: string }[]) {
  const lineName = new Map(lines.map((l) => [l.code, l.name]))
  const nets = periods.map((p) => netByAccount(journals, p.from, p.to))
  const pnl = accounts.filter(isPnl)
  const sections: StatementSection[] = PNL_SECTIONS.map((s) => {
    const rows = rowsOf(pnl.filter((a) => s.types.includes(typeOf(a))), nets, lineName, s.sign)
    return { key: s.key, label: s.label, rows, totals: total(rows, periods.length) }
  })
  const t = (key: string) => sections.find((s) => s.key === key)!.totals
  const each = (f: (i: number) => number) => periods.map((_, i) => round2(f(i)))
  const gross = each((i) => t("revenue")[i] - t("production")[i])
  const operating = each((i) => gross[i] - t("expense")[i])
  const net = each((i) => operating[i] + t("otherIncome")[i] - t("otherExpense")[i])
  return { sections, gross, operating, net }
}

/** One row of the NERACA layout (the client's two-column sheet). */
export type NeracaItem = {
  key: string
  label: string
  value: number
  kind: "heading" | "item" | "subtotal" | "total"
  /** Report line code of an item. */
  line?: string
  accounts: string[]
  /** An account without a report line, shown on its own. */
  missing?: boolean
  /** Holds worked-out earnings (Laba ditahan / Laba (rugi) tahun berjalan). */
  computed?: boolean
}

/**
 * Blocks of the NERACA sheet by NR number: Aktiva (left) = lancar 01–19, tetap 20–49 (20–27 summed as
 * "Jumlah aset" before accumulated depreciation and the rest); Passiva (right) = hutang lancar 50–55,
 * hutang tidak lancar 56–59, modal 60+.
 */
const NERACA_BLOCKS = [
  { side: "left", key: "current", heading: "Aktiva lancar", total: "Jumlah aktiva lancar", from: 0, to: 20 },
  { side: "left", key: "fixed", heading: "Aktiva tetap", total: "Jumlah aktiva tetap", from: 20, to: 50, gross: 28 },
  { side: "right", key: "short", heading: "Hutang lancar", total: "Jumlah hutang lancar", from: 50, to: 56 },
  { side: "right", key: "long", heading: "Hutang tidak lancar", total: "Jumlah hutang tidak lancar", from: 56, to: 60 },
  { side: "right", key: "equity", heading: "Modal", total: "Jumlah modal", from: 60, to: Infinity },
] as const

const RETAINED_LINE = "NR62"
const CURRENT_EARNINGS_LINE = "NR64"

/**
 * Neraca in the client's NERACA format at the end of the day before `to`: every active NR line (zero ones
 * too), the same subtotals as the sheet, worked-out earnings put on Laba ditahan (NR62) and Laba (rugi)
 * tahun berjalan (NR64). Accounts without a report line are listed on their own in their likely block.
 */
export function neraca(journals: Journal[], accounts: Account[], lines: ReportLine[], to: string) {
  const net = netByAccount(journals, "", to)
  const yearStart = `${to.slice(0, 4)}-01-01` < to ? `${to.slice(0, 4)}-01-01` : `${Number(to.slice(0, 4)) - 1}-01-01`
  const before = netByAccount(journals, "", yearStart)
  const pnl = accounts.filter(isPnl)
  const sumPnl = (n: Map<string, number>) => round2(-pnl.reduce((s, a) => s + (n.get(a.code) ?? 0), 0))
  const prior = sumPnl(before)
  const current = round2(sumPnl(net) - prior)

  const nrLines = new Map(lines.filter((l) => l.code.startsWith("NR")).map((l) => [l.code, l]))
  const byLine = new Map<string, { value: number; accounts: string[] }>()
  const missing: (NeracaItem & { block: string })[] = []
  for (const a of accounts) {
    if (isPnl(a)) continue
    const value = net.get(a.code) ?? 0
    const line = a.reportLine?.trim().toUpperCase()
    if (line?.startsWith("NR")) {
      const g = byLine.get(line) ?? { value: 0, accounts: [] }
      g.value = round2(g.value + value)
      if (value || a.active) g.accounts.push(a.code)
      byLine.set(line, g)
    } else if (value) {
      const block = bsSection(line, typeOf(a))
      const side = NERACA_BLOCKS.find((b) => b.key === block)!.side
      missing.push({ key: `acc:${a.code}`, label: `${a.code} ${a.nameId}`, value: side === "left" ? value : -value, kind: "item", accounts: [a.code], missing: true, block })
    }
  }
  const codes = [...new Set([...nrLines.keys(), ...byLine.keys()])]
    .filter((c) => nrLines.get(c)?.active !== false || byLine.get(c)?.value)
    .sort((x, y) => x.localeCompare(y, undefined, { numeric: true }))

  const side = (which: "left" | "right") => {
    const items: NeracaItem[] = []
    let sum = 0
    for (const b of NERACA_BLOCKS.filter((x) => x.side === which)) {
      items.push({ key: `h:${b.key}`, label: b.heading, value: 0, kind: "heading", accounts: [] })
      const sign = which === "left" ? 1 : -1
      const lineItems = codes
        .filter((c) => Number(c.slice(2)) >= b.from && Number(c.slice(2)) < b.to)
        .map((c): NeracaItem => {
          const g = byLine.get(c)
          let value = round2(sign * (g?.value ?? 0))
          const computed = (c === RETAINED_LINE && !!prior) || c === CURRENT_EARNINGS_LINE
          if (c === RETAINED_LINE) value = round2(value + prior)
          if (c === CURRENT_EARNINGS_LINE) value = round2(value + current)
          return { key: c, label: nrLines.get(c)?.name ?? c, value, kind: "item", line: c, accounts: g?.accounts ?? [], computed }
        })
      if (b.key === "equity") {
        if (prior && !codes.includes(RETAINED_LINE)) lineItems.push({ key: "prior", label: "Laba ditahan", value: prior, kind: "item", accounts: [], computed: true })
        if (!codes.includes(CURRENT_EARNINGS_LINE)) lineItems.push({ key: "current", label: "Laba (rugi) tahun berjalan", value: current, kind: "item", accounts: [], computed: true })
      }
      const own = missing.filter((m) => m.block === b.key)
      let total = 0
      if ("gross" in b) {
        const gross = [...lineItems.filter((i) => Number(i.line!.slice(2)) < b.gross), ...own]
        const rest = lineItems.filter((i) => Number(i.line!.slice(2)) >= b.gross)
        const grossSum = round2(gross.reduce((s, i) => s + i.value, 0))
        items.push(...gross, { key: `g:${b.key}`, label: "Jumlah aset", value: grossSum, kind: "subtotal", accounts: [] }, ...rest)
        total = round2(grossSum + rest.reduce((s, i) => s + i.value, 0))
      } else {
        items.push(...lineItems, ...own)
        total = round2([...lineItems, ...own].reduce((s, i) => s + i.value, 0))
      }
      items.push({ key: `t:${b.key}`, label: b.total, value: total, kind: "subtotal", accounts: [] })
      sum = round2(sum + total)
    }
    return { items, sum }
  }
  const left = side("left")
  const right = side("right")
  return {
    left: left.items,
    right: right.items,
    assets: left.sum,
    passiva: right.sum,
    difference: round2(left.sum - right.sum),
    missing: missing.length,
  }
}
