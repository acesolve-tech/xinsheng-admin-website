"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { BoxesIcon, DownloadIcon, LayersIcon, PackageIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { MonthPicker, shiftMonth } from "@/components/month-picker"
import { SimpleSelect } from "@/components/simple-select"
import { TabBar } from "@/components/tab-bar"
import { Button } from "@/components/ui/button"
import { useCollection } from "@/hooks/use-collection"
import { DEPARTMENTS, departmentLabel, type Department } from "@/lib/departments"
import { EXTRUDER_ISSUES } from "@/lib/extruder"
import { FINISHED_KINDS, FINISHED_MOVEMENTS, PACKING_DEPARTMENT, PRODUCTS, productLabel, type FinishedKind, type FinishedMovement, type Product } from "@/lib/finished-goods"
import { INVENTORY_ITEMS, INVENTORY_MOVEMENTS, MOVEMENT_KINDS, movementKindLabel, round3, type InventoryItem, type InventoryMovement } from "@/lib/inventory"
import { PROCESS_RUNS } from "@/lib/processing"
import { SHIFT_OPTIONS, exportRows, monthRange } from "@/lib/production"
import { CLOTH_GRADES, LAMINASI_ISSUES, LOOM_DEPARTMENT, ROLLS, type ClothGrade, type Roll } from "@/lib/rolls"
import { TRUCKS } from "@/lib/truck"
import { formatDay, formatNumber, today } from "@/lib/utils"
import { dateLocale, t } from "@/lib/i18n"

/** Save time in the UI language's date format (Excel exports pass "id-ID"). */
const savedTime = (iso?: string, locale = dateLocale()) =>
  iso ? new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(new Date(iso)) : ""

const STOCK_TYPES = [
  { value: "raw", label: "Bahan baku", icon: PackageIcon },
  { value: "loom", label: "Kain loom", icon: LayersIcon },
  { value: "finished", label: "Barang jadi", icon: BoxesIcon },
] as const
type StockType = (typeof STOCK_TYPES)[number]["value"]

/** Page that opens a movement's document, searched by its number. */
const RAW_DOC_PAGE: Record<string, string> = {
  [TRUCKS]: "/inventory?tab=truk&q=",
  [PROCESS_RUNS]: "/inventory?tab=cuci&q=",
  [EXTRUDER_ISSUES]: "/extruder?q=",
  [LAMINASI_ISSUES]: "/laminasi?q=",
}

function DocLink({ href, number }: { href?: string; number?: string }) {
  if (!number) return null
  return href ? (
    <Link className="whitespace-nowrap underline underline-offset-4" href={href + encodeURIComponent(number)}>
      {number}
    </Link>
  ) : (
    <span className="whitespace-nowrap">{number}</span>
  )
}

function By({ email, at }: { email?: string | null; at?: string }) {
  return (
    <div className="text-xs">
      <div>{email}</div>
      <div className="text-muted-foreground">{savedTime(at)}</div>
    </div>
  )
}

export default function InventoryMovementsPage() {
  // Search params need a Suspense boundary with cacheComponents.
  return (
    <Suspense>
      <History />
    </Suspense>
  )
}

/** Every stock movement of the three stocks: Bahan baku (?item= = one item's stock card), Kain loom, Barang jadi. */
function History() {
  const router = useRouter()
  const params = useSearchParams()
  const type = (STOCK_TYPES.find((x) => x.value === params.get("type"))?.value ?? "raw") as StockType
  const [month, setMonth] = useState(() => today().slice(0, 7))
  return (
    <div className="flex flex-col gap-4">
      <TabBar tabs={STOCK_TYPES.map((x) => ({ ...x, label: t(x.label) }))} value={type} onChange={(v) => router.replace(v === "raw" ? "/inventory-movements" : `/inventory-movements?type=${v}`)} />
      {type === "loom" ? <LoomHistory month={month} setMonth={setMonth} /> : type === "finished" ? <FinishedHistory month={month} setMonth={setMonth} /> : <RawHistory month={month} setMonth={setMonth} itemId={params.get("item") ?? ""} />}
      <p className="text-xs text-muted-foreground">
        {t("Pergerakan tidak bisa diubah atau dihapus. Kalau salah input, catat pergerakan kebalikannya (koreksi) dengan keterangan. Setiap perubahan juga tercatat di Riwayat perubahan.")}
      </p>
    </div>
  )
}

