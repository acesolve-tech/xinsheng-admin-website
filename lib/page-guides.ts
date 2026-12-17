/**
 * The "Cara pakai" box under each page's title (shown by app/(app)/layout.tsx): what the page is for in
 * one plain sentence, then the steps in order. Written for people who are new to computers: everyday
 * words, the exact button names, one action per step.
 */
export type PageGuide = { purpose: string; steps: string[] }

export const PAGE_GUIDES: Record<string, PageGuide> = {
  "/accounts": {
    purpose: "Daftar semua akun pembukuan (kas, bank, piutang, biaya, penjualan…). Akun dipakai saat menjurnal.",
    steps: [
      "Pertama kali: klik Import daftar akun dan pilih file COA dari Excel.",
      "Untuk menambah satu akun: klik Tambah akun, isi nomor 6 digit dan namanya.",
      "Untuk mengubah: klik Ubah di baris akunnya. Nomor akun tidak bisa diganti.",
      "Akun bahan baku (mis. 105101) pilih Terhubung dengan: Inventory, supaya stok ikut tercatat saat menjurnal.",
    ],
  },
  "/report-lines": {
    purpose: "Baris-baris di laporan Neraca (kode NR) dan Laba rugi (kode LR). Setiap akun bisa diarahkan ke satu baris.",
    steps: ["Pertama kali: klik Tambah baris standar.", "Lalu di Daftar akun, isi Baris laporan setiap akun."],
  },
  "/opening-balances": {
    purpose: "Saldo setiap akun pada hari mulai memakai aplikasi, mis. neraca per 31 Oktober.",
    steps: [
      "Isi tanggal saldo awal.",
      "Ketik saldo di kolom Debit (aset) atau Kredit (hutang, modal).",
      "Total debit dan kredit harus sama (tertulis 'seimbang'), lalu klik Simpan saldo awal.",
    ],
  },
  "/bank": {
    purpose: "Catatan uang masuk dan keluar setiap rekening bank, seperti buku tabungan.",
    steps: [
      "Pilih rekening dan bulan di bagian atas.",
      "Catat satu transaksi lewat kotak isian, atau klik Import buku bank untuk file Excel BANK BOOK.",
      "Rekening baru: klik Rekening bank.",
      "Setelah itu, jurnalkan di halaman Jurnal buku bank.",
    ],
  },
  "/bank-journal": {
    purpose: "Mengubah catatan buku bank menjadi jurnal, dengan memilih akun lawan setiap baris.",
    steps: [
      "Pilih rekening dan bulan. Pertama kali, isi Akun bank ini (mis. 101201).",
      "Di setiap baris, pilih Akun lawan (mis. biaya listrik, penjualan).",
      "Banyak baris dengan akun sama: ketik di kotak Cari (mis. admin bank), centang Semua bulan bila perlu, klik Pilih semua, pilih akun di kotak atas, lalu klik Isi ke … baris.",
      "Lewat Excel: klik Unduh template akun lawan (berisi baris yang tampil dan belum dijurnal), isi kolom Akun lawan dengan nomor 6 digit (daftarnya ada di sheet Daftar akun), jangan ubah kolom ID baris, lalu klik Import akun lawan dan unggah file itu.",
      "Akun persediaan menampilkan kotak 'Isi bahan baku (opsional)': boleh diisi bila ingin stok ikut berubah saat dijurnal (pilih bahan baku, jumlah dan nilainya), boleh juga dilewati.",
      "Voucher berlabel hijau Siap: klik Jurnalkan.",
    ],
  },
  "/journals": {
    purpose: "Semua jurnal: dari buku bank, saldo awal, HPP, dan jurnal yang diketik sendiri.",
    steps: [
      "Pilih bulan untuk melihat jurnalnya; klik Lihat untuk rinciannya.",
      "Untuk transaksi tanpa uang bank (penyusutan, koreksi): klik Jurnal baru.",
      "Jurnal dari file Excel klien (sheet JURNAL, mis. tagihan pembelian): klik Import jurnal umum, pilih filenya, periksa lalu klik Simpan.",
      "Salah jurnal? Buka jurnalnya lalu klik Batalkan jurnal, kemudian buat lagi.",
    ],
  },
  "/ledger": {
    purpose: "Riwayat satu akun: semua jurnal yang menyentuhnya dan saldonya dari waktu ke waktu.",
    steps: ["Pilih akun.", "Atur bulan dari dan sampai.", "Klik Lihat di sebuah baris untuk membuka jurnalnya."],
  },
  "/trial-balance": {
    purpose: "Saldo semua akun dalam satu tabel, untuk memastikan pembukuan seimbang.",
    steps: ["Pilih bulan.", "Pastikan tertulis hijau 'Seimbang'. Kalau merah, periksa jurnal bulan itu."],
  },
  "/inventory": {
    purpose: "Bahan baku dan stoknya sekarang, truk bahan baku yang datang, dan bahan kotor yang dicuci atau di-recycle.",
    steps: [
      "Tab Stok: tambah bahan baku dengan Tambah bahan baku. Isi Departemen (Extruder / Laminasi) dan Kondisi; untuk bahan kotor pilih Setelah dicuci menjadi.",
      "Tab Truk masuk: pertama kali tambahkan supplier lewat tombol Supplier. Setiap truk: klik Truk masuk, isi plat, sopir, supplier, bahan, berat 1 (isi) dan berat 2 (kosong). Neto langsung masuk stok.",
      "Tab Cuci / recycle: klik Catat cuci / recycle, pilih bahan kotor dan kg-nya, lalu bahan bersih dan kg-nya. Kotor berkurang, bersih bertambah, susut dihitung otomatis.",
      "Salah catat? Klik Stok masuk / keluar di tab Stok dan catat kebalikannya dengan keterangan koreksi.",
    ],
  },
  "/extruder": {
    purpose: "Bahan baku yang diambil Extruder setiap hari, dibanding target harian ± 15.000 kg.",
    steps: [
      "Klik Catat pemakaian. Tanggal hari ini dan shift A&B sudah terisi; ganti bila perlu.",
      "Pilih bahan baku dan isi kg-nya (klik Tambah bahan baku untuk baris lain), lalu Simpan. Stok langsung berkurang.",
      "Bahan kotor tidak muncul: cuci dulu di Stok bahan baku → Cuci / recycle.",
      "Kotak Hari ini menunjukkan total hari ini dibanding target. Target bisa diubah lewat Ubah target.",
    ],
  },
  "/loom": {
    purpose: "Roll kain yang keluar dari mesin loom, dan stok kain loom per grade.",
    steps: [
      "Pertama kali: buka tab Grade & mesin, klik Tambah grade standar, lalu tambahkan nomor mesin.",
      "Setiap roll selesai: klik Roll baru, pilih grade dan mesin, isi kg dan meter. Nomor roll diberikan otomatis.",
      "Kalau gramasi berwarna kuning, roll di luar standar grade (lebih dari ±3); periksa lagi angkanya.",
      "Roll salah catat dan masih di stok: klik Batalkan dan tulis alasannya.",
    ],
  },
  "/laminasi": {
    purpose: "Roll kain loom yang diambil Laminasi, dan bahan Laminasi yang dipakai.",
    steps: [
      "Klik Ambil roll, pilih tanggal dan shift.",
      "Ketik nomor roll lalu tekan Enter, atau centang rollnya di daftar.",
      "Bila memakai bahan Laminasi (BB30001 / BB30002), pilih bahannya dan isi kg. Boleh kosong.",
      "Klik Simpan. Roll keluar dari stok kain loom. Salah ambil? Klik Batalkan; roll dan bahan kembali ke stok.",
    ],
  },
  "/packing": {
    purpose: "Roll terpal jadi yang selesai dipacking, dan stok barang jadi per produk.",
    steps: [
      "Pertama kali: tambahkan produk di tab Produk (kode, tipe, ukuran, warna, gross kg dan paper tube kg per roll).",
      "Setiap shift: klik Catat packing, pilih produk dan isi jumlah roll. GW dan NW dihitung otomatis; isi GW packing bila ditimbang untuk melihat over %.",
      "Lihat stok di tab Stok barang jadi. Salah catat? Klik Batalkan di baris packingnya.",
    ],
  },
  "/inventory-movements": {
    purpose: "Semua stok masuk dan keluar (bahan baku, kain loom, barang jadi), siapa yang mencatat dan kapan.",
    steps: [
      "Pilih jenis stok di atas, lalu bulan.",
      "Saring menurut jenis pergerakan, departemen atau shift bila perlu. Klik nomor dokumen untuk membukanya.",
      "Bahan baku: pilih satu bahan baku untuk melihat kartu stoknya dengan saldo berjalan.",
      "Klik Unduh Excel untuk menyimpan daftarnya.",
    ],
  },
  "/inventory-value": {
    purpose: "Nilai rupiah setiap bahan baku (harga rata-rata) dan kecocokannya dengan pembukuan.",
    steps: [
      "Pilih bulan.",
      "Di tabel bawah, setiap akun persediaan sebaiknya berlabel hijau Cocok.",
      "Kalau tertulis 'HPP bulan ini belum diposting', posting dulu di HPP bulanan.",
    ],
  },
  "/departments": {
    purpose: "Daftar departemen pabrik. Bahan baku boleh dikelompokkan ke satu departemen.",
    steps: [
      "Pertama kali: klik Tambah departemen produksi (Extruder, Loom, Laminasi, Packing).",
      "Departemen lain: klik Tambah departemen, isi kode dan nama.",
      "Lalu pilih departemen di form bahan baku.",
    ],
  },
  "/cogs": {
    purpose: "Menghitung Harga Pokok Penjualan (HPP) sebulan dari bahan baku yang dipakai dan biaya produksi.",
    steps: [
      "Pilih bulan. Pastikan pemakaian bahan baku bulan itu sudah dicatat (di Extruder, atau Stok masuk / keluar).",
      "Isi nilai barang yang masih dalam proses dan barang jadi yang belum terjual (0 bila habis).",
      "Periksa angkanya, lalu klik Posting HPP. Lakukan sekali setiap akhir bulan.",
      "Untuk melihat biaya produksi dari rekening tertentu saja (misalnya NR, atau BCA PT 1 + Jurnal umum), pilih di 'Hitung dari rekening bank / jurnal'. Ini hanya tampilan: pemakaian bahan baku tetap dari semua stok, dan posting HPP baru bisa setelah pilihan dikosongkan.",
    ],
  },
  "/balance-sheet": {
    purpose: "Neraca: harta (aset), hutang dan modal perusahaan pada akhir bulan.",
    steps: [
      "Pilih bulan.",
      "Pastikan tertulis hijau 'Seimbang'.",
      "Untuk neraca dari rekening tertentu saja (misalnya NR, atau kedua REK PT), pilih rekeningnya di 'Hitung dari rekening bank / jurnal' (bisa lebih dari satu; tambahkan Jurnal umum / Saldo awal / HPP kalau perlu). Kosongkan untuk neraca lengkap.",
      "Centang 'Tampilkan rincian akun' untuk melihat akun di bawah tiap baris; klik akun untuk membuka Buku besar.",
      "Klik Ekspor CSV untuk mengunduh neraca yang tampil (format dua kolom seperti NERACA).",
    ],
  },
  "/profit-loss": {
    purpose: "Laba rugi: penjualan dikurangi HPP dan biaya, untuk bulan ini dan sejak Januari.",
    steps: [
      "Pilih bulan.",
      "Kalau ada peringatan kuning HPP belum diposting, posting dulu di HPP bulanan.",
      "Untuk laba rugi dari rekening tertentu saja (misalnya NR, atau kedua REK PT), pilih rekeningnya di 'Hitung dari rekening bank / jurnal' (bisa lebih dari satu). Kosongkan untuk laba rugi lengkap.",
      "Centang 'Tampilkan rincian akun' untuk melihat akun di bawah tiap baris; klik akun untuk membuka Buku besar.",
      "Klik Ekspor CSV untuk mengunduh laba rugi yang tampil.",
    ],
  },
  "/users": {
    purpose: "Daftar orang yang bisa masuk ke aplikasi dan perannya.",
    steps: ["Master atau Developer bisa mengganti peran pengguna di bawahnya."],
  },
  "/logs": {
    purpose: "Catatan setiap perubahan data: siapa, kapan, dan apa yang berubah.",
    steps: ["Data terbaru ada di paling atas."],
  },
  "/test-data": {
    purpose: "Membersihkan data uji (bertanda UJI) tanpa menyentuh data asli. Khusus Developer.",
    steps: ["Klik Periksa data uji.", "Klik Hapus data uji dan setujui konfirmasinya."],
  },
}
