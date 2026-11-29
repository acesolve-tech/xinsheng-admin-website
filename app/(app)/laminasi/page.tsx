"use client"

import { Suspense, useState } from "react"
import { useSearchParams } from "next/navigation"
import { DownloadIcon, PlusIcon, ScanLineIcon, Undo2Icon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { DataTable, type Column } from "@/components/data-table"
import { MonthPicker } from "@/components/month-picker"
import { ReasonDialog } from "@/components/reason-dialog"
import { NumberInput } from "@/components/number-input"
import { SimpleSelect } from "@/components/simple-select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCollection } from "@/hooks/use-collection"
import { INVENTORY_ITEMS, itemLabel, type InventoryItem } from "@/lib/inventory"
import { SHIFT_OPTIONS, exportRows, monthRange, type Shift } from "@/lib/production"
import { CLOTH_GRADES, LAMINASI_ISSUES, MAX_ROLLS_PER_ISSUE, ROLLS, cancelLaminasi, isLaminasiItem, takeRolls, type ClothGrade, type LaminasiIssue, type Roll } from "@/lib/rolls"
import { cn, formatDay, formatNumber, today } from "@/lib/utils"

export default function LaminasiPage() {
  return (
    <Suspense>
      <Laminasi />
    </Suspense>
  )
}

type Totals = { rolls: number; kg: number; metres: number }

/** Rolls, kg and metres per grade. */
function perGrade(rolls: { grade: string; kg: number; metres: number }[]) {
  const out = new Map<string, Totals>()
  for (const r of rolls) {
    const t = out.get(r.grade) ?? { rolls: 0, kg: 0, metres: 0 }
    t.rolls++
    t.kg += r.kg
    t.metres += r.metres
    out.set(r.grade, t)
  }
  return [...out].sort(([a], [b]) => a.localeCompare(b))
}

function Laminasi() {
  const [month, setMonth] = useState(() => today().slice(0, 7))
  const [from, to] = monthRange(month)
  const issues = useCollection<LaminasiIssue>(LAMINASI_ISSUES, { where: [["date", ">=", from], ["date", "<", to]] })
  const inStock = useCollection<Roll>(ROLLS, { where: [["status", "==", "instock"]] })
  const grades = useCollection<ClothGrade>(CLOTH_GRADES, { orderBy: "code" })
  const items = useCollection<InventoryItem>(INVENTORY_ITEMS, { orderBy: "name" })
  const materials = items.data.filter(isLaminasiItem)
  const [search, setSearch] = useState(useSearchParams().get("q") ?? "")
  const [adding, setAdding] = useState(false)
  const [cancelling, setCancelling] = useState<LaminasiIssue | null>(null)
  const gradeName = (code: string) => grades.data.find((g) => g.code === code)?.name || code

  const q = search.trim().toLowerCase()
  const shown = issues.data
    .filter((i) => !q || i.number.toLowerCase().includes(q) || i.rolls.some((r) => String(r.number) === q))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  const taken = shown.filter((i) => i.status === "taken")

  // Per day: rolls, kg and metres (cancelled takes left out), shown as the list's group headings.
  const days = new Map<string, { rolls: number; kg: number; metres: number }>()
  for (const i of taken) {
    const d = days.get(i.date) ?? { rolls: 0, kg: 0, metres: 0 }
    days.set(i.date, { rolls: d.rolls + i.rolls.length, kg: d.kg + i.totalKg, metres: d.metres + i.totalMetres })
  }
  const dayHeading = (date: string) => {
    const d = days.get(date)
    return d ? `${formatDay(date)} · ${d.rolls} roll · ${formatNumber(Math.round(d.kg))} kg · ${formatNumber(Math.round(d.metres))} m` : formatDay(date)
  }

  const columns: Column<LaminasiIssue>[] = [
    {
      header: "No.",
      cell: (i) => (
        <div>
          <div className="font-medium whitespace-nowrap">{i.number}</div>
          <div className="text-xs text-muted-foreground">Shift {i.shift}</div>
        </div>
      ),
    },
    { header: "Roll", cell: (i) => <span className="text-sm whitespace-normal">{i.rolls.map((r) => `#${r.number}`).join(", ")}</span> },
    {
      header: "Per grade",
      cell: (i) => (
        <div className="text-xs">
          {perGrade(i.rolls).map(([g, t]) => (
            <div key={g}>
              {gradeName(g)}: {t.rolls} roll · {formatNumber(Math.round(t.kg))} kg
            </div>
          ))}
        </div>
      ),
      className: "hidden md:table-cell",
    },
    { header: "Kg", cell: (i) => formatNumber(i.totalKg), className: "text-right tabular-nums" },
    { header: "Meter", cell: (i) => formatNumber(i.totalMetres), className: "hidden text-right tabular-nums sm:table-cell" },
    { header: "Bahan", cell: (i) => i.material && <span className="text-xs">{itemLabel(i.material)}: {formatNumber(i.material.qty)} kg</span>, className: "hidden lg:table-cell" },
    {
      header: "Status",
      cell: (i) =>
        i.status === "cancelled" ? (
          <div>
            <Badge variant="outline">Dibatalkan</Badge>
            <div className="mt-1 text-xs text-muted-foreground">{i.cancelReason}</div>
          </div>
        ) : (
          <Badge variant="brand">Ke laminasi</Badge>
        ),
    },
    {
      header: "",
      cell: (i) =>
        i.status === "taken" && (
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={() => setCancelling(i)}>
              <Undo2Icon />
              Batalkan
            </Button>
          </div>
        ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker month={month} onChange={setMonth} />
        <Input className="w-full sm:w-56" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari no. LAM atau no. roll" aria-label="Cari pengambilan" />
        <span className="text-sm text-muted-foreground">
          {taken.reduce((s, i) => s + i.rolls.length, 0)} roll · {formatNumber(Math.round(taken.reduce((s, i) => s + i.totalKg, 0)))} kg diambil · {inStock.data.length} roll di stok
        </span>
        <Button
          variant="outline"
          className="sm:ml-auto"
          disabled={!taken.length}
          onClick={() =>
            exportRows(
              `Laminasi_${month}.xlsx`,
              "LAMINASI",
              [
                { header: "No.", value: (r: { i: LaminasiIssue; r: LaminasiIssue["rolls"][number] }) => r.i.number, width: 16 },
                { header: "Tanggal", value: (r) => r.i.date, width: 12 },
                { header: "Shift", value: (r) => r.i.shift, width: 8 },
                { header: "No. roll", value: (r) => r.r.number },
                { header: "Grade", value: (r) => gradeName(r.r.grade) },
                { header: "Kg", value: (r) => r.r.kg },
                { header: "Meter", value: (r) => r.r.metres },
              ],
              taken.flatMap((i) => i.rolls.map((r) => ({ i, r })))
            ).catch((err) => toast.error(err.message))
          }
        >
          <DownloadIcon />
          Unduh Excel
        </Button>
        <Button onClick={() => setAdding(true)} disabled={!inStock.data.length}>
          <PlusIcon />
          Ambil roll
        </Button>
      </div>

      <DataTable columns={columns} {...issues} data={shown} groupBy={(i) => dayHeading(i.date)} empty="Belum ada roll diambil Laminasi bulan ini." rowClassName={(i) => (i.status === "cancelled" ? "text-muted-foreground" : undefined)} />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-3xl">{adding && <TakeForm rolls={inStock.data} materials={materials} gradeName={gradeName} onDone={() => setAdding(false)} />}</DialogContent>
      </Dialog>
      <ReasonDialog
        open={cancelling !== null}
        title={`Batalkan ${cancelling?.number ?? ""}`}
        description={`${cancelling?.rolls.length ?? 0} roll kembali ke stok kain loom${cancelling?.material ? ` dan ${formatNumber(cancelling.material.qty)} kg ${cancelling.material.code} kembali ke stok bahan baku` : ""}. Catatan pengambilan tetap ada dengan status Dibatalkan.`}
        confirmLabel="Batalkan pengambilan"
        onClose={() => setCancelling(null)}
        onConfirm={async (reason) => {
          await cancelLaminasi(cancelling!.id, reason)
          toast.success(`${cancelling!.number} dibatalkan; roll kembali ke stok.`)
        }}
      />
    </div>
  )
}

/** Pick rolls by typing / scanning the roll number (Enter adds it) or ticking them in the list. */
function TakeForm({ rolls, materials, gradeName, onDone }: { rolls: Roll[]; materials: InventoryItem[]; gradeName: (code: string) => string; onDone: () => void }) {
  const [date, setDate] = useState(today)
  const [shift, setShift] = useState<Shift | "">("")
  const [picked, setPicked] = useState<string[]>([])
  const [scan, setScan] = useState("")
  const [grade, setGrade] = useState("")
  const [material, setMaterial] = useState("")
  const [materialKg, setMaterialKg] = useState<number | null>(null)
  const materialItem = materials.find((m) => m.id === material)
  const materialShort = materialItem && materialKg != null && materialKg > materialItem.stock
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const byId = new Map(rolls.map((r) => [r.id, r]))
  const chosen = picked.map((id) => byId.get(id)).filter((r): r is Roll => !!r)
  const list = rolls.filter((r) => !grade || r.grade === grade).sort((a, b) => a.number - b.number)
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  function addScanned() {
    const n = scan.trim().replace(/^#/, "")
    if (!n) return
    const roll = rolls.find((r) => String(r.number) === n)
    if (!roll) toast.error(`Roll ${n} tidak ada di stok.`)
    else if (picked.includes(roll.id)) toast.info(`Roll ${n} sudah dipilih.`)
    else setPicked((p) => [...p, roll.id])
    setScan("")
  }

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const number = await takeRolls({ date, shift, rolls: picked, material, materialKg })
      toast.success(`${number}: ${chosen.length} roll diambil Laminasi.`)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Ambil roll untuk Laminasi</DialogTitle>
        <DialogDescription>Roll yang dipilih keluar dari stok kain loom (status Ke laminasi).</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="ldate">Tanggal</FieldLabel>
          <Input id="ldate" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="lshift">Shift</FieldLabel>
          <SimpleSelect id="lshift" value={shift} onChange={(v) => setShift(v as Shift)} options={SHIFT_OPTIONS} placeholder="Pilih shift" required />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="scan">Ketik atau scan nomor roll, lalu Enter</FieldLabel>
          <div className="flex gap-2">
            <Input
              id="scan"
              value={scan}
              onChange={(e) => setScan(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  addScanned()
                }
              }}
              inputMode="numeric"
              placeholder="421"
              autoFocus
            />
            <Button type="button" variant="outline" onClick={addScanned}>
              <ScanLineIcon />
              Tambah
            </Button>
          </div>
        </Field>
      </div>

      {chosen.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg bg-brand-soft/40 px-3 py-2 text-sm">
          <div className="flex flex-wrap gap-1">
            {chosen.map((r) => (
              <Button key={r.id} type="button" size="sm" variant="outline" onClick={() => toggle(r.id)} aria-label={`Hapus roll ${r.number}`}>
                #{r.number}
                <XIcon />
              </Button>
            ))}
          </div>
          <div>
            <strong>{chosen.length} roll</strong> · {formatNumber(Math.round(chosen.reduce((s, r) => s + r.kg, 0)))} kg · {formatNumber(Math.round(chosen.reduce((s, r) => s + r.metres, 0)))} m —{" "}
            {perGrade(chosen).map(([g, t]) => `${gradeName(g)} ${t.rolls}`).join(", ")}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Roll di stok</span>
        <div className="w-full sm:w-44">
          <SimpleSelect id="lgrade" value={grade} onChange={setGrade} options={[{ value: "", label: "Semua grade" }, ...[...new Set(rolls.map((r) => r.grade))].sort().map((g) => ({ value: g, label: gradeName(g) }))]} placeholder="Semua grade" />
        </div>
      </div>
      <div className="max-h-[40dvh] overflow-y-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-background">
            <tr className="border-b text-left text-muted-foreground">
              <th className="w-10 px-3 py-2" />
              <th className="px-3 py-2 font-medium">Roll</th>
              <th className="px-3 py-2 font-medium">Grade</th>
              <th className="px-3 py-2 font-medium">Mesin</th>
              <th className="px-3 py-2 text-right font-medium">Kg</th>
              <th className="px-3 py-2 text-right font-medium">Meter</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className={cn("cursor-pointer border-b last:border-0", picked.includes(r.id) && "bg-brand-soft/40")} onClick={() => toggle(r.id)}>
                <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}>
                  <Checkbox checked={picked.includes(r.id)} onCheckedChange={() => toggle(r.id)} aria-label={`Pilih roll ${r.number}`} />
                </td>
                <td className="px-3 py-1.5 font-medium">
                  #{r.number} <span className="text-xs font-normal text-muted-foreground">{formatDay(r.date)}</span>
                </td>
                <td className="px-3 py-1.5">{gradeName(r.grade)}</td>
                <td className="px-3 py-1.5">{r.machine}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatNumber(r.kg)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{formatNumber(r.metres)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="lmat">Bahan Laminasi</FieldLabel>
          <SimpleSelect
            id="lmat"
            value={material}
            onChange={setMaterial}
            options={[{ value: "", label: "— Tidak ada —" }, ...materials.map((m) => ({ value: m.id, label: `${itemLabel(m)} (stok ${formatNumber(m.stock)} ${m.unit})` }))]}
            placeholder="— Tidak ada —"
          />
          <FieldDescription>Boleh kosong. Bahan baku departemen Laminasi (BB30001 / BB30002).</FieldDescription>
        </Field>
        {material && (
          <Field>
            <FieldLabel htmlFor="lmatkg">Kg bahan</FieldLabel>
            <NumberInput id="lmatkg" value={materialKg} onChange={setMaterialKg} placeholder="0" required />
            {materialShort && (
              <p className="text-xs text-destructive">
                Stok {materialItem.code || materialItem.name} tidak cukup. Tersedia {formatNumber(materialItem.stock)} {materialItem.unit}, diminta {formatNumber(materialKg)} {materialItem.unit}.
              </p>
            )}
          </Field>
        )}
      </div>
      {chosen.length > MAX_ROLLS_PER_ISSUE && <FieldError>Maksimal {MAX_ROLLS_PER_ISSUE} roll sekali simpan.</FieldError>}
      {error && <FieldError>{error}</FieldError>}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Batal</DialogClose>
        <Button type="submit" disabled={busy || !chosen.length || chosen.length > MAX_ROLLS_PER_ISSUE || !!materialShort}>
          {busy ? "Menyimpan…" : `Simpan ${chosen.length} roll`}
        </Button>
      </DialogFooter>
    </form>
  )
}
