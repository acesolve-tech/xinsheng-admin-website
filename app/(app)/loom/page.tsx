"use client"

import { Suspense, useState } from "react"
import { useSearchParams } from "next/navigation"
import { CircleXIcon, DownloadIcon, Grid3x3Icon, ListIcon, PencilIcon, PlusIcon } from "lucide-react"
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
import { SHIFT_OPTIONS, exportRows, monthRange, type Shift } from "@/lib/production"
import {
  CLOTH_GRADES,
  LOOMS,
  LOOM_DEFAULTS,
  ROLLS,
  ROLL_STATUS,
  addStandardGrades,
  cancelRoll,
  gsmOf,
  offStandard,
  saveGrade,
  saveLoom,
  saveRoll,
  type ClothGrade,
  type Loom,
  type Roll,
  type RollStatus,
} from "@/lib/rolls"
import { cn, formatDay, formatNumber, today } from "@/lib/utils"

const STATUS_BADGE: Record<RollStatus, "success" | "brand" | "outline"> = { instock: "success", issued: "brand", cancelled: "outline" }

export default function LoomPage() {
  return (
    <Suspense>
      <LoomTabs />
    </Suspense>
  )
}

function LoomTabs() {
  const [tab, setTab] = useState<"roll" | "master">("roll")
  const grades = useCollection<ClothGrade>(CLOTH_GRADES, { orderBy: "code" })
  const looms = useCollection<Loom>(LOOMS)
  const q = useSearchParams().get("q") ?? ""
  return (
    <div className="flex flex-col gap-4">
      <TabBar
        tabs={[
          { value: "roll", label: "Roll kain loom", icon: ListIcon },
          { value: "master", label: "Grade & mesin", icon: Grid3x3Icon },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "roll" ? <Rolls grades={grades.data} looms={looms.data} initialSearch={q} /> : <Master grades={grades} looms={looms} />}
    </div>
  )
}

const byMachine = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, undefined, { numeric: true })

