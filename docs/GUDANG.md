# Xinsheng: Gudang (inventory) — production flow

How stock moves through the factory and how the website records it.

- Based on the client's warehouse Excel files and the production flow from the client:
  **Extruder → Loom → Laminasi → Packing**.
- **Quantities only** (kg, roll, meter). Gudang pages never create, change or cancel journals, and journals never
  create stock movements.
- UI text is Indonesian; code and field names are English, as in the rest of the project.

---

## 1. Flow

```
 TRUCK ARRIVES      WASHING          EXTRUDER          LOOM              LAMINASI           PACKING
     │                 │                │                │                  │                  │
 1. Weigh ──────► 2. Dirty→clean ──► 3. Material out ─► 4. Cloth roll ──► 5. Roll used ─────► 6. Finished rolls
 (Stok bahan       (Stok bahan       (Extruder)        (Loom)            (Laminasi)         (Packing)
  baku)             baku)
     ▼                 ▼                ▼                ▼                  ▼                  ▼
 Raw material ↑    Dirty ↓ Clean ↑   Raw material ↓    Loom cloth ↑      Loom cloth ↓       Finished goods ↑

                                  7. Every movement is shown in Riwayat stok
```

| Stock | Unit | Increases at | Decreases at |
|---|---|---|---|
| **Bahan baku** (raw material, per BB item) | kg | 1 Truk masuk, 2 Cuci (clean item) | 2 Cuci (dirty item), 3 Extruder |
| **Kain loom** (woven cloth, per roll) | roll, kg, m | 4 Loom | 5 Laminasi |
| **Barang jadi** (finished tarpaulin, per product) | roll, GW kg, NW kg | 6 Packing | — (delivery is out of scope for now) |

---

## 2. Pages (Gudang menu)

| # | Page | Route | Flow step |
|---|---|---|---|
| 1 | Stok bahan baku (tabs Stok, Truk masuk, Cuci / recycle) | `/inventory`, `?tab=truk`, `?tab=cuci` | 1, 2 |
| 2 | Extruder | `/extruder` | 3 |
| 3 | Loom (tabs Roll kain loom, Grade & mesin) | `/loom` | 4 |
| 4 | Laminasi | `/laminasi` | 5 |
| 5 | Packing (tabs Packing, Stok barang jadi, Produk) | `/packing` | 6 |
| 6 | Riwayat stok (tabs Bahan baku, Kain loom, Barang jadi) | `/inventory-movements` | 7 |
| 7 | Nilai persediaan | `/inventory-value` | — |
| 8 | Departemen ("Tambah departemen produksi" adds Extruder, Loom, Laminasi, Packing) | `/departments` | — |

---

## 3. What each page does

**Truk masuk.** Truck arrives: date, plate, driver, container (optional), supplier, BB item, time in, weight 1,
moisture % (optional), notes → "Truk di lokasi", no stock change. Truck leaves: weight 2 → net = weight 1 − weight 2,
raw material + net. Both weights can be entered at once. A truck on site can be edited or cancelled with a reason.
Number `TM/YY` + month letter + 5 digits. Warnings: weight 2 > weight 1, net > 40.000 kg (a net ≤ 0 can't be
stocked).

