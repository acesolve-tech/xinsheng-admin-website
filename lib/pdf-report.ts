import type { CellDef } from "jspdf-autotable"

import type { LabaRugiItem, NeracaItem } from "@/lib/statements"
import { formatReport as money } from "@/lib/utils"

/**
 * PDF exports of Laba rugi and Neraca in the client's report layout (the same rows as on screen and in the
 * CSV export). jsPDF is loaded only when someone exports, so the report pages stay light.
 */

const BRAND: [number, number, number] = [44, 52, 128] // #2C3480
const SOFT: [number, number, number] = [236, 238, 250]

type Header = { title: string; period: string; source?: string }

async function newDoc(orientation: "portrait" | "landscape") {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")])
  const doc = new jsPDF({ orientation, unit: "pt", format: "a4" })
  return { doc, autoTable }
}

/** Title block at the top of the first page; returns the y where the table starts. */
function header(doc: import("jspdf").jsPDF, h: Header) {
  const x = 40
  let y = 44
  doc.setFont("helvetica", "bold").setFontSize(13).text(h.title, x, y)
  y += 16
  doc.setFontSize(10).text(h.period, x, y)
  y += 14
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(90).text("Jumlah dalam Rupiah", x, y)
  if (h.source) {
    y += 12
    doc.text(`Dari: ${h.source}`, x, y)
  }
  doc.setTextColor(0)
  return y + 14
}

/** Page numbers and the export date on every page. */
function footer(doc: import("jspdf").jsPDF) {
  const pages = doc.getNumberOfPages()
  const w = doc.internal.pageSize.getWidth()
  const h = doc.internal.pageSize.getHeight()
  const printed = new Date().toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(120)
    doc.text(`Dicetak ${printed}`, 40, h - 20)
    doc.text(`Halaman ${p} dari ${pages}`, w - 40, h - 20, { align: "right" })
  }
  doc.setTextColor(0)
}

/** LAPORAN LABA RUGI: one row per LR line, block totals, Laba kotor and Laba (rugi) sebelum pajak. */
export async function downloadLabaRugiPdf(fileName: string, h: Header, periods: string[], items: LabaRugiItem[]) {
  const { doc, autoTable } = await newDoc("portrait")
  const startY = header(doc, h)
  const body: CellDef[][] = items.map((i) => {
    if (i.kind === "heading") return [{ content: i.label.toUpperCase(), colSpan: periods.length + 1, styles: { fontStyle: "bold", textColor: BRAND, cellPadding: { top: 8, bottom: 2, left: 4, right: 4 } } }]
    const strong = i.kind !== "item"
    const styles = strong ? { fontStyle: "bold" as const, fillColor: i.kind === "result" ? SOFT : undefined } : {}
    return [
      { content: i.kind === "item" ? i.label : i.label.toUpperCase(), styles: { ...styles, cellPadding: { top: 3, bottom: 3, left: i.kind === "item" ? 16 : 4, right: 4 } } },
      ...i.values.map((v) => ({ content: money(v), styles: { ...styles, halign: "right" as const } })),
    ]
  })
  autoTable(doc, {
    startY,
    margin: { left: 40, right: 40, bottom: 40 },
    head: [["Keterangan", ...periods.map((p): CellDef => ({ content: p, styles: { halign: "right" } }))]],
    body,
    theme: "plain",
    styles: { font: "helvetica", fontSize: 9, cellPadding: 3, lineColor: [220, 222, 232] },
    headStyles: { fontStyle: "bold", fillColor: SOFT, textColor: BRAND },
    columnStyles: Object.fromEntries(periods.map((_, k) => [k + 1, { halign: "right", cellWidth: 110 }])),
    bodyStyles: { lineWidth: { bottom: 0.3 } },
  })
  footer(doc)
  doc.save(fileName)
}

/** NERACA: Aktiva on the left, Passiva on the right, totals at the bottom (same layout as the CSV export). */
export async function downloadNeracaPdf(fileName: string, h: Header, left: NeracaItem[], right: NeracaItem[], totals: { assets: number; passiva: number }) {
  const { doc, autoTable } = await newDoc("landscape")
  const startY = header(doc, h)
  const cells = (i?: NeracaItem): CellDef[] => {
    if (!i) return [{ content: "" }, { content: "" }]
    if (i.kind === "heading") return [{ content: `${i.label.toUpperCase()} :`, colSpan: 2, styles: { fontStyle: "bold", textColor: BRAND, cellPadding: { top: 8, bottom: 2, left: 4, right: 4 } } }]
    const strong = i.kind !== "item"
    const styles = strong ? { fontStyle: "bold" as const } : {}
    return [
      { content: strong ? i.label.toUpperCase() : i.label, styles: { ...styles, cellPadding: { top: 3, bottom: 3, left: strong ? 4 : 16, right: 4 } } },
      { content: money(i.value), styles: { ...styles, halign: "right" } },
    ]
  }
  const n = Math.max(left.length, right.length)
  const body: CellDef[][] = []
  for (let k = 0; k < n; k++) body.push([...cells(left[k]), { content: "" }, ...cells(right[k])])
  const total = (label: string, value: number): CellDef[] => [
    { content: label, styles: { fontStyle: "bold", fillColor: SOFT, textColor: BRAND } },
    { content: money(value), styles: { fontStyle: "bold", halign: "right", fillColor: SOFT, textColor: BRAND } },
  ]
  body.push([...total("TOTAL AKTIVA", totals.assets), { content: "" }, ...total("TOTAL PASSIVA", totals.passiva)])
  autoTable(doc, {
    startY,
    margin: { left: 40, right: 40, bottom: 40 },
    head: [[{ content: "Aktiva", colSpan: 2 }, "", { content: "Passiva", colSpan: 2 }]],
    body,
    theme: "plain",
    styles: { font: "helvetica", fontSize: 9, cellPadding: 3 },
    headStyles: { fontStyle: "bold", fillColor: SOFT, textColor: BRAND },
    columnStyles: { 1: { halign: "right", cellWidth: 110 }, 2: { cellWidth: 24 }, 4: { halign: "right", cellWidth: 110 } },
  })
  footer(doc)
  doc.save(fileName)
}
