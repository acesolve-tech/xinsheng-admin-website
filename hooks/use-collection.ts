"use client"

import { useCallback, useEffect, useState, useSyncExternalStore } from "react"
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type QueryConstraint,
  type WhereFilterOp,
} from "firebase/firestore"

import { useAuth } from "@/components/auth-provider"
import { db } from "@/lib/firebase"

type Options = {
  orderBy?: string
  desc?: boolean
  limit?: number
  /** e.g. `[["status", "==", "onsite"]]` or a date range `[["date", ">=", from], ["date", "<", to]]`. */
  where?: [string, WhereFilterOp, unknown][]
  /** Don't query yet (e.g. a filter value isn't known). Stays in the loading state. */
  skip?: boolean
}

export type CollectionState<T> = {
  data: (T & { id: string })[]
  loading: boolean
  error: Error | null
}

/**
 * Shared live queries. Every component asking for the same query (same path, filters, order, limit)
 * uses one Firestore listener, and the listener stays open for a while after the last page using it
 * closes, so moving between pages (Laba rugi → Neraca → Laba rugi) costs no new reads. An open
 * listener is only charged for documents that change.
 *
 * Correctness: a query's data is shown only once the server has confirmed it (`fromCache` false).
 * Until then the page stays in its loading state, so the local cache (lib/firebase.ts) can never show
 * out-of-date figures. After that, changes from anyone arrive live as before.
 */
const KEEP_ALIVE_MS = 10 * 60_000

type Entry = {
  state: CollectionState<unknown>
  subscribers: Set<() => void>
  stop: (() => void) | null
  closeTimer: ReturnType<typeof setTimeout> | null
}

const LOADING: CollectionState<never> = { data: [], loading: true, error: null }
const entries = new Map<string, Entry>()

function open(key: string, path: string, constraints: QueryConstraint[]): Entry {
  let entry = entries.get(key)
  if (!entry) {
    entry = { state: LOADING, subscribers: new Set(), stop: null, closeTimer: null }
    entries.set(key, entry)
  }
  if (entry.closeTimer) {
    clearTimeout(entry.closeTimer)
    entry.closeTimer = null
  }
  if (!entry.stop) {
    const e = entry
    let confirmed = false
    const publish = (state: CollectionState<unknown>) => {
      e.state = state
      e.subscribers.forEach((notify) => notify())
    }
    e.stop = onSnapshot(
      query(collection(db, path), ...constraints),
      // Metadata changes tell us when cached data has been confirmed by the server.
      { includeMetadataChanges: true },
      (snap) => {
        if (!confirmed) {
          if (snap.metadata.fromCache) return
          confirmed = true
        } else if (snap.docChanges().length === 0) {
          // Only metadata changed (a save was acknowledged, connection state); the data is the same.
          return
        }
        publish({ data: snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })), loading: false, error: null })
      },
      (error) => {
        // The listener is closed by Firestore after an error; the next page that needs it starts a new one.
        e.stop = null
        publish({ ...e.state, loading: false, error })
      }
    )
  }
  return entry
}

function release(key: string, entry: Entry) {
  if (entry.subscribers.size || entry.closeTimer) return
  entry.closeTimer = setTimeout(() => {
    entry.closeTimer = null
    if (entry.subscribers.size) return
    entry.stop?.()
    entries.delete(key)
  }, KEEP_ALIVE_MS)
}

/** Live (realtime) view of a Firestore collection. Starts once a user is signed in. */
export function useCollection<T>(path: string, options: Options = {}) {
  const { orderBy: field, desc, limit: max } = options
  // Compared as text so a new array with the same filters doesn't resubscribe.
  const filters = JSON.stringify(options.where ?? [])
  const uid = useAuth().user?.uid
  const key = !uid || options.skip ? null : JSON.stringify([uid, path, filters, field ?? null, !!desc, max ?? null])

  const subscribe = useCallback(
    (notify: () => void) => {
      if (!key) return () => {}
      const constraints: QueryConstraint[] = (JSON.parse(filters) as NonNullable<Options["where"]>).map(([f, op, v]) => where(f, op, v))
      if (field) constraints.push(orderBy(field, desc ? "desc" : "asc"))
      if (max) constraints.push(limit(max))
      const entry = open(key, path, constraints)
      entry.subscribers.add(notify)
      return () => {
        entry.subscribers.delete(notify)
        release(key, entry)
      }
    },
    [key, path, filters, field, desc, max]
  )
  const getSnapshot = () => (key ? (entries.get(key)?.state ?? LOADING) : LOADING)

  return useSyncExternalStore(subscribe, getSnapshot, () => LOADING) as CollectionState<T>
}

/** Live view of one document; `data` is null while loading or when it doesn't exist. */
export function useDocument<T>(path: string, id: string | undefined) {
  const uid = useAuth().user?.uid
  const [state, setState] = useState<{ data: (T & { id: string }) | null; loading: boolean; error: Error | null }>({ data: null, loading: true, error: null })

  useEffect(() => {
    if (!uid || !id) return
    let confirmed = false
    return onSnapshot(
      doc(db, path, id),
      { includeMetadataChanges: true },
      (snap) => {
        // Same rule as useCollection: show it once the server has confirmed it.
        if (!confirmed && snap.metadata.fromCache) return
        confirmed = true
        setState({ data: snap.exists() ? { id: snap.id, ...(snap.data({ serverTimestamps: "estimate" }) as T) } : null, loading: false, error: null })
      },
      (error) => setState({ data: null, loading: false, error })
    )
  }, [uid, path, id])

  return state
}
