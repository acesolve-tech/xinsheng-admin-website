"use client"

import { Suspense, useState } from "react"
import { useSearchParams } from "next/navigation"
import { BoxesIcon, DownloadIcon, ListIcon, PackageCheckIcon, PencilIcon, PlusIcon, Undo2Icon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { MonthPicker } from "@/components/month-picker"
import { NumberInput } from "@/components/number-input"
import { ReasonDialog } from "@/components/reason-dialog"
import { SimpleSelect } from "@/components/simple-select"
import { TabBar } from "@/components/tab-bar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCollection, type CollectionState } from "@/hooks/use-collection"
import { FINISHED_MOVEMENTS, PRODUCTS, cancelPacking, packingWeights, productLabel, saveProduct, savePacking, type FinishedMovement, type Product } from "@/lib/finished-goods"
import { t } from "@/lib/i18n"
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

/** Tabs: Packing (entries of the month), Stok barang jadi, Produk (master). */
function Packing() {
  const [tab, setTab] = useState<Tab>("packing")
  const products = useCollection<Product>(PRODUCTS, { orderBy: "code" })
  const q = useSearchParams().get("q") ?? ""
  return (
    <div className="flex flex-col gap-4">
      <TabBar
        tabs={[
          { value: "packing", label: t("Packing"), icon: ListIcon },
          { value: "stock", label: t("Stok barang jadi"), icon: BoxesIcon },
          { value: "products", label: t("Produk"), icon: PackageCheckIcon },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "packing" ? <Entries products={products.data} initialSearch={q} /> : tab === "stock" ? <Stock products={products} /> : <Products products={products} />}
    </div>
  )
}

function Entries({ products, initialSearch }: { products: Product[]; initialSearch: string }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [from, to] = monthRange(month)
  const moves = useCollection<FinishedMovement>(FINISHED_MOVEMENTS, { where: [["date", ">=", from], ["date", "<", to]] })
  const [product, setProduct] = useState("")
  const [search, setSearch] = useState(initialSearch)
  const [adding, setAdding] = useState(false)
  const [cancelling, setCancelling] = useState<FinishedMovement | null>(null)

  const q = search.trim().toLowerCase()
  // Only Packing entries are listed; a cancelled one shows its status instead of the opposite movement.
  const shown = moves.data
    .filter((m) => m.kind === "packing" && (!product || m.product === product) && (!q || [m.number, m.productLabel, m.sticker].some((v) => v?.toLowerCase().includes(q))))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  const counted = shown.filter((m) => !m.cancelled)
  const sum = (pick: (m: FinishedMovement) => number) => counted.reduce((s, m) => s + pick(m), 0)
  const reasons = new Map(moves.data.filter((m) => m.cancels).map((m) => [m.cancels!, m.remarks]))
  const activeProducts = products.filter((p) => p.active !== false)

  const columns: Column<FinishedMovement>[] = [
    {
      header: t("No. / tanggal"),
      cell: (m) => (
        <div>
          <div className="font-medium whitespace-nowrap">{m.number}</div>
          <div className="text-xs text-muted-foreground">
            {formatDay(m.date)} · {t("shift {s}", { s: m.shift })}
          </div>
        </div>
      ),
    },
    { header: t("Produk"), cell: (m) => <span className="whitespace-normal">{m.productLabel}</span> },
    { header: t("Roll"), cell: (m) => <span className="font-semibold">{formatNumber(m.rolls)}</span>, className: "text-right tabular-nums" },
    { header: "GW / NW (kg)", cell: (m) => `${formatNumber(m.gw)} / ${formatNumber(m.nw)}`, className: "hidden text-right tabular-nums sm:table-cell" },
    {
      header: t("GW packing"),
      cell: (m) =>
        m.packingGw != null && (
          <div>
            <div>{formatNumber(m.packingGw)} kg</div>
            {m.overPct != null && <div className={cn("text-xs", Math.abs(m.overPct) > 2 ? "text-warning" : "text-muted-foreground")}>{t("over {pct}%", { pct: formatNumber(m.overPct) })}</div>}
          </div>
        ),
      className: "hidden text-right tabular-nums md:table-cell",
    },
    { header: t("Stiker"), cell: (m) => m.sticker, className: "hidden lg:table-cell" },
    {
      header: t("Status"),
      cell: (m) =>
        m.cancelled ? (
          <div>
            <Badge variant="outline">{t("Dibatalkan")}</Badge>
            <div className="mt-1 text-xs text-muted-foreground">{reasons.get(m.id)}</div>
          </div>
        ) : (
          <Badge variant="success">{t("Masuk stok")}</Badge>
        ),
    },
    {
      header: "",
      cell: (m) =>
        !m.cancelled && (
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={() => setCancelling(m)}>
              <Undo2Icon />
              {t("Batalkan")}
            </Button>
          </div>
        ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <div className="w-full sm:w-64">
          <SimpleSelect id="pproduct" value={product} onChange={setProduct} options={[{ value: "", label: t("Semua produk") }, ...products.map((p) => ({ value: p.id, label: productLabel(p) }))]} placeholder={t("Semua produk")} />
        </div>
        <Input className="w-full sm:w-48" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Cari no. atau stiker…")} aria-label={t("Cari packing")} />
        <span className="text-sm text-muted-foreground">
          <strong>{t("{n} roll", { n: formatNumber(sum((m) => m.rolls)) })}</strong> · GW {formatNumber(Math.round(sum((m) => m.gw)))} kg · NW {formatNumber(Math.round(sum((m) => m.nw)))} kg
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!counted.length}
          onClick={() =>
            exportRows(`Packing_${month}.xlsx`, "IN", [
              { header: "No.", value: (m: FinishedMovement) => m.number, width: 16 },
              { header: "Tanggal", value: (m) => m.date, width: 12 },
              { header: "Shift", value: (m) => m.shift, width: 8 },
              { header: "Produk", value: (m) => m.productLabel, width: 40 },
              { header: "Roll", value: (m) => m.rolls },
              { header: "GW (kg)", value: (m) => m.gw },
              { header: "NW (kg)", value: (m) => m.nw },
              { header: "Stiker", value: (m) => m.sticker },
              { header: "GW packing (kg)", value: (m) => m.packingGw },
              { header: "Over %", value: (m) => m.overPct },
            ], counted).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          {t("Unduh Excel")}
        </Button>
        <Button onClick={() => setAdding(true)} disabled={!activeProducts.length}>
          <PlusIcon />
          {t("Catat packing")}
        </Button>
      </div>
      {!products.length && <p className="text-sm text-warning">{t("Tambahkan produk dulu di tab Produk.")}</p>}

      <DataTable columns={columns} {...moves} data={shown} empty={t("Belum ada packing bulan ini.")} rowClassName={(m) => (m.cancelled ? "text-muted-foreground" : undefined)} />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-2xl">{adding && <PackingForm products={activeProducts} onDone={() => setAdding(false)} />}</DialogContent>
      </Dialog>
      <ReasonDialog
        open={cancelling !== null}
        title={t("Batalkan {number}", { number: cancelling?.number ?? "" })}
        description={t("{n} roll keluar lagi dari stok barang jadi. Catatan packing tetap ada dengan status Dibatalkan.", { n: cancelling?.rolls ?? 0 })}
        confirmLabel={t("Batalkan packing")}
        onClose={() => setCancelling(null)}
        onConfirm={async (reason) => {
          await cancelPacking(cancelling!.id, reason)
          toast.success(t("{number} dibatalkan.", { number: cancelling!.number }))
        }}
      />
    </div>
  )
}

function PackingForm({ products, onDone }: { products: Product[]; onDone: () => void }) {
  const [date, setDate] = useState(today)
  const [shift, setShift] = useState<Shift | "">("")
  const [product, setProduct] = useState("")
  const [rolls, setRolls] = useState<number | null>(null)
  const [sticker, setSticker] = useState("")
  const [packingGw, setPackingGw] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const p = products.find((x) => x.id === product)
  const weights = packingWeights(p, rolls, packingGw)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const number = await savePacking({ date, shift, product, rolls, sticker, packingGw })
      toast.success(t("{number} disimpan: {n} roll masuk stok barang jadi.", { number, n: formatNumber(rolls) }))
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="min-w-0">
      <DialogHeader>
        <DialogTitle>{t("Catat packing")}</DialogTitle>
        <DialogDescription>{t("Roll terpal jadi masuk stok barang jadi. GW dan NW dihitung dari data produk.")}</DialogDescription>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="kdate">{t("Tanggal")}</FieldLabel>
          <Input id="kdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="kshift">{t("Shift")}</FieldLabel>
          <SimpleSelect id="kshift" value={shift} onChange={(v) => setShift(v as Shift)} options={SHIFT_OPTIONS} placeholder={t("Pilih shift")} required />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="kproduct">{t("Produk")}</FieldLabel>
          <SimpleSelect id="kproduct" value={product} onChange={setProduct} options={products.map((x) => ({ value: x.id, label: productLabel(x) }))} placeholder={t("Pilih produk")} required />
          {p && (
            <FieldDescription>
              {t("Gross {gross} kg · paper tube {tube} kg per roll", { gross: formatNumber(p.grossKg), tube: formatNumber(p.tubeKg ?? 0) })}
            </FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor="krolls">{t("Jumlah roll")}</FieldLabel>
          <NumberInput id="krolls" value={rolls} onChange={setRolls} placeholder="0" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="ksticker">{t("Stiker")}</FieldLabel>
          <Input id="ksticker" value={sticker} onChange={(e) => setSticker(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="kpgw">{t("GW packing (kg)")}</FieldLabel>
          <NumberInput id="kpgw" value={packingGw} onChange={setPackingGw} placeholder={t("Tidak diisi")} />
          <FieldDescription>{t("Hasil timbang packing; dipakai menghitung over %.")}</FieldDescription>
        </Field>
        <div className="rounded-lg bg-muted/50 px-3 py-2 text-sm sm:col-span-2">
          <div>
            GW <strong className="tabular-nums">{weights ? `${formatNumber(weights.gw)} kg` : "—"}</strong> · NW <strong className="tabular-nums">{weights ? `${formatNumber(weights.nw)} kg` : "—"}</strong>
            {weights?.overPct != null && (
              <>
                {" "}
                · {t("over")} <strong className="tabular-nums">{formatNumber(weights.overPct)}%</strong>
              </>
            )}
          </div>
          <div className="text-xs text-muted-foreground">{t("GW = roll × gross · NW = roll × (gross − paper tube) · over % = (GW packing − GW) ÷ GW")}</div>
        </div>
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>{t("Batal")}</DialogClose>
        <Button type="submit" disabled={busy}>
          {busy ? t("Menyimpan…") : t("Simpan")}
        </Button>
      </DialogFooter>
    </form>
  )
}

function Stock({ products }: { products: CollectionState<Product> }) {
  const [type, setType] = useState("")
  const [all, setAll] = useState(false)
  const types = [...new Set(products.data.map((p) => p.type).filter(Boolean))].sort()
  const shown = products.data.filter((p) => (all || (p.fgRolls ?? 0) > 0) && (!type || p.type === type))

  const columns: Column<Product>[] = [
    { header: t("Kode"), cell: (p) => <span className="font-medium">{p.code}</span> },
    { header: t("Tipe"), cell: (p) => p.type },
    { header: t("Ukuran"), cell: (p) => p.size },
    { header: t("Warna"), cell: (p) => p.colour, className: "hidden sm:table-cell" },
    { header: t("Roll"), cell: (p) => <span className="font-semibold">{formatNumber(p.fgRolls ?? 0)}</span>, className: "text-right tabular-nums" },
    { header: "GW (kg)", cell: (p) => formatNumber(p.fgGw ?? 0), className: "text-right tabular-nums" },
    { header: "NW (kg)", cell: (p) => formatNumber(p.fgNw ?? 0), className: "hidden text-right tabular-nums sm:table-cell" },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-40">
          <SimpleSelect id="stype" value={type} onChange={setType} options={[{ value: "", label: t("Semua tipe") }, ...types.map((v) => ({ value: v, label: v }))]} placeholder={t("Semua tipe")} />
        </div>
        <Field orientation="horizontal" className="w-auto">
          <Checkbox id="sall" checked={all} onCheckedChange={setAll} />
          <FieldLabel htmlFor="sall">{t("Tampilkan stok 0")}</FieldLabel>
        </Field>
        <span className="text-sm text-muted-foreground">
          <strong>{t("{n} roll", { n: formatNumber(shown.reduce((s, p) => s + (p.fgRolls ?? 0), 0)) })}</strong> · GW {formatNumber(Math.round(shown.reduce((s, p) => s + (p.fgGw ?? 0), 0)))} kg · NW{" "}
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
          {t("Unduh Excel")}
        </Button>
      </div>
      <DataTable columns={columns} {...products} data={shown} empty={t("Belum ada stok barang jadi.")} />
    </div>
  )
}

function Products({ products }: { products: CollectionState<Product> }) {
  const [editing, setEditing] = useState<Product | "new" | null>(null)
  const columns: Column<Product>[] = [
    { header: t("Kode"), cell: (p) => <span className="font-medium">{p.code}</span> },
    { header: t("Tipe"), cell: (p) => p.type },
    { header: t("Ukuran"), cell: (p) => p.size },
    { header: t("Warna"), cell: (p) => p.colour, className: "hidden sm:table-cell" },
    { header: t("Gross (kg)"), cell: (p) => formatNumber(p.grossKg), className: "text-right tabular-nums" },
    { header: t("Paper tube (kg)"), cell: (p) => formatNumber(p.tubeKg), className: "hidden text-right tabular-nums sm:table-cell" },
    { header: t("Status"), cell: (p) => p.active === false && <Badge variant="outline">{t("Nonaktif")}</Badge> },
    {
      header: "",
      cell: (p) => (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
            <PencilIcon />
            {t("Ubah")}
          </Button>
        </div>
      ),
    },
  ]
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">{t("{n} produk", { n: products.data.length })}</span>
        <Button className="ml-auto" onClick={() => setEditing("new")}>
          <PlusIcon />
          {t("Tambah produk")}
        </Button>
      </div>
      <DataTable columns={columns} {...products} empty={t("Belum ada produk. Klik Tambah produk.")} rowClassName={(p) => (p.active === false ? "text-muted-foreground" : undefined)} />
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-lg">{editing && <ProductForm product={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}</DialogContent>
      </Dialog>
    </div>
  )
}

function ProductForm({ product, onDone }: { product: Product | null; onDone: () => void }) {
  const [code, setCode] = useState(product?.code ?? "")
  const [type, setType] = useState(product?.type ?? "")
  const [size, setSize] = useState(product?.size ?? "")
  const [colour, setColour] = useState(product?.colour ?? "")
  const [grossKg, setGrossKg] = useState<number | null>(product?.grossKg ?? null)
  const [tubeKg, setTubeKg] = useState<number | null>(product?.tubeKg ?? null)
  const [active, setActive] = useState(product?.active !== false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await saveProduct({ code, type, size, colour, grossKg, tubeKg, active }, !product)
      toast.success(t("Produk {code} disimpan.", { code: code.toUpperCase() }))
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{product ? t("Ubah produk {code}", { code: product.code }) : t("Tambah produk")}</DialogTitle>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="pcode">{t("Kode")}</FieldLabel>
          <Input id="pcode" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="A2B-2X100-BO" disabled={!!product} required />
          {!product && <FieldDescription>{t("Tidak bisa diubah setelah disimpan.")}</FieldDescription>}
        </Field>
        <Field>
          <FieldLabel htmlFor="ptype">{t("Tipe")}</FieldLabel>
          <Input id="ptype" value={type} onChange={(e) => setType(e.target.value)} placeholder="A2B" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="psize">{t("Ukuran")}</FieldLabel>
          <Input id="psize" value={size} onChange={(e) => setSize(e.target.value)} placeholder="2x100m" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="pcolour">{t("Warna")}</FieldLabel>
          <Input id="pcolour" value={colour} onChange={(e) => setColour(e.target.value)} placeholder="BLUE/ORANGE" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="pgross">{t("Gross per roll (kg)")}</FieldLabel>
          <NumberInput id="pgross" value={grossKg} onChange={setGrossKg} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="ptube">{t("Paper tube per roll (kg)")}</FieldLabel>
          <NumberInput id="ptube" value={tubeKg} onChange={setTubeKg} placeholder="0" />
        </Field>
        {product && (
          <Field orientation="horizontal" className="sm:col-span-2">
            <Checkbox id="pactive" checked={active} onCheckedChange={setActive} />
            <FieldLabel htmlFor="pactive">{t("Aktif")}</FieldLabel>
          </Field>
        )}
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>{t("Batal")}</DialogClose>
        <Button type="submit" disabled={busy}>
          {busy ? t("Menyimpan…") : t("Simpan")}
        </Button>
      </DialogFooter>
    </form>
  )
}
