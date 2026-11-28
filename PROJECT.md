# Xinsheng: project overview

Xinsheng is a web app for a tarpaulin factory. It replaces the Excel workbooks the factory used for
accounting and its raw-material warehouse. The app covers the chart of accounts, bank books and their
journals, the general ledger and reports, raw-material stock, inventory value and monthly cost of goods
(HPP).

- **Users:** factory and office staff. They are not technical and often use phones.
- **Language:** every screen, button and message is in Indonesian. Code, comments and database field
  names are in English.
- **No backend:** a Next.js app that talks to Firebase (Authentication + Firestore) straight from the
  browser. `firestore.rules` is the only real security.

> `README.md` still describes an older, larger version of the app that was cut back on 2026-11-05. That
> version's features are recorded in `docs/FEATURES.md` and its code is in git commit `adfcd6e`. This file
> describes the app as it is now.

---

## Tech stack

| Area | Choice |
|---|---|
| Framework | Next.js 16.4.6 (App Router, Turbopack, `cacheComponents` and `partialPrefetching` on) |
| UI | React 19, TypeScript, Tailwind CSS 4, shadcn/ui (base-ui flavour), lucide icons, `sonner` toasts |
| Data | Firebase 13: Authentication (email + password) and Cloud Firestore, client SDK only |
| Excel | `read-excel-file` (imports), `write-excel-file` (templates and exports) |
| Hosting | VPS with pm2, deployed by GitHub Actions on every push to `main` |

---

## Running it locally

```bash
npm install
cp .env.example .env.local   # fill in the Firebase web config
npm run dev                  # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run dev` | Development server on port 3000 |
| `npm run build` | Production build (also type-checks) |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |

**Environment variables** (`.env.local`). Get these from Firebase console → Project settings → Your apps → Web
app:

```
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
```

These keys are public by design. Access is controlled by `firestore.rules`, and the project has no server
secrets.

**"Upgrade Next.js" message:** `next dev` checks for known security problems in Next.js. If it finds any, it
prints an upgrade recommendation and stops. Fix it by updating `next` and `eslint-config-next` to the latest
patch version (`npm install next@<version> eslint-config-next@<version>`). Don't just run the command again.

---

## First-time setup

1. **Firebase:** turn on Email/Password sign-in, create the Firestore database and publish `firestore.rules`
   (Firestore → Rules).
2. **Users:** create them in Authentication → Users (the app has no sign-up page). Each user gets a
   `users/{uid}` profile on first login.
3. **First Developer:** in Firestore → `users` → your document, add the field `role` = `developer`. After
   that, roles are managed on the **Pengguna** page.

### Roles

| Role | Rank | Can do |
|---|---|---|
| `developer` | highest | Everything, including Data uji. Nobody can change a Developer |
| `master` | | Everything. Can change Admin and Staff |
| `admin` | | Admin-only actions |
| Staff (empty) | lowest | Normal pages |

A role can only be changed by a Master or Developer, only for a user ranked below them, and only to a role
below their own. `roleRank()` in `components/auth-provider.tsx` and `rank()` in `firestore.rules` must stay
in sync.

---

## Pages

`/` redirects to `/accounts`. Every page shows a hideable **Cara pakai** guide (written in
`lib/page-guides.ts`).

| Section | Page | Route | Purpose |
|---|---|---|---|
| Keuangan | Daftar akun | `/accounts` | Chart of accounts (6-digit numbers, names in id/en/zh, type, report line). Import from the client's COA workbook |
| | Baris laporan | `/report-lines` | Balance-sheet (NR..) and P&L (LR..) lines that accounts add up into |
| | Saldo awal | `/opening-balances` | Opening balances journal (`SALDO-AWAL`) |
| | Buku bank | `/bank` | Bank accounts and their transactions, BBM/BBK voucher numbers. Import from the BANK BOOK workbook |
| | Jurnal buku bank | `/bank-journal` | Set the contra account for each bank row, then journal each voucher. Contra accounts can also be filled from an Excel template |
| | Jurnal umum | `/journals` | Manual journals (JV.YY.MM.NNNN) |
| | Buku besar | `/ledger` | General ledger per account |
| | Neraca saldo | `/trial-balance` | Trial balance |
| Gudang | Stok bahan baku | `/inventory` | Raw-material items and live stock, days of cover; tabs Truk masuk (truck weighing) and Cuci / recycle. Excel import |
| | Extruder | `/extruder` | Raw material issued to the Extruder per shift, vs the daily target |
| | Loom | `/loom` | Woven cloth rolls off the looms; grades and machines |
| | Laminasi | `/laminasi` | Loom rolls taken by Laminasi |
| | Packing | `/packing` | Finished tarpaulin rolls; finished-goods stock; products |
| | Riwayat stok | `/inventory-movements` | Every movement of raw material, loom cloth and finished goods |
| | Nilai persediaan | `/inventory-value` | Stock value (moving average) compared with the ledger |
| | Departemen | `/departments` | Departments that items belong to |
| Laporan | HPP bulanan | `/cogs` | Monthly cost of goods: computes and posts the `HPP-YYYY-MM` journal |
| | Neraca | `/balance-sheet` | Balance sheet |
| | Laba rugi | `/profit-loss` | Profit & loss |
| Admin | Pengguna | `/users` | Users and roles |
| | Riwayat perubahan | `/logs` | Every change: who changed what, and when |
| | Data uji | `/test-data` | Developer only: find and delete test (UJI) data |

---

## How it works

### Writes and the change log
Every write goes through `lib/db.ts` (`addRecord`, `updateRecord`, `deleteRecord`, `transaction`). Each one
saves the change and a `logs` entry in the same Firestore transaction, and **Riwayat perubahan** shows these
entries. Documents that change together are saved in one transaction: they all save, or none of them do.
While a save runs, a full-screen "Menyimpan…" overlay blocks clicks and key presses.

