import { getApp, getApps, initializeApp } from "firebase/app"
import { connectAuthEmulator, getAuth, signOut } from "firebase/auth"
import {
  clearIndexedDbPersistence,
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  type Firestore,
} from "firebase/firestore"

// Each key must be referenced directly so Next.js can inline it into the client bundle.
const app = getApps().length
  ? getApp()
  : initializeApp({
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    })

const emulator = process.env.NEXT_PUBLIC_FIREBASE_EMULATOR === "1"

/**
 * In the browser Firestore keeps a local copy (IndexedDB, shared by open tabs). A listener that starts
 * again (another page, a refresh) then only downloads the documents that changed instead of the whole
 * collection, which keeps the read quota low. `useCollection` still waits for the server to confirm the
 * data before showing it, so the cache never shows out-of-date numbers. The server render and the
 * emulators keep the plain in-memory cache.
 */
function makeDb(): Firestore {
  if (typeof window === "undefined" || emulator) return getFirestore(app)
  try {
    return initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
  } catch {
    // Already initialized (hot reload in development).
    return getFirestore(app)
  }
}

export const auth = getAuth(app)
export const db = makeDb()

// Local development only: NEXT_PUBLIC_FIREBASE_EMULATOR=1 talks to the Firebase emulators instead of the real project.
if (emulator && !(globalThis as { __emulators?: boolean }).__emulators) {
  ;(globalThis as { __emulators?: boolean }).__emulators = true
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true })
  connectFirestoreEmulator(db, "127.0.0.1", 8080)
}

/**
 * Signs out and deletes the local copy of the data, so the next person on this device (shared PC,
 * phone) can't read it from the browser. Ends with a full page load because Firestore can't be used
 * after `terminate`.
 */
export async function signOutAndClear() {
  await signOut(auth)
  try {
    await terminate(db)
    await clearIndexedDbPersistence(db)
  } catch (err) {
    // Another tab still holds the cache open; it is cleared the next time this is possible.
    console.warn("Local data could not be cleared:", err)
  }
  // A full page load on purpose: the terminated Firestore instance can't be reused by client navigation.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/login")
}
