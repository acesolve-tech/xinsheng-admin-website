# Xinsheng: Gudang

Production flow from the client: **Extruder → Loom → Laminasi → Packing**.
Gudang pages record **quantities only** (kg, roll, meter) and **never create journals**.
Every field below comes from the client's Excel files (file · sheet · columns).

---

## Flow

```
Stok bahan baku ──► Extruder ──► Loom ──► Laminasi ──► Packing
 (truk masuk,        bahan        roll       roll         roll terpal
  cuci/recycle)      keluar       kain +     kain −       jadi +
   bahan baku +      bahan −
```

| Stock | Unit | Up | Down |
|---|---|---|---|
| Bahan baku | kg | Truk masuk, Cuci/recycle (bersih) | Cuci/recycle (kotor), Extruder |
| Kain loom | roll, kg, m | Loom | Laminasi |
| Barang jadi | roll, GW, NW | Packing | — |

---

## Pages (menu Gudang)

| # | Page | Route | Status |
|---|---|---|---|
| 1 | Stok bahan baku | `/inventory` | exists — add Truk masuk, Cuci/recycle |
| 2 | Extruder | `/extruder` | new |
| 3 | Loom | `/loom` | new |
| 4 | Laminasi | `/laminasi` | new |
| 5 | Packing | `/packing` | new |
| 6 | Riwayat stok | `/inventory-movements` | exists — show all three stocks |
| 7 | Nilai persediaan | `/inventory-value` | exists — no change |
| 8 | Departemen | `/departments` | exists — add Loom, Packing |

---

## 1. Stok bahan baku

**Source:** `Laporan_Bahan_Baku-September.xlsx`
- KODE (rows 2–17): A code · B type · C name · D unit · E department → 12 BB items
- SUPPLIER (rows 2–8): A code · B name → 7 suppliers
- TIMBANGAN (rows 5–209): truck weighings
- HASIL CUCI (rows 5–133) and RECYCLE (rows 5–95): washing / recycling output

**Truk masuk**
- Fields: date, plate no., driver, supplier, material, weight 1 (full), weight 2 (empty), notes.
- Net = weight 1 − weight 2 → bahan baku **+ net**.
- No. `TM/26K00001` (as TIMBANGAN column B).

**Cuci / recycle**
- Fields: date, dirty item + kg, clean item + kg, reason.
- Dirty **−**, clean **+**; shrinkage = dirty kg − clean kg.
- Item pairs: BB20003 → BB20004, BB40001 → BB40002, BB50001 → BB50002.

**Item fields to add:** department (Extruder / Laminasi), condition (kotor / bersih), "after washing becomes".

---

## 2. Extruder

**Source:** `Laporan_Bahan_Baku-September.xlsx` → OUT (rows 6–735): C date · D shift · E department · F material
code · H name · J kg. All rows are department EXTRUDER, shift A&B.

**Page**
- Form: date, shift, lines of material + kg.
- Today's total vs **target ± 15.000 kg** (client note; Excel average Sep 2026 ≈ 12.000–16.000 kg/day).
- List per day; filter month, material; export Excel.

**Stock:** bahan baku **−** (never below zero). Dirty items are not offered (they go through Cuci).

**Master data:** bahan baku (exists), department Extruder (exists), daily target (setting).

---

## 3. Loom

**Source:** `Laporan_Kain_Loom-September.xlsx` → DATA (rows 3–422, 420 rolls): A roll no. · B status · D date ·
E grade · G machine · H kg · I metre · J gramasi · AB location. Summary per grade in LAP1 (rows 5–9).

**Page**
- Form: date, grade, machine, kg, metre. Roll no. automatic.
- Gramasi = kg × 1000 ÷ (metre × 4,13); flag if more than ±3 from the grade standard.
- Stock per grade (rolls, kg, metre); list of rolls; export Excel.

**Stock:** kain loom **+ 1 roll**, status *Di stok*.

**Master data (tab on this page):** grades F 45 / G1 54 / G2 58 / M 78 (DATA E), machine numbers (DATA G).

---

## 4. Laminasi

**Source:** `Laporan_Kain_Loom-September.xlsx` → DATA columns B status, M out date, N out qty (empty in Excel:
taking rolls was never recorded). KODE column E lists 2 Laminasi materials (BB30001, BB30002).