### Reading data
`useCollection(path, { orderBy, desc, limit })` (`hooks/use-collection.ts`) gives live lists, which pages show
with `components/data-table.tsx`. The ledger is read only through `useLedger()`.

### Bank book → journals
1. Each bank (`banks`) is linked to its ledger account.
2. Rows in `bankTransactions` get a voucher number: `BBM` for money in, `BBK` for money out, numbered per
   bank and month. Rows with the same number form one voucher.
3. Each row gets a contra account (`contra`), which can't be the bank's own account.
4. Journaling a voucher creates one balanced `journals` doc and locks its rows. Cancelling the journal
   deletes it and unlocks the rows.

### Ledger
One `journals` collection with four sources (`source.kind`): `bank`, `manual`, `opening` and `cogs`. Journals
are never edited. To fix a mistake, cancel the journal (which deletes it) and enter it again. Neraca and Laba
rugi group accounts by their report line. Accounts without a report line are shown and flagged.

### Account links
An account can be linked to other data (`accounts.link`; for now only `"inventory"`).
`lib/account-links.ts` holds all of that link's logic: which account types are allowed, what blocks
journaling, and what journaling does to the linked data. For inventory, a debit is stock in and a credit is
stock out. Cancelling a journal undoes exactly those effects. Manual journals can't use inventory-linked
accounts.

### Gudang production flow
Truk masuk → Cuci / recycle → Extruder → Loom → Laminasi → Packing, quantities only (no journals). Details in
`docs/GUDANG.md`.

### Inventory and HPP
- Stock changes only through `saveMovements` (all or nothing, never below zero). Movements are never edited
  or deleted; a mistake is fixed with an opposite movement.
- Each item is valued at its moving weighted average (`lib/costing.ts`).
- HPP bulanan takes the month's usage and production costs into WIP (105201), then finished goods (105301),
  then cost of goods sold (510101), and posts the result as one journal.

### Test data (UJI)
Test records are marked `UJI` (bank account no. `UJI-…`, item code `UJI-…`, department code `UJI…`). The test
scenario is November 2025; its files are in `docs/data-uji/`. **Data uji** deletes the test data and
everything created from it, and leaves real data untouched.

---

## Project structure

```
app/
  layout.tsx              Root layout (fonts, auth provider, toaster)
  login/                  Login page
  (app)/                  Pages behind login, one folder per route
    layout.tsx            Sidebar shell + login guard + "Cara pakai" box
components/
  ui/                     shadcn/ui components
  app-sidebar.tsx         Navigation (`nav`), also sets the header title
  auth-provider.tsx       useAuth, roles, role hooks
  data-table.tsx          Table for live collections
  *-import.tsx            Excel import dialogs (accounts, bank, contra, inventory)
  busy-overlay.tsx        "Menyimpan…" overlay
hooks/                    use-collection, use-ledger, use-mobile
lib/
  firebase.ts             Firebase app, auth, db
  db.ts                   Logged writes and transactions
  accounts.ts report-lines.ts bank-book.ts journal.ts ledger.ts statements.ts
  account-links.ts        Rules for accounts linked to other data
  inventory.ts costing.ts departments.ts
  *-import.ts             Excel parsers
  page-guides.ts          "Cara pakai" text per page
  test-data.ts            UJI test-data cleanup
proxy.ts                  Redirects to /login when the signed-in cookie is missing (a hint, not security)
firestore.rules           Database security rules
docs/FEATURES.md          Removed features (reference for rebuilding)
docs/data-uji/            Test Excel files
AGENTS.md                 Full development conventions
.github/workflows/        VPS deployment
```

---

## Adding a page

1. Create `app/(app)/<name>/page.tsx`. All text is in Indonesian.
2. Add `{ title, url, icon }` under a section in `nav` in `components/app-sidebar.tsx`.
3. Add its purpose and steps to `lib/page-guides.ts`.
4. Write only through `lib/db.ts`, and show a `toast` on success or error.
5. Give every new collection its own rule in `firestore.rules`, because every other collection is closed.
   Then publish the rules.
6. Role-gated features must also allow Master and Developer. Use `useIsAdmin()` / `useCanManageRoles()`.
7. Follow the conventions: mobile-first layouts, `required` on mandatory inputs (the red `*` is added
   automatically), no preselected values in dropdowns that are saved.
8. Run `npm run build` and `npm run lint`.

See `AGENTS.md` for the complete rules.

---

## Deployment

Every push to `main` triggers `.github/workflows/deploy.yml`, which:

1. Builds on GitHub Actions (Node 22), using the Firebase config from repository secrets.
2. Uploads a tarball to the VPS at `/var/www/xinsheng/releases/<commit>`.
3. Runs `npm ci --omit=dev` there, points the `current` symlink at the new release and reloads pm2.
4. Health-checks `http://127.0.0.1:3005` on the server.

Required secrets: the six `NEXT_PUBLIC_FIREBASE_*` values, `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY_B64` and
`VPS_KNOWN_HOSTS`.

---

## Known limitations

- **Client-only security:** anyone signed in can call Firestore directly, limited only by
  `firestore.rules`. The change log covers writes made through the app, not writes made by someone else's own
  code.
- **Old data in Firestore:** the removed version's documents may still be there (`materials`,
  `stockMovements`, old-format `journals`). The new code uses different collection names and filters out old
  journals on purpose.
- **Remaining `npm audit` warnings:** one warning is for Firebase's `@grpc/grpc-js`, a server-side library
  that this browser-only app doesn't use. The only fix it offers would move Firebase back to an old version
  that breaks the app. The other is a moderate warning in the `shadcn` CLI.