type MonthProps = { month: string; setMonth: (m: string) => void }

type RawRow = InventoryMovement & { balance?: number; total?: string }

function RawHistory({ month, setMonth, itemId }: MonthProps & { itemId: string }) {
  const router = useRouter()
  const items = useCollection<InventoryItem>(INVENTORY_ITEMS, { orderBy: "name" })
  const departments = useCollection<Department>(DEPARTMENTS, { orderBy: "code" })
  const [kind, setKind] = useState("")
  const [department, setDepartment] = useState("")
  const [shift, setShift] = useState("")
  const item = items.data.find((i) => i.id === itemId)
  const from = `${month}-01`
  const to = `${shiftMonth(month, 1)}-01`
  const moves = useCollection<InventoryMovement>(INVENTORY_MOVEMENTS, {
    where: itemId ? [["item", "==", itemId]] : [["date", ">=", from], ["date", "<", to]],
    skip: !month,
  })

  const kindOf = (m: InventoryMovement) => m.kind ?? (m.source ? "journal" : "manual")
  const filtered = (m: InventoryMovement) => (!kind || kindOf(m) === kind) && (!department || (m.department ?? "") === department) && (!shift || m.shift === shift)
  const sorted = [...moves.data].sort((a, b) => a.date.localeCompare(b.date) || a.savedAt.localeCompare(b.savedAt))
  const inMonth = sorted.filter((m) => m.date >= from && m.date < to)
  const shown = inMonth.filter(filtered)
  const opening = round3(sorted.filter((m) => m.date < from).reduce((s, m) => s + m.in - m.out, 0))
  const totalIn = round3(shown.reduce((s, m) => s + m.in, 0))
  const totalOut = round3(shown.reduce((s, m) => s + m.out, 0))
  const filtering = !!(kind || department || shift)

  // One item without filters: running balance between "Saldo awal" and "Saldo akhir" rows.
  let rows: RawRow[] = shown
  if (itemId && !filtering) {
    let balance = opening
    rows = inMonth.map((m) => ({ ...m, balance: (balance = round3(balance + m.in - m.out)) }))
    const total = (label: string, balance: number) => ({ ...({} as InventoryMovement), id: label, total: label, balance })
    rows = [total(t("Saldo awal"), opening), ...rows, total(t("Saldo akhir"), round3(opening + totalIn - totalOut))]
  }

  const unit = (m: RawRow) => item?.unit ?? m.unit
  const departmentName = new Map(departments.data.map((d) => [d.code, departmentLabel(d)]))
  const columns: Column<RawRow>[] = [
    { header: t("Tanggal"), cell: (m) => (m.total ? <span className="font-medium">{m.total}</span> : formatDay(m.date)) },
    ...(itemId
      ? []
      : [
          {
            header: t("Bahan baku"),
            cell: (m: RawRow) => (
              <span className="font-medium">
                {m.itemCode && <span className="text-muted-foreground">{m.itemCode} · </span>}
                {m.itemName}
              </span>
            ),
          },
        ]),
    { header: t("Jenis"), cell: (m) => !m.total && t(movementKindLabel(m)) },
    {
      header: t("Dokumen"),
      cell: (m) => (m.ref ? <DocLink href={RAW_DOC_PAGE[m.ref.path]} number={m.ref.number} /> : m.source ? <DocLink number={m.source.number} /> : null),
    },
    {
      header: t("Dept. / shift"),
      cell: (m) => [m.department && (departmentName.get(m.department) ?? m.department), m.shift && t("Shift {s}", { s: m.shift })].filter(Boolean).join(" · "),
      className: "hidden lg:table-cell",
    },
    { header: t("Masuk"), cell: (m) => (m.in ? `${formatNumber(m.in)} ${unit(m)}` : ""), className: "text-right tabular-nums text-success whitespace-nowrap" },
    { header: t("Keluar"), cell: (m) => (m.out ? `${formatNumber(m.out)} ${unit(m)}` : ""), className: "text-right tabular-nums whitespace-nowrap" },
    ...(itemId && !filtering
      ? [{ header: t("Saldo"), cell: (m: RawRow) => `${formatNumber(m.balance)} ${unit(m)}`, className: "text-right font-medium tabular-nums whitespace-nowrap" }]
      : [{ header: t("Stok setelahnya"), cell: (m: RawRow) => `${formatNumber(m.stockAfter)} ${unit(m)}`, className: "hidden text-right tabular-nums whitespace-nowrap text-muted-foreground sm:table-cell" }]),
    { header: t("Keterangan"), cell: (m) => <span className="whitespace-normal">{m.note}</span>, className: "hidden md:table-cell" },
    { header: t("Dicatat oleh"), cell: (m) => !m.total && <By email={m.by?.email} at={m.savedAt} />, className: "hidden md:table-cell" },
  ]

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-72">
          <SimpleSelect
            id="item"
            value={itemId}
            onChange={(id) => router.replace(id ? `/inventory-movements?item=${id}` : "/inventory-movements")}
            options={[{ value: "", label: t("Semua bahan baku") }, ...items.data.map((i) => ({ value: i.id, label: `${i.code ? `${i.code} · ` : ""}${i.name} (${i.unit})` }))]}
            placeholder={t("Semua bahan baku")}
          />
        </div>
        <MonthPicker month={month} onChange={setMonth} />
        <div className="w-full sm:w-44">
          <SimpleSelect
            id="kind"
            value={kind}
            onChange={setKind}
            options={[{ value: "", label: t("Semua jenis") }, ...Object.entries(MOVEMENT_KINDS).map(([value, label]) => ({ value, label: t(label) })), { value: "manual", label: t("Koreksi / manual") }, { value: "journal", label: t("Jurnal") }]}
            placeholder={t("Semua jenis")}
          />
        </div>
        <div className="w-full sm:w-44">
          <SimpleSelect id="dept" value={department} onChange={setDepartment} options={[{ value: "", label: t("Semua departemen") }, ...departments.data.map((d) => ({ value: d.code, label: departmentLabel(d) }))]} placeholder={t("Semua departemen")} />
        </div>
        <div className="w-full sm:w-32">
          <SimpleSelect id="shift" value={shift} onChange={setShift} options={[{ value: "", label: t("Semua shift") }, ...SHIFT_OPTIONS]} placeholder={t("Semua shift")} />
        </div>
        <span className="text-sm text-muted-foreground">
          {t("{n} pergerakan", { n: shown.length })}
          {item && (
            <>
              {" "}
              · {t("masuk")} <strong className="text-success">{formatNumber(totalIn)}</strong> · {t("keluar")} <strong>{formatNumber(totalOut)}</strong> {item.unit} · {t("stok sekarang")}{" "}
              <strong>
                {formatNumber(item.stock)} {item.unit}
              </strong>
            </>
          )}
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!shown.length}
          onClick={() =>
            exportRows(`Riwayat_bahan_baku_${month}.xlsx`, "BAHAN BAKU", [
              { header: "Tanggal", value: (m: InventoryMovement) => m.date, width: 12 },
              { header: "Kode", value: (m) => m.itemCode },
              { header: "Bahan baku", value: (m) => m.itemName, width: 28 },
              { header: "Jenis", value: (m) => movementKindLabel(m) },
              { header: "Dokumen", value: (m) => m.ref?.number ?? m.source?.number, width: 16 },
              { header: "Departemen", value: (m) => m.department },
              { header: "Shift", value: (m) => m.shift, width: 8 },
              { header: "Masuk", value: (m) => m.in || null },
              { header: "Keluar", value: (m) => m.out || null },
              { header: "Satuan", value: (m) => m.unit, width: 8 },
              { header: "Stok setelahnya", value: (m) => m.stockAfter },
              { header: "Keterangan", value: (m) => m.note, width: 30 },
              { header: "Dicatat oleh", value: (m) => m.by?.email, width: 26 },
              { header: "Waktu", value: (m) => savedTime(m.savedAt, "id-ID"), width: 16 },
            ], shown).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          {t("Unduh Excel")}
        </Button>
      </div>
      <DataTable
        columns={columns}
        {...moves}
        data={rows}
        empty={t("Belum ada pergerakan stok bulan ini.")}
        rowClassName={(m) => (m.total ? "bg-brand-soft/60 font-medium text-brand" : undefined)}
      />
    </>
  )
}

