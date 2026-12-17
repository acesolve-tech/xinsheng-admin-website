"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { t } from "@/lib/i18n"

/** Asks for a reason before a cancel; `onConfirm` throws to show its error in the dialog. */
export function ReasonDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  description?: string
  confirmLabel: string
  onConfirm: (reason: string) => Promise<void>
  onClose: () => void
}) {
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await onConfirm(reason)
      setReason("")
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
    setBusy(false)
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <div className="my-6 flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="reason">{t("Alasan")}</FieldLabel>
              <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} required />
            </Field>
            {error && <FieldError>{error}</FieldError>}
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>{t("Batal")}</DialogClose>
            <Button type="submit" variant="destructive" disabled={busy || !reason.trim()}>
              {busy ? t("Menyimpan…") : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