**Cuci / recycle.** Type Cuci (CC/…) or Recycle (RC/…); dirty input lines (item + kg); clean output item (suggested
from the dirty item's "Setelah dicuci menjadi"), clean kg, wet kg (optional), shrinkage reason. Shrinkage =
input − clean, % = shrinkage ÷ input × 100. Dirty items − kg, clean item + clean kg.

**Days of cover** (Stok tab): raw stock in kg (active, not "Kotor") ÷ Extruder target = "cukup untuk X hari", amber
below the set number of days. Items have condition, "after washing becomes" and minimum stock (amber badge below it).

**Extruder.** Date, shift (A / B / A&B), lines of BB item + kg (stock shown). Raw material − per line, never below
zero. `OUT/…`. Today vs target (default 15.000 kg/day, editable with the cover warning days), daily bar chart for the
month, list filtered by month and item, Excel export. Department EXTRUDER.

**Loom.** Date, shift (optional), grade, machine, kg, metres, width (4,13 m), location ("Lamination/覆膜挺布"),
note. g/m² = kg × 1000 ÷ (m × width), highlighted outside the grade's standard ± tolerance (default 3). Roll number
continues `counters/ROLL` (the removed version's 420 imported rolls read again). Stock cards per grade, roll list
filtered by status, grade, month, machine. A roll in stock can be cancelled with a reason. Grades (standard F 45,
G1 54, G2 58, M 78) and machines on the Grade & mesin tab.

**Laminasi.** Date, shift, rolls in stock picked by typing / scanning the roll number (Enter) or ticking them. Rolls
become "Ke laminasi" with out date and `LAM/…` number. Daily summary per grade. A take can be cancelled with a reason:
its rolls go back in stock.

**Packing.** Date, shift, product, rolls, GW / NW (default rolls × product weights, editable), sticker, packing GW,
over %, remarks → Barang jadi + rolls (and GW / NW), `PCK/…`. Stock per product filtered by type and colour. Koreksi
(`KBJ/…`) adds or removes rolls with a reason. Products tab: code, loom base cloth, type, size, colour id / zh, gross,
paper core, net kg, print (the removed version's `products` read again).

**Riwayat stok.** Read-only, per stock type: date, item / grade / product, movement type, document no. (click to
open), department, shift, in / out, user; filters and Excel export.

---

## 4. Rules

- Gudang pages only move quantities; **no journals**.
- Raw material changes only through `move()` / `saveMovements` (all or nothing, never below zero). Movements and
  production documents are never edited or deleted; a mistake is fixed with an opposite movement, a Koreksi or a
  cancel (trucks on site, rolls in stock, Laminasi takes).
- **One source of stock-in:** raw material increases only from Truk masuk (and Cuci output). If account 105101 is
  linked to inventory (`accounts.link = "inventory"`), a purchase journal on 105101 adds stock a second time. Remove
  that link (or never use a linked account in purchase journals) before Truk masuk goes live.
- Every new collection has its own rule in `firestore.rules`; every change appears in Riwayat perubahan; every page
  has a "Cara pakai" entry in `lib/page-guides.ts`.

---

## 5. Implementation notes

| Data | Where |
|---|---|
| Truk masuk | `truckWeighings/{auto id}` (`lib/truck.ts`) |
| Cuci / recycle | `processRuns/{auto id}` (`lib/processing.ts`) |
| Extruder | `extruderIssues/{auto id}` (`lib/extruder.ts`) |
| Raw-material movements | `inventoryMovements` with `kind`, `ref`, `department`, `shift` |
| Rolls, grades, machines, Laminasi | `rolls/{number}`, `clothGrades/{code}`, `looms/{code}`, `laminasiIssues/{auto id}` (`lib/rolls.ts`) |
| Products, finished-goods movements | `products/{code}` (`fgRolls`, `fgGw`, `fgNw`), `finishedMovements/{auto id}` (`lib/finished-goods.ts`) |
| Numbers | `counters/{TM|CC|RC|OUT|LAM|PCK|KBJ}-YYYY-MM`, `counters/ROLL` |
| Settings | `settings/production` (Extruder target, cover warning days) |

- **Costing:** Cuci / recycle outs are not production usage (HPP bulanan); the clean output carries the value its
  dirty inputs gave up. Extruder outs are usage. Truk masuk ins have no rupiah value (quantities only), so they are
  valued at the item's current average.
- **Data uji:** Truk masuk / Cuci / Extruder documents of UJI items are saved with `test: true` and deleted with the
  test data. Rolls, Laminasi and Packing have no UJI marking yet.
- **Not built yet:** month lock (the app has none yet), Excel imports of the history (section 6), Laminasi output.

---

## 6. Source data (Excel)

| File | Sheet | Rows | Used for |
|---|---|---|---|
| Laporan_Bahan_Baku-September.xlsx | SUPPLIER | 2–8 | suppliers (Truk masuk) |
| | KODE | 2–17 | 12 BB raw materials |
| | TIMBANGAN | 5–209 | Truk masuk (205 trucks, May–Sep 2026) |
| | HASIL CUCI / RECYCLE | 5–133 / 5–95 | Cuci / recycle output |
| | OUT | 6–735 | Extruder issues by date, shift (729 lines) |
| | 2026-05 … 2026-09 | 6–21 | monthly stock per material (check only) |
| Laporan_Kain_Loom-September.xlsx | DATA | 3–422 | Loom rolls (420): date, grade, machine, kg, m, g/m², status |
| | LAP1 / LAP2 | 5–9 | stock per grade (check only) |
| TYPE_TERPAL_DAN_BAHAN_BAKU.xlsx | TERPAL | 3–130 | products (123) |
| STOCK_TERPAL-202511020_TERBARU.xlsx | IN | 3–10496 | Packing history |
| | STOCK, SUM | — | finished-goods stock per product (check only) |

At go-live, count loom rolls and finished rolls physically and enter them as opening stock (Loom: Roll baru;
Packing: Koreksi stok).

---

## 7. To confirm with the factory

1. "± 15.000 bahan baku yang dibutuhkan": **kg per day** for the Extruder? (built as kg/day, editable)
2. Is dirty material sent to washing recorded as an Extruder issue (as in the Excel OUT sheet) or only in Cuci?
3. Does Laminasi record its own output, or is the first count at Packing?
4. How are loom rolls identified when Laminasi takes them (roll number label, QR)? (typing and scanner-as-keyboard work)
