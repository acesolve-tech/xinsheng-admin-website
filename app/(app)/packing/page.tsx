"use client"

import { Suspense, useState } from "react"
import { useSearchParams } from "next/navigation"
import { BoxesIcon, DownloadIcon, PackageCheckIcon, PencilIcon, PlusIcon, TagIcon, WrenchIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { MonthPicker } from "@/components/month-picker"
import { NumberInput } from "@/components/number-input"
import { SimpleSelect } from "@/components/simple-select"
import { TabBar } from "@/components/tab-bar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCollection, type CollectionState } from "@/hooks/use-collection"
import {
  FINISHED_KINDS,
  FINISHED_MOVEMENTS,
  PRODUCTS,
  productLabel,
  saveFinishedCorrection,
  savePacking,
  saveProduct,
  type FinishedMovement,
  type Product,
  type ProductInput,
} from "@/lib/finished-goods"
import { SHIFT_OPTIONS, exportRows, monthRange, type Shift } from "@/lib/production"
import { cn, formatDay, formatNumber, today } from "@/lib/utils"

type Tab = "packing" | "stock" | "products"

export default function PackingPage() {
  return (
    <Suspense>
      <Packing />
    </Suspense>
  )
}

function Packing() {
  const [tab, setTab] = useState<Tab>("packing")
  const products = useCollection<Product>(PRODUCTS)
  const sorted = [...products.data].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const q = useSearchParams().get("q") ?? ""
  return (
    <div className="flex flex-col gap-4">
      <TabBar
        tabs={[
          { value: "packing", label: "Packing", icon: PackageCheckIcon },
          { value: "stock", label: "Stok barang jadi", icon: BoxesIcon },
          { value: "products", label: "Produk", icon: TagIcon },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "packing" ? (
        <Movements products={sorted} initialSearch={q} />
      ) : tab === "stock" ? (
        <Stock products={{ ...products, data: sorted }} />
      ) : (
        <Products products={{ ...products, data: sorted }} />
      )}
    </div>
  )
}

const activeOptions = (products: Product[]) => products.filter((p) => p.active !== false).map((p) => ({ value: p.id, label: productLabel(p) }))

function Movements({ products, initialSearch }: { products: Product[]; initialSearch: string }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [from, to] = monthRange(month)
  const moves = useCollection<FinishedMovement>(FINISHED_MOVEMENTS, { where: [["date", ">=", from], ["date", "<", to]] })
  const [shift, setShift] = useState("")
  const [search, setSearch] = useState(initialSearch)
  const [adding, setAdding] = useState(false)

  const q = search.trim().toLowerCase()
  const shown = moves.data
    .filter((m) => (!shift || m.shift === shift) && (!q || [m.number, m.productLabel, m.sticker, m.remarks].some((v) => v?.toLowerCase().includes(q))))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  const packed = shown.filter((m) => m.kind === "packing")

  const columns: Column<FinishedMovement>[] = [
    {
      header: "No. / tanggal",
      cell: (m) => (
        <div>
          <div className="font-medium whitespace-nowrap">{m.number}</div>
          <div className="text-xs text-muted-foreground">
            {formatDay(m.date)}
            {m.shift && ` · shift ${m.shift}`}
          </div>
        </div>
      ),
    },
    { header: "Jenis", cell: (m) => <Badge variant={m.kind === "packing" ? "success" : "warning"}>{FINISHED_KINDS[m.kind]}</Badge> },
    {
      header: "Produk",
      cell: (m) => (
        <div>
          <div className="font-medium">{m.productLabel}</div>
          {(m.sticker || m.remarks) && <div className="text-xs text-muted-foreground">{[m.sticker, m.remarks].filter(Boolean).join(" · ")}</div>}
        </div>
      ),
    },
    { header: "Roll", cell: (m) => <span className={cn("font-semibold", m.rolls < 0 && "text-destructive")}>{formatNumber(m.rolls)}</span>, className: "text-right tabular-nums" },
    { header: "GW (kg)", cell: (m) => formatNumber(m.gw), className: "text-right tabular-nums" },
    { header: "NW (kg)", cell: (m) => formatNumber(m.nw), className: "hidden text-right tabular-nums sm:table-cell" },
    { header: "Over %", cell: (m) => formatNumber(m.overPct), className: "hidden text-right tabular-nums lg:table-cell" },
    { header: "Dicatat oleh", cell: (m) => <span className="text-xs">{m.by?.email}</span>, className: "hidden md:table-cell" },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <div className="w-full sm:w-36">
          <SimpleSelect id="pshiftf" value={shift} onChange={setShift} options={[{ value: "", label: "Semua shift" }, ...SHIFT_OPTIONS]} placeholder="Semua shift" />
        </div>
        <Input className="w-full sm:w-56" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari no., produk, stiker…" aria-label="Cari packing" />
        <span className="text-sm text-muted-foreground">
          Packing {formatNumber(packed.reduce((s, m) => s + m.rolls, 0))} roll · GW {formatNumber(Math.round(packed.reduce((s, m) => s + m.gw, 0)))} kg
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!shown.length}
          onClick={() =>
            exportRows(`Packing_${month}.xlsx`, "IN", [
              { header: "No.", value: (m: FinishedMovement) => m.number, width: 16 },
              { header: "Tanggal", value: (m) => m.date, width: 12 },
              { header: "Shift", value: (m) => m.shift, width: 8 },
              { header: "Jenis", value: (m) => FINISHED_KINDS[m.kind] },
              { header: "Produk", value: (m) => m.productLabel, width: 40 },
              { header: "Roll", value: (m) => m.rolls },
              { header: "GW (kg)", value: (m) => m.gw },
              { header: "NW (kg)", value: (m) => m.nw },
              { header: "Stiker", value: (m) => m.sticker },
              { header: "Packing GW", value: (m) => m.packingGw },
              { header: "Over %", value: (m) => m.overPct },
              { header: "Keterangan", value: (m) => m.remarks, width: 30 },
            ], shown).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          Unduh Excel
        </Button>
        <Button onClick={() => setAdding(true)} disabled={!products.some((p) => p.active !== false)}>
          <PlusIcon />
          Catat packing
        </Button>
      </div>
      {!products.length && <p className="text-sm text-warning">Belum ada produk. Tambahkan dulu di tab Produk.</p>}
      <DataTable columns={columns} {...moves} data={shown} empty="Belum ada packing bulan ini." />
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-2xl">{adding && <PackingForm products={products} onDone={() => setAdding(false)} />}</DialogContent>
      </Dialog>
    </div>
  )
}

function PackingForm({ products, onDone }: { products: Product[]; onDone: () => void }) {
  const [date, setDate] = useState(today)
  const [shift, setShift] = useState<Shift | "">("")
  const [product, setProduct] = useState("")
  const [rolls, setRolls] = useState<number | null>(null)
  const [gw, setGw] = useState<number | null>(null)
  const [nw, setNw] = useState<number | null>(null)
  const [weightsTouched, setWeightsTouched] = useState(false)
  const [sticker, setSticker] = useState("")
  const [packingGw, setPackingGw] = useState<number | null>(null)
  const [overPct, setOverPct] = useState<number | null>(null)
  const [remarks, setRemarks] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const p = products.find((x) => x.id === product)

  // GW / NW follow rolls × the product's weights until typed over.
  const fill = (prod: Product | undefined, n: number | null) => {
    if (weightsTouched) return
    setGw(prod?.grossKg && n ? Math.round(prod.grossKg * n * 1000) / 1000 : null)
    setNw(prod?.netKg && n ? Math.round(prod.netKg * n * 1000) / 1000 : null)
  }

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const number = await savePacking({ date, shift, product, rolls, gw, nw, sticker, packingGw, overPct, remarks })
      toast.success(`${number}: ${rolls} roll ${p ? productLabel(p) : ""} masuk stok barang jadi.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="min-w-0">
      <DialogHeader>
        <DialogTitle>Catat packing</DialogTitle>
        <DialogDescription>Roll terpal jadi masuk stok barang jadi.</DialogDescription>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="pdate">Tanggal</FieldLabel>
          <Input id="pdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="pshift">Shift</FieldLabel>
          <SimpleSelect id="pshift" value={shift} onChange={(v) => setShift(v as Shift)} options={SHIFT_OPTIONS} placeholder="Pilih shift" required />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="pproduct">Produk</FieldLabel>
          <SimpleSelect
            id="pproduct"
            value={product}
            onChange={(v) => {
              setProduct(v)
              fill(products.find((x) => x.id === v), rolls)
            }}
            options={activeOptions(products)}
            placeholder="Pilih produk (kode, tipe, ukuran, warna)"
            required
          />
          {p && (
            <FieldDescription>
              Per roll: GW {formatNumber(p.grossKg)} kg · NW {formatNumber(p.netKg)} kg · stok sekarang {formatNumber(p.fgRolls ?? 0)} roll
            </FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor="prolls">Jumlah roll</FieldLabel>
          <NumberInput
            id="prolls"
            value={rolls}
            onChange={(v) => {
              setRolls(v)
              fill(p, v)
            }}
            placeholder="0"
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="psticker">Stiker / merek</FieldLabel>
          <Input id="psticker" value={sticker} onChange={(e) => setSticker(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="pgw">GW (kg)</FieldLabel>
          <NumberInput
            id="pgw"
            value={gw}
            onChange={(v) => {
              setGw(v)
              setWeightsTouched(true)
            }}
            placeholder="0"
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="pnw">NW (kg)</FieldLabel>
          <NumberInput
            id="pnw"
            value={nw}
            onChange={(v) => {
              setNw(v)
              setWeightsTouched(true)
            }}
            placeholder="0"
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="ppgw">Packing GW (kg)</FieldLabel>
          <NumberInput id="ppgw" value={packingGw} onChange={setPackingGw} placeholder="0" />
        </Field>
        <Field>
          <FieldLabel htmlFor="pover">Over %</FieldLabel>
          <NumberInput id="pover" value={overPct} onChange={setOverPct} placeholder="0" />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="premarks">Keterangan</FieldLabel>
          <Input id="premarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </Field>
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Batal</DialogClose>
        <Button type="submit" disabled={busy}>
          {busy ? "Menyimpan…" : "Simpan"}
        </Button>
      </DialogFooter>
    </form>
  )
}

function Stock({ products }: { products: CollectionState<Product> }) {
  const [type, setType] = useState("")
  const [colour, setColour] = useState("")
  const [all, setAll] = useState(false)
  const [correcting, setCorrecting] = useState(false)
  const types = [...new Set(products.data.map((p) => p.type).filter(Boolean))].sort()
  const colours = [...new Set(products.data.map((p) => p.colour).filter(Boolean))].sort()
  const shown = products.data.filter((p) => (all || (p.fgRolls ?? 0) > 0) && (!type || p.type === type) && (!colour || p.colour === colour))

  const columns: Column<Product>[] = [
    { header: "Kode", cell: (p) => <span className="font-medium">{p.code}</span> },
    { header: "Tipe", cell: (p) => p.type },
    { header: "Ukuran", cell: (p) => p.size },
    { header: "Warna", cell: (p) => p.colour },
    { header: "Roll", cell: (p) => <span className="font-semibold">{formatNumber(p.fgRolls ?? 0)}</span>, className: "text-right tabular-nums" },
    { header: "GW (kg)", cell: (p) => formatNumber(p.fgGw ?? 0), className: "text-right tabular-nums" },
    { header: "NW (kg)", cell: (p) => formatNumber(p.fgNw ?? 0), className: "hidden text-right tabular-nums sm:table-cell" },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-40">
          <SimpleSelect id="stype" value={type} onChange={setType} options={[{ value: "", label: "Semua tipe" }, ...types.map((t) => ({ value: t, label: t }))]} placeholder="Semua tipe" />
        </div>
        <div className="w-full sm:w-52">
          <SimpleSelect id="scolour" value={colour} onChange={setColour} options={[{ value: "", label: "Semua warna" }, ...colours.map((c) => ({ value: c, label: c }))]} placeholder="Semua warna" />
        </div>
        <Field orientation="horizontal" className="w-auto">
          <Checkbox id="sall" checked={all} onCheckedChange={setAll} />
          <FieldLabel htmlFor="sall">Tampilkan stok 0</FieldLabel>
        </Field>
        <span className="text-sm text-muted-foreground">
          {formatNumber(shown.reduce((s, p) => s + (p.fgRolls ?? 0), 0))} roll · GW {formatNumber(Math.round(shown.reduce((s, p) => s + (p.fgGw ?? 0), 0)))} kg · NW{" "}
          {formatNumber(Math.round(shown.reduce((s, p) => s + (p.fgNw ?? 0), 0)))} kg
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!shown.length}
          onClick={() =>
            exportRows(`Stok_barang_jadi_${today()}.xlsx`, "STOCK", [
              { header: "Kode", value: (p: Product) => p.code },
              { header: "Tipe", value: (p) => p.type },
              { header: "Ukuran", value: (p) => p.size },
              { header: "Warna", value: (p) => p.colour, width: 24 },
              { header: "Roll", value: (p) => p.fgRolls ?? 0 },
              { header: "GW (kg)", value: (p) => p.fgGw ?? 0 },
              { header: "NW (kg)", value: (p) => p.fgNw ?? 0 },
            ], shown).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          Unduh Excel
        </Button>
        <Button variant="outline" onClick={() => setCorrecting(true)} disabled={!products.data.length}>
          <WrenchIcon />
          Koreksi stok
        </Button>
      </div>
      <DataTable columns={columns} {...products} data={shown} empty="Belum ada stok barang jadi." />
      <Dialog open={correcting} onOpenChange={setCorrecting}>
        <DialogContent className="sm:max-w-lg">{correcting && <CorrectionForm products={products.data} onDone={() => setCorrecting(false)} />}</DialogContent>
      </Dialog>
    </div>
  )
}

function CorrectionForm({ products, onDone }: { products: Product[]; onDone: () => void }) {
  const [date, setDate] = useState(today)
  const [product, setProduct] = useState("")
  const [direction, setDirection] = useState<"in" | "out" | "">("")
  const [rolls, setRolls] = useState<number | null>(null)
  const [gw, setGw] = useState<number | null>(null)
  const [nw, setNw] = useState<number | null>(null)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const p = products.find((x) => x.id === product)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const number = await saveFinishedCorrection({ date, product, direction, rolls, gw, nw, reason })
      toast.success(`Koreksi ${number} disimpan.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>Koreksi stok barang jadi</DialogTitle>
        <DialogDescription>Untuk membetulkan salah catat atau hasil hitung fisik. Catatan packing tidak bisa diubah atau dihapus.</DialogDescription>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="cdate">Tanggal</FieldLabel>
          <Input id="cdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="cdir">Arah</FieldLabel>
          <SimpleSelect
            id="cdir"
            value={direction}
            onChange={(v) => setDirection(v as "in" | "out")}
            options={[
              { value: "in", label: "Masuk (tambah stok)" },
              { value: "out", label: "Keluar (kurangi stok)" },
            ]}
            placeholder="Pilih masuk atau keluar"
            required
          />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="cproduct">Produk</FieldLabel>
          <SimpleSelect id="cproduct" value={product} onChange={setProduct} options={activeOptions(products)} placeholder="Pilih produk" required />
          {p && <FieldDescription>Stok sekarang {formatNumber(p.fgRolls ?? 0)} roll · GW {formatNumber(p.fgGw ?? 0)} kg · NW {formatNumber(p.fgNw ?? 0)} kg</FieldDescription>}
        </Field>
        <Field>
          <FieldLabel htmlFor="crolls">Roll</FieldLabel>
          <NumberInput id="crolls" value={rolls} onChange={setRolls} placeholder="0" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="cgw">GW (kg)</FieldLabel>
          <NumberInput id="cgw" value={gw} onChange={setGw} placeholder="0" />
        </Field>
        <Field>
          <FieldLabel htmlFor="cnw">NW (kg)</FieldLabel>
          <NumberInput id="cnw" value={nw} onChange={setNw} placeholder="0" />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="creason">Alasan</FieldLabel>
          <Input id="creason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Mis. salah input packing PCK/26K00012" required />
        </Field>
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Batal</DialogClose>
        <Button type="submit" disabled={busy}>
          {busy ? "Menyimpan…" : "Simpan koreksi"}
        </Button>
      </DialogFooter>
    </form>
  )
}

function Products({ products }: { products: CollectionState<Product> }) {
  const [search, setSearch] = useState("")
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState<Product | "new" | null>(null)
  const q = search.trim().toLowerCase()
  const shown = products.data.filter((p) => (showInactive || p.active !== false) && (!q || [p.code, p.loom, p.type, p.size, p.colour, p.colourZh].some((v) => v?.toLowerCase().includes(q))))

  const columns: Column<Product>[] = [
    { header: "Kode", cell: (p) => <span className="font-medium">{p.code}</span> },
    { header: "Kain dasar", cell: (p) => p.loom, className: "hidden lg:table-cell" },
    { header: "Tipe", cell: (p) => p.type },
    { header: "Ukuran", cell: (p) => p.size },
    { header: "Warna", cell: (p) => [p.colour, p.colourZh].filter(Boolean).join(" · ") },
    { header: "GW / inti / NW (kg)", cell: (p) => [p.grossKg, p.tubeKg, p.netKg].map((n) => formatNumber(n)).join(" / "), className: "hidden text-right tabular-nums sm:table-cell" },
    { header: "Status", cell: (p) => p.active === false && <Badge variant="outline">Nonaktif</Badge> },
    {
      header: "",
      cell: (p) => (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
            <PencilIcon />
            Ubah
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="w-full sm:w-72" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari kode, tipe, ukuran, warna…" aria-label="Cari produk" />
        <Field orientation="horizontal" className="w-auto">
          <Checkbox id="pinactive" checked={showInactive} onCheckedChange={setShowInactive} />
          <FieldLabel htmlFor="pinactive">Tampilkan nonaktif</FieldLabel>
        </Field>
        <span className="text-sm text-muted-foreground">{shown.length} produk</span>
        <Button className="ml-auto" onClick={() => setEditing("new")}>
          <PlusIcon />
          Tambah produk
        </Button>
      </div>
      <DataTable columns={columns} {...products} data={shown} empty="Belum ada produk." rowClassName={(p) => (p.active === false ? "text-muted-foreground" : undefined)} />
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-2xl">{editing && <ProductForm product={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}</DialogContent>
      </Dialog>
    </div>
  )
}

function ProductForm({ product, onDone }: { product: Product | null; onDone: () => void }) {
  const [form, setForm] = useState<ProductInput>(() => ({
    code: product?.code ?? "",
    loom: product?.loom ?? "",
    type: product?.type ?? "",
    size: product?.size ?? "",
    colour: product?.colour ?? "",
    colourZh: product?.colourZh ?? "",
    grossKg: product?.grossKg ?? null,
    tubeKg: product?.tubeKg ?? null,
    netKg: product?.netKg ?? null,
    print: product?.print ?? "",
    active: product?.active !== false,
  }))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<ProductInput>) => setForm((f) => ({ ...f, ...patch }))

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await saveProduct(form, !product)
      toast.success(`Produk ${form.code.toUpperCase()} disimpan.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{product ? `Ubah produk ${product.code}` : "Tambah produk"}</DialogTitle>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="fcode">Kode</FieldLabel>
          <Input id="fcode" value={form.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} disabled={!!product} required />
          {!product && <FieldDescription>Tidak bisa diubah setelah disimpan.</FieldDescription>}
        </Field>
        <Field>
          <FieldLabel htmlFor="floom">Kain dasar loom</FieldLabel>
          <Input id="floom" value={form.loom} onChange={(e) => set({ loom: e.target.value })} placeholder="兰灰布 ABU" />
        </Field>
        <Field>
          <FieldLabel htmlFor="ftype">Tipe</FieldLabel>
          <Input id="ftype" value={form.type} onChange={(e) => set({ type: e.target.value })} placeholder="A2B" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="fsize">Ukuran</FieldLabel>
          <Input id="fsize" value={form.size} onChange={(e) => set({ size: e.target.value })} placeholder="2x100m" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="fcolour">Warna</FieldLabel>
          <Input id="fcolour" value={form.colour} onChange={(e) => set({ colour: e.target.value })} placeholder="BLUE/ORANGE" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="fcolourZh">Warna (Mandarin)</FieldLabel>
          <Input id="fcolourZh" value={form.colourZh ?? ""} onChange={(e) => set({ colourZh: e.target.value })} placeholder="蓝橙" />
        </Field>
        <Field>
          <FieldLabel htmlFor="fgross">Berat kotor per roll (kg)</FieldLabel>
          <NumberInput id="fgross" value={form.grossKg} onChange={(v) => set({ grossKg: v })} />
        </Field>
        <Field>
          <FieldLabel htmlFor="ftube">Inti kertas per roll (kg)</FieldLabel>
          <NumberInput id="ftube" value={form.tubeKg} onChange={(v) => set({ tubeKg: v })} />
        </Field>
        <Field>
          <FieldLabel htmlFor="fnet">Berat bersih per roll (kg)</FieldLabel>
          <NumberInput id="fnet" value={form.netKg} onChange={(v) => set({ netKg: v })} />
        </Field>
        <Field>
          <FieldLabel htmlFor="fprint">Print</FieldLabel>
          <Input id="fprint" value={form.print} onChange={(e) => set({ print: e.target.value })} />
        </Field>
        {product && (
          <Field orientation="horizontal" className="sm:col-span-2">
            <Checkbox id="factive" checked={form.active} onCheckedChange={(v) => set({ active: v })} />
            <FieldLabel htmlFor="factive">Aktif</FieldLabel>
          </Field>
        )}
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Batal</DialogClose>
        <Button type="submit" disabled={busy}>
          {busy ? "Menyimpan…" : "Simpan"}
        </Button>
      </DialogFooter>
    </form>
  )
}