/** Kain loom: a roll comes in when it comes off the loom (department Loom), and goes out when Laminasi takes it. */
type LoomEvent = { id: string; date: string; kind: "in" | "out"; roll: Roll; number: string; at?: string; email?: string | null }

function LoomHistory({ month, setMonth }: MonthProps) {
  const [from, to] = monthRange(month)
  const made = useCollection<Roll>(ROLLS, { where: [["date", ">=", from], ["date", "<", to]] })
  const taken = useCollection<Roll>(ROLLS, { where: [["issueDate", ">=", from], ["issueDate", "<", to]] })
  const grades = useCollection<ClothGrade>(CLOTH_GRADES, { orderBy: "code" })
  const departments = useCollection<Department>(DEPARTMENTS, { orderBy: "code" })
  const loomDepartment = departments.data.find((d) => d.code === LOOM_DEPARTMENT)
  const [kind, setKind] = useState("")
  const [grade, setGrade] = useState("")
  const gradeName = (code: string) => grades.data.find((g) => g.code === code)?.name || code

  const events: LoomEvent[] = [
    ...made.data.filter((r) => r.status !== "cancelled").map((r) => ({ id: `in-${r.id}`, date: r.date, kind: "in" as const, roll: r, number: `#${r.number}`, at: r.savedAt, email: r.by?.email })),
    ...taken.data.filter((r) => r.status === "issued").map((r) => ({ id: `out-${r.id}`, date: r.issueDate, kind: "out" as const, roll: r, number: r.issueNumber ?? "" })),
  ]
  const shown = events.filter((e) => (!kind || e.kind === kind) && (!grade || e.roll.grade === grade)).sort((a, b) => b.date.localeCompare(a.date) || b.roll.number - a.roll.number)
  const sum = (k: "in" | "out") => shown.filter((e) => e.kind === k)

  const columns: Column<LoomEvent>[] = [
    { header: t("Tanggal"), cell: (e) => formatDay(e.date) },
    { header: t("Jenis"), cell: (e) => (e.kind === "in" ? t("Roll loom") : t("Laminasi")) },
    { header: t("Roll"), cell: (e) => <span className="font-medium">#{e.roll.number}</span> },
    { header: t("Grade"), cell: (e) => gradeName(e.roll.grade) },
    { header: t("Mesin"), cell: (e) => e.roll.machine, className: "hidden sm:table-cell" },
    { header: t("Dept."), cell: (e) => (e.kind === "in" ? (loomDepartment ? departmentLabel(loomDepartment) : LOOM_DEPARTMENT) : t("Laminasi")), className: "hidden lg:table-cell" },
    { header: t("Masuk"), cell: (e) => e.kind === "in" && `${formatNumber(e.roll.kg)} kg · ${formatNumber(e.roll.metres)} m`, className: "text-right tabular-nums text-success whitespace-nowrap" },
    { header: t("Keluar"), cell: (e) => e.kind === "out" && `${formatNumber(e.roll.kg)} kg · ${formatNumber(e.roll.metres)} m`, className: "text-right tabular-nums whitespace-nowrap" },
    { header: t("Dokumen"), cell: (e) => (e.kind === "in" ? <DocLink href="/loom?q=" number={String(e.roll.number)} /> : <DocLink href="/laminasi?q=" number={e.number} />) },
    { header: t("Dicatat oleh"), cell: (e) => <By email={e.email} at={e.at} />, className: "hidden md:table-cell" },
  ]

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <div className="w-full sm:w-40">
          <SimpleSelect
            id="lkind"
            value={kind}
            onChange={setKind}
            options={[
              { value: "", label: t("Semua jenis") },
              { value: "in", label: t("Roll loom (masuk)") },
              { value: "out", label: t("Laminasi (keluar)") },
            ]}
            placeholder={t("Semua jenis")}
          />
        </div>
        <div className="w-full sm:w-40">
          <SimpleSelect id="lgrade" value={grade} onChange={setGrade} options={[{ value: "", label: t("Semua grade") }, ...grades.data.map((g) => ({ value: g.code, label: g.name || g.code }))]} placeholder={t("Semua grade")} />
        </div>
        <span className="text-sm text-muted-foreground">
          {t("masuk")} <strong className="text-success">{sum("in").length} roll</strong> ({formatNumber(Math.round(sum("in").reduce((s, e) => s + e.roll.kg, 0)))} kg) · {t("keluar")}{" "}
          <strong>{sum("out").length} roll</strong> ({formatNumber(Math.round(sum("out").reduce((s, e) => s + e.roll.kg, 0)))} kg)
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!shown.length}
          onClick={() =>
            exportRows(`Riwayat_kain_loom_${month}.xlsx`, "KAIN LOOM", [
              { header: "Tanggal", value: (e: LoomEvent) => e.date, width: 12 },
              { header: "Jenis", value: (e) => (e.kind === "in" ? "Roll loom" : "Laminasi") },
              { header: "No. roll", value: (e) => e.roll.number },
              { header: "Grade", value: (e) => gradeName(e.roll.grade) },
              { header: "Mesin", value: (e) => e.roll.machine },
              { header: "Departemen", value: (e) => (e.kind === "in" ? LOOM_DEPARTMENT : "LAMINASI") },
              { header: "Masuk kg", value: (e) => (e.kind === "in" ? e.roll.kg : null) },
              { header: "Keluar kg", value: (e) => (e.kind === "out" ? e.roll.kg : null) },
              { header: "Meter", value: (e) => e.roll.metres },
              { header: "Dokumen", value: (e) => e.number, width: 16 },
            ], shown).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          {t("Unduh Excel")}
        </Button>
      </div>
      <DataTable columns={columns} loading={made.loading || taken.loading} error={made.error ?? taken.error} data={shown} empty={t("Belum ada roll masuk atau keluar bulan ini.")} />
    </>
  )
}

