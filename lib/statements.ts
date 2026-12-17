import { guessType, type Account, type AccountType } from "@/lib/accounts"
import { round2 } from "@/lib/bank-book"
import type { Journal } from "@/lib/journal"
import { isPnl, netByAccount } from "@/lib/ledger"
import { t } from "@/lib/i18n"
import type { ReportLine } from "@/lib/report-lines"

/**
 * Neraca and Laba rugi from the ledger. Accounts roll up into their report line (Baris laporan, NR../LR..);
 * an account without one is shown on its own, marked, so nothing is left out. Both follow the client's
 * sheets (NERACA, LAPORAN LABA RUGI); their blocks come from the NR / LR number.
 */

const bsSection = (line: string | undefined, type: AccountType | null) => {
  const n = line?.startsWith("NR") ? Number(line.slice(2)) : NaN
  if (!Number.isNaN(n)) return n < 20 ? "current" : n < 50 ? "fixed" : n < 56 ? "short" : n < 60 ? "long" : "equity"
  return type === "liability" ? "short" : type === "equity" ? "equity" : "current"
}

const typeOf = (a: Account) => a.type ?? guessType(a.code)

/**
 * A row's label on screen: the fixed headings / totals / worked-out rows are translated (lib/i18n); report
 * line and account names are data and stay as typed. CSV and PDF exports use `label` (Indonesian) as is.
 */
export const shownLabel = (i: Pick<LabaRugiItem | NeracaItem, "kind" | "key" | "label">) =>
  i.kind !== "item" || i.key === "prior" || i.key === "current" ? t(i.label) : i.label

/** One row of the LAPORAN LABA RUGI layout, one value per period. */
export type LabaRugiItem = {
  key: string
  label: string
  values: number[]
  /** `result` = Laba kotor / Laba (rugi) sebelum pajak. */
  kind: "heading" | "item" | "subtotal" | "result"
  /** Report line codes of an item (lines with the same name show as one, e.g. LR01–LR05 Penjualan). */
  lines: string[]
  accounts: string[]
  /** An account without an LR line, shown on its own. */
  missing?: boolean
}

type LrBlock = { key: string; heading: string; total: string; from: number; to: number; sign: 1 | -1; types: (AccountType | null)[] }

/**
 * Blocks of the client's LAPORAN LABA RUGI by LR number. Pendapatan is shown credit-positive, everything
 * else cost-positive (so in Penghasilan / beban lain-lain an income shows in brackets, like the sheet).
 * Accounts without an LR line go to the block of their type.
 */
const LR_BLOCKS: LrBlock[] = [
  { key: "revenue", heading: "Pendapatan", total: "Jumlah pendapatan", from: 0, to: 6, sign: -1, types: ["revenue"] },
  { key: "cogs", heading: "Harga pokok penjualan", total: "Jumlah harga pokok penjualan", from: 6, to: 12, sign: 1, types: ["production"] },
  { key: "selling", heading: "Beban penjualan", total: "Jumlah beban penjualan", from: 12, to: 30, sign: 1, types: [] },
  { key: "admin", heading: "Beban administrasi dan umum", total: "Jumlah beban administrasi dan umum", from: 30, to: 70, sign: 1, types: ["expense"] },
  { key: "other", heading: "Penghasilan / beban lain-lain", total: "Jumlah (penghasilan) beban lain-lain", from: 70, to: Infinity, sign: 1, types: ["otherIncome", "otherExpense", null] },
]

/**
 * Laba rugi in the client's LAPORAN LABA RUGI format for several periods at once (each [from, to)): every
 * active LR line (zero ones too), a total per block, Laba kotor after HPP and Laba (rugi) sebelum pajak.
 */
export function labaRugi(journals: Journal[], accounts: Account[], lines: ReportLine[], periods: { from: string; to: string }[]) {
  const nets = periods.map((p) => netByAccount(journals, p.from, p.to))
  const zero = () => periods.map(() => 0)
  const add = (x: number[], y: number[]) => x.map((v, i) => round2(v + y[i]))
  const lrLines = new Map(lines.filter((l) => l.code.startsWith("LR")).map((l) => [l.code, l]))
  const blockOfLine = (code: string) => LR_BLOCKS.find((b) => Number(code.slice(2)) >= b.from && Number(code.slice(2)) < b.to)!

  const byLine = new Map<string, { values: number[]; accounts: string[] }>()
  const missing: (LabaRugiItem & { block: string })[] = []
  for (const a of accounts.filter(isPnl)) {
    const raw = nets.map((n) => n.get(a.code) ?? 0)
    const line = a.reportLine?.trim().toUpperCase()
    if (line?.startsWith("LR")) {
      const g = byLine.get(line) ?? { values: zero(), accounts: [] }
      g.values = add(g.values, raw)
      if (raw.some(Boolean) || a.active) g.accounts.push(a.code)
      byLine.set(line, g)
    } else if (raw.some(Boolean)) {
      const block = LR_BLOCKS.find((b) => b.types.includes(typeOf(a))) ?? LR_BLOCKS[LR_BLOCKS.length - 1]
      const values = raw.map((v) => round2(block.sign * v))
      missing.push({ key: `acc:${a.code}`, label: `${a.code} ${a.nameId}`, values, kind: "item", lines: [], accounts: [a.code], missing: true, block: block.key })
    }
  }
  const codes = [...new Set([...lrLines.keys(), ...byLine.keys()])]
    .filter((c) => lrLines.get(c)?.active !== false || byLine.get(c)?.values.some(Boolean))
    .sort((x, y) => x.localeCompare(y, undefined, { numeric: true }))

  const items: LabaRugiItem[] = []
  const totals: Record<string, number[]> = {}
  for (const b of LR_BLOCKS) {
    items.push({ key: `h:${b.key}`, label: b.heading, values: zero(), kind: "heading", lines: [], accounts: [] })
    // Lines with the same name (LR01–LR05 Penjualan) show as one row.
    const rows = new Map<string, LabaRugiItem>()
    for (const c of codes.filter((c) => blockOfLine(c) === b)) {
      const name = lrLines.get(c)?.name || c
      const g = byLine.get(c)
      const row = rows.get(name.toLowerCase()) ?? { key: c, label: name, values: zero(), kind: "item" as const, lines: [], accounts: [] }
      row.lines.push(c)
      row.accounts.push(...(g?.accounts ?? []))
      row.values = add(row.values, (g?.values ?? zero()).map((v) => round2(b.sign * v)))
      rows.set(name.toLowerCase(), row)
    }
    const own = [...rows.values(), ...missing.filter((m) => m.block === b.key)]
    totals[b.key] = own.reduce((s, i) => add(s, i.values), zero())
    items.push(...own, { key: `t:${b.key}`, label: b.total, values: totals[b.key], kind: "subtotal", lines: [], accounts: [] })
    if (b.key === "cogs") {
      totals.gross = totals.revenue.map((v, i) => round2(v - totals.cogs[i]))
      items.push({ key: "gross", label: "Laba kotor", values: totals.gross, kind: "result", lines: [], accounts: [] })
    }
  }
  const net = totals.gross.map((v, i) => round2(v - totals.selling[i] - totals.admin[i] - totals.other[i]))
  items.push({ key: "net", label: "Laba (rugi) sebelum pajak", values: net, kind: "result", lines: [], accounts: [] })
  return { items, net, missing: missing.length }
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
