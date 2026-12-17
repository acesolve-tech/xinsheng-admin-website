"use client"

import { Fragment } from "react"

import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from "@/components/ui/combobox"
import { cn } from "@/lib/utils"
import { t } from "@/lib/i18n"

type Option = { value: string; label: string; chip?: string }

type Props = {
  id: string
  value: string[]
  onChange: (value: string[]) => void
  options: Option[]
  placeholder?: string
  className?: string
}

/** Several choices from a list: picked ones show as removable chips, typing searches the list. `chip` = shorter chip text. */
export function MultiSelect({ id, value, onChange, options, placeholder, className }: Props) {
  const anchor = useComboboxAnchor()
  const byValue = new Map(options.map((o) => [o.value, o]))
  const selected = value.map((v) => byValue.get(v) ?? { value: v, label: v })

  return (
    <Combobox
      multiple
      items={options}
      value={selected}
      onValueChange={(os: Option[]) => onChange(os.map((o) => o.value))}
      itemToStringLabel={(o: Option) => o.label}
      isItemEqualToValue={(a: Option, b: Option) => a.value === b.value}
    >
      <ComboboxChips ref={anchor} className={cn("w-full", className)}>
        <ComboboxValue>
          {(os: Option[]) => (
            <Fragment>
              {os.map((o) => (
                <ComboboxChip key={o.value}>{o.chip ?? o.label}</ComboboxChip>
              ))}
              <ComboboxChipsInput id={id} placeholder={os.length ? "" : (placeholder ?? t("Pilih…"))} />
            </Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>{t("Tidak ditemukan.")}</ComboboxEmpty>
        <ComboboxList>
          {(o: Option) => (
            <ComboboxItem key={o.value} value={o}>
              {o.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