**Page**
- Form: date, shift, pick roll(s) by roll no.
- Optional: Laminasi material (BB30001 / BB30002) + kg.
- List per day: rolls, kg, metre.

**Stock:** kain loom **− roll** (status *Ke laminasi*); material **−** if entered.

**Master data:** none new (uses Loom rolls and bahan baku).

---

## 5. Packing

**Source:** `STOCK_TERPAL-202511020_TERBARU.xlsx` → IN (rows 3–10496): C date · D product code · F type · G size ·
I colour · J gross kg · K paper tube kg · L rolls · M GW · N NW · P sticker · S shift · T packing GW · U over %.
Product list: `TYPE_TERPAL_DAN_BAHAN_BAKU.xlsx` → TERPAL (rows 3–130).

**Page**
- Form: date, shift, product, rolls, sticker (optional), packing GW (optional).
- GW = rolls × gross kg; NW = rolls × (gross − paper tube); over % = (packing GW − GW) ÷ GW.
- Stock per product (rolls, GW, NW); list; export Excel.

**Stock:** barang jadi **+ rolls**.

**Master data (tab on this page):** products — code, type, size, colour, gross kg, paper tube kg.

---

## 6. Other pages

- **Riwayat stok:** read-only list of all movements (bahan baku, kain loom, barang jadi); filter by stock, item,
  department, shift, month.
- **Nilai persediaan:** no change.
- **Departemen:** Extruder, Loom, Laminasi, Packing.

---

## Rules

- Stock changes only through `saveMovements`; never below zero; movements are never edited (fix with an opposite
  movement).
- No journals from any Gudang page.
- Raw material stock comes in only from Truk masuk and Cuci/recycle. If account 105101 is linked to inventory,
  remove the link so purchase journals don't add stock twice.
- Indonesian UI, mobile-first, every write logged in Riwayat perubahan.

---

## To confirm with the factory

1. "± 15.000 bahan baku yang dibutuhkan" = kg per day for the Extruder?
2. Cloth width always 4,13 m?
3. How Laminasi identifies a roll (roll no., label)?
4. Which products are still produced (IN has 1.853 codes, TERPAL only 123)?

---

## Source files

| File | Sheets |
|---|---|
| Laporan_Bahan_Baku-September.xlsx | KODE, SUPPLIER, TIMBANGAN, HASIL CUCI, RECYCLE, OUT |
| Laporan_Kain_Loom-September.xlsx | DATA, LAP1 |
| STOCK_TERPAL-202511020_TERBARU.xlsx | IN |
| TYPE_TERPAL_DAN_BAHAN_BAKU.xlsx | TERPAL |

---

## Implementation notes

| Piece | Code | Firestore |
|---|---|---|
| Truk masuk | `lib/truck.ts`, `app/(app)/inventory/trucks.tsx` | `truckWeighings` (TM/…), `suppliers/{code}` |
| Cuci / recycle | `lib/processing.ts`, `app/(app)/inventory/processing.tsx` | `processRuns` (CC/…, RC/…) |
| Extruder | `lib/extruder.ts`, `app/(app)/extruder` | `extruderIssues` (OUT/…), `settings/production` |
| Loom | `lib/rolls.ts`, `app/(app)/loom` | `rolls/{no.}`, `clothGrades`, `looms`, `counters/ROLL` |
| Laminasi | `lib/rolls.ts`, `app/(app)/laminasi` | `laminasiIssues` (LAM/…) |
| Packing | `lib/finished-goods.ts`, `app/(app)/packing` | `products/{code}`, `finishedMovements` (PCK/…) |

Choices where the spec is silent:

- **Fixing mistakes.** Truk masuk, Cuci / recycle and Extruder are final (opposite movement in Stok masuk /
  keluar). A roll still in stock can be cancelled; a Laminasi take or a Packing entry can be cancelled, which
  writes the opposite movement (rolls / material / finished rolls back) and keeps the record marked cancelled.
- **Extruder items** are active, department Extruder, not Kotor. **Laminasi materials** are active, department
  Laminasi, not Kotor.
- **Condition** offers Kotor / Bersih (older values Asli / Daur ulang stay readable).
- Material taken by Laminasi is a raw-material out with kind `laminasi` (production usage for HPP bulanan, like
  Extruder).
- Not built: Excel imports of the client's history, month lock (the app has none).