function Rolls({ grades, looms, initialSearch }: { grades: ClothGrade[]; looms: Loom[]; initialSearch: string }) {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [from, to] = monthRange(month)
  const inMonth = useCollection<Roll>(ROLLS, { where: [["date", ">=", from], ["date", "<", to]] })
  const inStock = useCollection<Roll>(ROLLS, { where: [["status", "==", "instock"]] })
  const [status, setStatus] = useState("")
  const [grade, setGrade] = useState("")
  const [machine, setMachine] = useState("")
  const [search, setSearch] = useState(initialSearch)
  const [adding, setAdding] = useState(false)
  const [cancelling, setCancelling] = useState<Roll | null>(null)
  const gradeOf = new Map(grades.map((g) => [g.code, g]))

  // Status "Di stok" lists every roll in stock, whatever month it came off the loom.
  const source = status === "instock" ? inStock.data : inMonth.data
  const q = search.trim()
  const shown = source
    .filter((r) => (!status || r.status === status) && (!grade || r.grade === grade) && (!machine || r.machine === machine) && (!q || String(r.number).includes(q)))
    .sort((a, b) => b.number - a.number)

  const stockByGrade = new Map<string, { rolls: number; kg: number; metres: number; machines: Set<string> }>()
  for (const r of inStock.data) {
    const s = stockByGrade.get(r.grade) ?? { rolls: 0, kg: 0, metres: 0, machines: new Set() }
    s.rolls++
    s.kg += r.kg
    s.metres += r.metres
    s.machines.add(r.machine)
    stockByGrade.set(r.grade, s)
  }

  const columns: Column<Roll>[] = [
    {
      header: "Roll",
      cell: (r) => (
        <div>
          <div className="font-semibold">#{r.number}</div>
          <div className="text-xs text-muted-foreground">{formatDay(r.date)}</div>
        </div>
      ),
    },
    { header: "Grade", cell: (r) => gradeOf.get(r.grade)?.name ?? r.grade },
    { header: "Mesin", cell: (r) => r.machine },
    { header: "Kg", cell: (r) => formatNumber(r.kg), className: "text-right tabular-nums" },
    { header: "Meter", cell: (r) => formatNumber(r.metres), className: "text-right tabular-nums" },
    {
      header: "g/m²",
      cell: (r) => <span className={cn(offStandard(r.gsm, gradeOf.get(r.grade)) && "rounded bg-warning-soft px-1 font-semibold text-warning")}>{formatNumber(r.gsm)}</span>,
      className: "hidden text-right tabular-nums sm:table-cell",
    },
    {
      header: "Status",
      cell: (r) => (
        <div>
          <Badge variant={STATUS_BADGE[r.status] ?? "outline"}>{ROLL_STATUS[r.status] ?? r.status}</Badge>
          {r.status === "issued" && <div className="mt-1 text-xs text-muted-foreground">{[formatDay(r.issueDate), r.issueNumber].filter(Boolean).join(" · ")}</div>}
          {r.cancelReason && <div className="mt-1 text-xs text-muted-foreground">{r.cancelReason}</div>}
        </div>
      ),
    },
    {
      header: "",
      cell: (r) =>
        r.status === "instock" && (
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={() => setCancelling(r)}>
              <CircleXIcon />
              Batalkan
            </Button>
          </div>
        ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[...stockByGrade].sort(([a], [b]) => a.localeCompare(b)).map(([code, s]) => (
          <div key={code} className="rounded-xl border px-4 py-3">
            <div className="text-sm text-muted-foreground">Stok {gradeOf.get(code)?.name ?? code}</div>
            <div className="text-lg font-semibold tabular-nums">{s.rolls} roll</div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {formatNumber(Math.round(s.kg))} kg · {formatNumber(Math.round(s.metres))} m · {s.machines.size} mesin
            </div>
          </div>
        ))}
        {!inStock.loading && !stockByGrade.size && <div className="col-span-full rounded-xl border px-4 py-3 text-sm text-muted-foreground">Tidak ada roll kain loom di stok.</div>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {status !== "instock" && <MonthPicker month={month} onChange={setMonth} />}
        <div className="w-full sm:w-40">
          <SimpleSelect id="rstatus" value={status} onChange={setStatus} options={[{ value: "", label: "Semua status" }, ...Object.entries(ROLL_STATUS).map(([value, label]) => ({ value, label }))]} placeholder="Semua status" />
        </div>
        <div className="w-full sm:w-40">
          <SimpleSelect id="rgrade" value={grade} onChange={setGrade} options={[{ value: "", label: "Semua grade" }, ...grades.map((g) => ({ value: g.code, label: g.name || g.code }))]} placeholder="Semua grade" />
        </div>
        <div className="w-full sm:w-36">
          <SimpleSelect id="rmachine" value={machine} onChange={setMachine} options={[{ value: "", label: "Semua mesin" }, ...[...looms].sort(byMachine).map((l) => ({ value: l.code, label: `Mesin ${l.code}` }))]} placeholder="Semua mesin" />
        </div>
        <Input className="w-full sm:w-32" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="No. roll" aria-label="Cari nomor roll" inputMode="numeric" />
        <span className="text-sm text-muted-foreground">
          {shown.length} roll · {formatNumber(Math.round(shown.reduce((s, r) => s + r.kg, 0)))} kg
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!shown.length}
          onClick={() =>
            exportRows(`Roll_loom_${status === "instock" ? "stok" : month}.xlsx`, "DATA", [
              { header: "No. roll", value: (r: Roll) => r.number },
              { header: "Tanggal", value: (r) => r.date, width: 12 },
              { header: "Grade", value: (r) => gradeOf.get(r.grade)?.name ?? r.grade },
              { header: "Mesin", value: (r) => r.machine },
              { header: "Kg", value: (r) => r.kg },
              { header: "Meter", value: (r) => r.metres },
              { header: "Lebar (m)", value: (r) => r.width },
              { header: "g/m²", value: (r) => r.gsm },
              { header: "Lokasi", value: (r) => r.location, width: 24 },
              { header: "Status", value: (r) => ROLL_STATUS[r.status] ?? r.status },
              { header: "Tanggal laminasi", value: (r) => r.issueDate, width: 14 },
              { header: "Catatan", value: (r) => [r.note, r.cancelReason].filter(Boolean).join(" · "), width: 30 },
            ], shown).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          Unduh Excel
        </Button>
        <Button onClick={() => setAdding(true)} disabled={!grades.length || !looms.length}>
          <PlusIcon />
          Roll baru
        </Button>
      </div>
      {(!grades.length || !looms.length) && <p className="text-sm text-warning">Isi dulu grade kain dan nomor mesin di tab Grade &amp; mesin.</p>}

      <DataTable
        columns={columns}
        loading={status === "instock" ? inStock.loading : inMonth.loading}
        error={status === "instock" ? inStock.error : inMonth.error}
        data={shown}
        empty="Belum ada roll."
        rowClassName={(r) => (r.status === "cancelled" ? "text-muted-foreground" : undefined)}
      />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-2xl">{adding && <RollForm grades={grades.filter((g) => g.active !== false)} looms={looms.filter((l) => l.active !== false)} onDone={() => setAdding(false)} />}</DialogContent>
      </Dialog>
      <ReasonDialog
        open={cancelling !== null}
        title={`Batalkan roll #${cancelling?.number ?? ""}`}
        description="Roll keluar dari stok kain loom tapi tetap ada di daftar dengan status Dibatalkan."
        confirmLabel="Batalkan roll"
        onClose={() => setCancelling(null)}
        onConfirm={async (reason) => {
          await cancelRoll(cancelling!.id, reason)
          toast.success(`Roll #${cancelling!.number} dibatalkan.`)
        }}
      />
    </div>
  )
}

function RollForm({ grades, looms, onDone }: { grades: ClothGrade[]; looms: Loom[]; onDone: () => void }) {
  const [date, setDate] = useState(today)
  const [shift, setShift] = useState<Shift | "">("")
  const [grade, setGrade] = useState("")
  const [machine, setMachine] = useState("")
  const [kg, setKg] = useState<number | null>(null)
  const [metres, setMetres] = useState<number | null>(null)
  const [width, setWidth] = useState<number | null>(LOOM_DEFAULTS.width)
  const [location, setLocation] = useState(LOOM_DEFAULTS.location)
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const g = grades.find((x) => x.code === grade)
  const gsm = gsmOf(kg, metres, width)
  const off = offStandard(gsm, g)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (off && !confirm(`Berat per m² ${formatNumber(gsm)} jauh dari standar ${g?.name} (${formatNumber(g?.weight)} ± ${formatNumber(g?.tolerance ?? 3)}). Tetap simpan?`)) return
    setError(null)
    setBusy(true)
    try {
      const number = await saveRoll({ date, shift, grade, machine, kg: kg ?? 0, metres: metres ?? 0, width: width ?? 0, location, note })
      toast.success(`Roll #${number} disimpan.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="min-w-0">
      <DialogHeader>
        <DialogTitle>Roll baru</DialogTitle>
        <DialogDescription>Nomor roll diberikan otomatis, melanjutkan nomor terakhir.</DialogDescription>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="rdate">Tanggal</FieldLabel>
          <Input id="rdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="rshift">Shift</FieldLabel>
          <SimpleSelect id="rshift" value={shift} onChange={(v) => setShift(v as Shift)} options={SHIFT_OPTIONS} placeholder="Pilih shift" />
        </Field>
        <Field>
          <FieldLabel htmlFor="rg">Grade kain</FieldLabel>
          <SimpleSelect id="rg" value={grade} onChange={setGrade} options={grades.map((x) => ({ value: x.code, label: `${x.name || x.code}${x.weight ? ` (standar ${formatNumber(x.weight)} g/m²)` : ""}` }))} placeholder="Pilih grade" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="rm">Nomor mesin</FieldLabel>
          <SimpleSelect id="rm" value={machine} onChange={setMachine} options={[...looms].sort(byMachine).map((l) => ({ value: l.code, label: `Mesin ${l.code}${l.name ? ` · ${l.name}` : ""}` }))} placeholder="Pilih mesin" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="rkg">Berat (kg)</FieldLabel>
          <NumberInput id="rkg" value={kg} onChange={setKg} placeholder="0" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="rmetres">Panjang (meter)</FieldLabel>
          <NumberInput id="rmetres" value={metres} onChange={setMetres} placeholder="0" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="rwidth">Lebar (m)</FieldLabel>
          <NumberInput id="rwidth" value={width} onChange={setWidth} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="rloc">Lokasi</FieldLabel>
          <Input id="rloc" value={location} onChange={(e) => setLocation(e.target.value)} />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="rnote">Catatan</FieldLabel>
          <Input id="rnote" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className={cn("sm:col-span-2 rounded-lg px-3 py-2 text-sm", off ? "bg-warning-soft text-warning" : "bg-muted/50")}>
          Berat per m²: <strong className="tabular-nums">{gsm == null ? "—" : `${formatNumber(gsm)} g/m²`}</strong>
          {g?.weight != null && ` · standar ${formatNumber(g.weight)} ± ${formatNumber(g.tolerance ?? 3)}`}
          {off && " · di luar standar!"}
        </div>
        {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Batal</DialogClose>
        <Button type="submit" disabled={busy}>
          {busy ? "Menyimpan…" : "Simpan roll"}
        </Button>
      </DialogFooter>
    </form>
  )
}

function Master({ grades, looms }: { grades: CollectionState<ClothGrade>; looms: CollectionState<Loom> }) {
  const [grade, setGrade] = useState<ClothGrade | "new" | null>(null)
  const [loom, setLoom] = useState<Loom | "new" | null>(null)

  const gradeColumns: Column<ClothGrade>[] = [
    { header: "Kode", cell: (g) => <span className="font-medium">{g.code}</span> },
    { header: "Nama", cell: (g) => g.name },
    { header: "Standar g/m²", cell: (g) => formatNumber(g.weight), className: "text-right tabular-nums" },
    { header: "Toleransi ±", cell: (g) => formatNumber(g.tolerance), className: "text-right tabular-nums" },
    { header: "Status", cell: (g) => g.active === false && <Badge variant="outline">Nonaktif</Badge> },
    {
      header: "",
      cell: (g) => (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => setGrade(g)}>
            <PencilIcon />
            Ubah
          </Button>
        </div>
      ),
    },
  ]
  const loomColumns: Column<Loom>[] = [
    { header: "No. mesin", cell: (l) => <span className="font-medium">{l.code}</span> },
    { header: "Nama", cell: (l) => l.name },
    { header: "Status", cell: (l) => l.active === false && <Badge variant="outline">Nonaktif</Badge> },
    {
      header: "",
      cell: (l) => (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => setLoom(l)}>
            <PencilIcon />
            Ubah
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-medium">Grade kain</h2>
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            onClick={async () => {
              try {
                const n = await addStandardGrades()
                toast.success(n ? `${n} grade standar ditambahkan.` : "Grade standar sudah lengkap.")
              } catch (err) {
                toast.error(err instanceof Error ? err.message : String(err))
              }
            }}
          >
            Tambah grade standar
          </Button>
          <Button size="sm" onClick={() => setGrade("new")}>
            <PlusIcon />
            Tambah grade
          </Button>
        </div>
        <DataTable columns={gradeColumns} {...grades} empty="Belum ada grade. Klik Tambah grade standar (F, G1, G2, M)." />
      </section>
      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h2 className="font-medium">Mesin loom</h2>
          <Button size="sm" className="ml-auto" onClick={() => setLoom("new")}>
            <PlusIcon />
            Tambah mesin
          </Button>
        </div>
        <DataTable columns={loomColumns} {...looms} data={[...looms.data].sort(byMachine)} empty="Belum ada mesin." />
      </section>

      <Dialog open={grade !== null} onOpenChange={(o) => !o && setGrade(null)}>
        <DialogContent className="sm:max-w-md">{grade && <GradeForm grade={grade === "new" ? null : grade} onDone={() => setGrade(null)} />}</DialogContent>
      </Dialog>
      <Dialog open={loom !== null} onOpenChange={(o) => !o && setLoom(null)}>
        <DialogContent className="sm:max-w-md">{loom && <LoomForm loom={loom === "new" ? null : loom} onDone={() => setLoom(null)} />}</DialogContent>
      </Dialog>
    </div>
  )
}

function GradeForm({ grade, onDone }: { grade: ClothGrade | null; onDone: () => void }) {
  const [code, setCode] = useState(grade?.code ?? "")
  const [name, setName] = useState(grade?.name ?? "")
  const [weight, setWeight] = useState<number | null>(grade?.weight ?? null)
  const [tolerance, setTolerance] = useState<number | null>(grade?.tolerance ?? 3)
  const [active, setActive] = useState(grade?.active !== false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await saveGrade({ code, name, weight, tolerance, active, ...(grade?.baseCloth && { baseCloth: grade.baseCloth }) }, !grade)
      toast.success(`Grade ${code.toUpperCase()} disimpan.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{grade ? `Ubah grade ${grade.code}` : "Tambah grade"}</DialogTitle>
      </DialogHeader>
      <div className="my-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="gcode">Kode</FieldLabel>
          <Input id="gcode" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="G1" disabled={!!grade} required />
          {!grade && <FieldDescription>Tidak bisa diubah setelah disimpan.</FieldDescription>}
        </Field>
        <Field>
          <FieldLabel htmlFor="gname">Nama</FieldLabel>
          <Input id="gname" value={name} onChange={(e) => setName(e.target.value)} placeholder="G1 54克" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="gweight">Standar (g/m²)</FieldLabel>
          <NumberInput id="gweight" value={weight} onChange={setWeight} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="gtol">Toleransi ± (g/m²)</FieldLabel>
          <NumberInput id="gtol" value={tolerance} onChange={setTolerance} required />
        </Field>
        {grade && (
          <Field orientation="horizontal" className="sm:col-span-2">
            <Checkbox id="gactive" checked={active} onCheckedChange={setActive} />
            <FieldLabel htmlFor="gactive">Aktif</FieldLabel>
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

function LoomForm({ loom, onDone }: { loom: Loom | null; onDone: () => void }) {
  const [code, setCode] = useState(loom?.code ?? "")
  const [name, setName] = useState(loom?.name ?? "")
  const [active, setActive] = useState(loom?.active !== false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await saveLoom({ code, name, active }, !loom)
      toast.success(`Mesin ${code.toUpperCase()} disimpan.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{loom ? `Ubah mesin ${loom.code}` : "Tambah mesin"}</DialogTitle>
      </DialogHeader>
      <div className="my-6 flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="lcode">Nomor mesin</FieldLabel>
          <Input id="lcode" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="12" disabled={!!loom} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="lname">Nama / keterangan</FieldLabel>
          <Input id="lname" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {loom && (
          <Field orientation="horizontal">
            <Checkbox id="lactive" checked={active} onCheckedChange={setActive} />
            <FieldLabel htmlFor="lactive">Aktif</FieldLabel>
          </Field>
        )}
        {error && <FieldError>{error}</FieldError>}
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
