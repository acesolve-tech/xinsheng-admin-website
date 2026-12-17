"use client"

import { useState } from "react"
import { XIcon } from "lucide-react"

import { MultiSelect } from "@/components/multi-select"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { useCollection } from "@/hooks/use-collection"
import { BANKS, bankLabel, type Bank } from "@/lib/bank-book"
import { SOURCE_LABELS, type Journal } from "@/lib/journal"
import { t } from "@/lib/i18n"

/** Filter key of a journal: `bank:{bank id}` for Jurnal buku bank, else its source kind (manual, opening, cogs). */
const keyOf = (j: Journal) => (j.source.kind === "bank" ? `bank:${j.source.bank}` : j.source.kind)

/**
 * Builds a report from some journals only: chosen bank accounts (e.g. only NR, or both REK PT) and/or
 * Jurnal umum, Saldo awal, HPP bulanan. Nothing picked = every journal. Each journal balances on its own,
 * so a filtered Neraca still balances. View-only: nothing is saved.
 */
export function useJournalFilter(all: Journal[]) {
  const banks = useCollection<Bank>(BANKS)
  const [picked, setPicked] = useState<string[]>([])
  // `label` stays Indonesian for the CSV / PDF exports; `shown` is the on-screen (translated) one.
  const choices: { value: string; label: string; shown: string; chip?: string }[] = [
    ...banks.data
      .filter((b) => b.active || picked.includes(`bank:${b.id}`))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((b) => ({ value: `bank:${b.id}`, label: `Bank ${bankLabel(b)}`, shown: t("Bank {bank}", { bank: bankLabel(b) }), chip: b.name })),
    ...(["manual", "opening", "cogs"] as const).map((k) => ({ value: k, label: SOURCE_LABELS[k], shown: t(SOURCE_LABELS[k]) })),
  ]
  const options = choices.map((o) => ({ value: o.value, label: o.shown, chip: o.chip }))
  const option = (v: string) => choices.find((o) => o.value === v)
  const filtered = picked.length > 0
  return {
    picked,
    setPicked,
    options,
    filtered,
    journals: filtered ? all.filter((j) => picked.includes(keyOf(j))) : all,
    /** Whether journals of this kind are in the report (e.g. HPP bulanan). */
    includes: (kind: string) => !filtered || picked.includes(kind),
    /** "Bank BCA NINING (5060544851), Jurnal umum" — Indonesian, for exports. */
    labels: picked.map((v) => option(v)?.label ?? v),
    /** The same in the UI language, for the screen. */
    shownLabels: picked.map((v) => option(v)?.shown ?? v),
    /** For file names: "-NR-REK_PT_2098", empty when not filtered. */
    slug: filtered ? `-${picked.map((v) => option(v)?.chip ?? option(v)?.label ?? v).join("-")}`.replace(/[^\w-]+/g, "_") : "",
  }
}

export type JournalFilter = ReturnType<typeof useJournalFilter>

/** The filter's multi-select ("Hitung dari rekening bank / jurnal"), a reset button and, when filtered, what it is built from. */
export function JournalFilterField({ filter, report, children }: { filter: JournalFilter; report: string; children?: React.ReactNode }) {
  return (
    <>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto]">
        <Field>
          <FieldLabel htmlFor="sources">{t("Hitung dari rekening bank / jurnal")}</FieldLabel>
          <MultiSelect id="sources" value={filter.picked} onChange={filter.setPicked} options={filter.options} placeholder={t("Semua (ketik untuk mencari rekening)")} />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          {children}
          {filter.filtered && (
            <Button variant="ghost" size="sm" onClick={() => filter.setPicked([])}>
              <XIcon />
              {t("Kembali ke semua")}
            </Button>
          )}
        </div>
      </div>
      {filter.filtered && (
        <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand">
          {t("{report} ini hanya dari: {sources}.", { report: t(report), sources: filter.shownLabels.join(", ") })}
        </p>
      )}
    </>
  )
}
