/**
 * The full-screen "please wait" overlay (`components/busy-overlay.tsx`). Anything slow runs through
 * `withBusy(label, fn)`: while it runs the overlay blocks clicks and typing, so nobody starts a second
 * action on the same data. Every write in `lib/db.ts` already does; wrap other slow work (reading a big
 * file, a loop of writes) so the overlay stays up for the whole of it. Nested calls keep the outer label.
 */

const labels: string[] = []
let shown: string | null = null
let hideTimer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

const emit = () => listeners.forEach((l) => l())

export const subscribeBusy = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The label on screen, or null when nothing is running. */
export const busyLabel = () => shown

export async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T> {
  labels.push(label)
  clearTimeout(hideTimer)
  if (shown !== labels[0]) {
    shown = labels[0]
    emit()
  }
  try {
    return await fn()
  } finally {
    labels.splice(labels.lastIndexOf(label), 1)
    // A short grace period, so back-to-back steps (chunked saves) don't make the overlay flicker.
    if (!labels.length)
      hideTimer = setTimeout(() => {
        if (labels.length) return
        shown = null
        emit()
      }, 250)
  }
}