function FinishedHistory({ month, setMonth }: MonthProps) {
  const [from, to] = monthRange(month)
  const moves = useCollection<FinishedMovement>(FINISHED_MOVEMENTS, { where: [["date", ">=", from], ["date", "<", to]] })
  const products = useCollection<Product>(PRODUCTS)
  const [kind, setKind] = useState("")
  const [product, setProduct] = useState("")
  const [shift, setShift] = useState("")
  const shown = moves.data
    .filter((m) => (!kind || m.kind === kind) && (!product || m.product === product) && (!shift || m.shift === shift))
    .sort((a, b) => b.date.localeCompare(a.date) || b.savedAt.localeCompare(a.savedAt))
  const rollsIn = shown.reduce((s, m) => s + Math.max(m.rolls, 0), 0)
  const rollsOut = shown.reduce((s, m) => s + Math.max(-m.rolls, 0), 0)

  const columns: Column<FinishedMovement>[] = [
    { header: t("Tanggal"), cell: (m) => formatDay(m.date) },
    { header: t("Jenis"), cell: (m) => (FINISHED_KINDS[m.kind as FinishedKind] ? t(FINISHED_KINDS[m.kind as FinishedKind]) : m.kind) },
    { header: t("Produk"), cell: (m) => <span className="font-medium">{m.productLabel}</span> },
    { header: t("Dept. / shift"), cell: (m) => [PACKING_DEPARTMENT, m.shift && t("Shift {s}", { s: m.shift })].filter(Boolean).join(" · "), className: "hidden sm:table-cell" },
    { header: t("Masuk"), cell: (m) => m.rolls > 0 && `${formatNumber(m.rolls)} roll`, className: "text-right tabular-nums text-success whitespace-nowrap" },
    { header: t("Keluar"), cell: (m) => m.rolls < 0 && `${formatNumber(-m.rolls)} roll`, className: "text-right tabular-nums whitespace-nowrap" },
    { header: t("GW / NW (kg)"), cell: (m) => `${formatNumber(m.gw)} / ${formatNumber(m.nw)}`, className: "hidden text-right tabular-nums md:table-cell" },
    { header: t("Stok setelahnya"), cell: (m) => `${formatNumber(m.rollsAfter)} roll`, className: "hidden text-right tabular-nums text-muted-foreground sm:table-cell" },
    { header: t("Dokumen"), cell: (m) => <DocLink href="/packing?q=" number={m.number} /> },
    { header: t("Dicatat oleh"), cell: (m) => <By email={m.by?.email} at={m.savedAt} />, className: "hidden md:table-cell" },
  ]

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <div className="w-full sm:w-64">
          <SimpleSelect id="fproduct" value={product} onChange={setProduct} options={[{ value: "", label: t("Semua produk") }, ...products.data.map((p) => ({ value: p.id, label: productLabel(p) }))]} placeholder={t("Semua produk")} />
        </div>
        <div className="w-full sm:w-36">
          <SimpleSelect id="fkind" value={kind} onChange={setKind} options={[{ value: "", label: t("Semua jenis") }, ...Object.entries(FINISHED_KINDS).map(([value, label]) => ({ value, label: t(label) }))]} placeholder={t("Semua jenis")} />
        </div>
        <div className="w-full sm:w-32">
          <SimpleSelect id="fshift" value={shift} onChange={setShift} options={[{ value: "", label: t("Semua shift") }, ...SHIFT_OPTIONS]} placeholder={t("Semua shift")} />
        </div>
        <span className="text-sm text-muted-foreground">
          {t("masuk")} <strong className="text-success">{formatNumber(rollsIn)} roll</strong> · {t("keluar")} <strong>{formatNumber(rollsOut)} roll</strong>
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!shown.length}
          onClick={() =>
            exportRows(`Riwayat_barang_jadi_${month}.xlsx`, "BARANG JADI", [
              { header: "Tanggal", value: (m: FinishedMovement) => m.date, width: 12 },
              { header: "Jenis", value: (m) => FINISHED_KINDS[m.kind as FinishedKind] ?? m.kind },
              { header: "Dokumen", value: (m) => m.number, width: 16 },
              { header: "Produk", value: (m) => m.productLabel, width: 40 },
              { header: "Departemen", value: () => PACKING_DEPARTMENT },
              { header: "Shift", value: (m) => m.shift, width: 8 },
              { header: "Roll", value: (m) => m.rolls },
              { header: "GW (kg)", value: (m) => m.gw },
              { header: "NW (kg)", value: (m) => m.nw },
              { header: "Stok setelahnya", value: (m) => m.rollsAfter },
              { header: "Keterangan", value: (m) => m.remarks, width: 30 },
              { header: "Dicatat oleh", value: (m) => m.by?.email, width: 26 },
            ], shown).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          {t("Unduh Excel")}
        </Button>
      </div>
      <DataTable columns={columns} {...moves} data={shown} empty={t("Belum ada pergerakan barang jadi bulan ini.")} />
    </>
  )
}
