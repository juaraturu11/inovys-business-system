# Inovy's.id Business System

Sistem kasir (POS) dan manajemen keuangan terintegrasi untuk seluruh produk dan layanan Inovy's.id.

## Cakupan
- Dashboard ringkasan penjualan, pembayaran, dan kondisi kas
- POS untuk produk fisik maupun jasa
- Katalog produk dan layanan
- Manajemen stok dan pergerakan persediaan
- Pelanggan dan transaksi
- Pembayaran DP, cicilan, dan pelunasan
- Pengeluaran, akun kas/bank, dan transfer antar akun
- Piutang, laporan penjualan, arus kas, dan laba
- Hak akses pengguna (admin dan kasir)

## Teknologi
- Frontend: HTML, CSS, JavaScript
- Backend/database: Supabase
- Version control: GitHub
- Hosting: GitHub Pages (frontend)

## Prinsip pencatatan
- DP dan cicilan dicatat sebagai pembayaran, bukan otomatis dianggap sebagai pendapatan penuh.
- Transfer antar akun kas/bank tidak dihitung sebagai pendapatan atau pengeluaran.
- Stok hanya berkurang untuk item yang dikelola sebagai barang persediaan.
- Data keuangan disimpan dengan relasi transaksi dan pembayaran agar laporan dapat ditelusuri.

## Status
Tahap awal: perancangan struktur aplikasi dan database.

## Migrasi database
Urutan file di `supabase/migrations/` bersifat additive dan dijalankan berurutan:

1. `202612170000_bookings_base.sql` — membuat tabel `bookings` bila belum ada (aman untuk project lama).
2. `202612180001_business_core.sql` — skema inti, RLS, dan hak akses staf.
3. `202612180002_expand_booking_service_types.sql` — memperluas jenis layanan booking.
4. `202612190001_p0_catalog_and_pos.sql` — kolom label harga produk, trigger stok yang bisa dijalankan kasir, RPC `create_pos_transaction`, dan RPC `get_business_summary`.

Jalankan seluruh file di atas melalui Supabase SQL Editor pada project yang digunakan (urut sesuai nama file). Belum ada migrasi yang dieksekusi otomatis dari repo ini.

## Pengujian
Butuh Node.js 20+.

```bash
npm install
npm test        # unit form, kontrak frontend/migrasi, dan database PGlite (Postgres WASM)
npm run check   # syntax check app.js, booking/app.js, lib/forms.js
```

`tests/db.test.mjs` menjalankan semua migrasi di database Postgres in-memory (PGlite) lalu menguji RPC POS, diskon, stok, RLS, booking anonim, dan ringkasan bisnis. Ini bukan pengganti uji pada project Supabase produksi.

## Perbaikan P0 yang sudah diterapkan
- Payload form mempertahankan string kosong untuk kolom teks wajib dan mengirim `null` hanya untuk kolom opsional unik/relasi (`lib/forms.js`).
- POS mengirim `{product_id, quantity}` saja; harga, diskon, validasi stok, dan alokasi diskon dihitung di server lewat `create_pos_transaction`.
- Dashboard dan laporan memakai `get_business_summary` (batas hari Asia/Jakarta), tidak lagi menjumlahkan data yang terpotong batas 200 baris.
- Daftar pembayaran menampilkan kode transaksi dan label status yang mudah dibaca.

## Keterbatasan yang belum ditangani
- Antarmuka belum membedakan menu berdasarkan role; pembatasan akses saat ini mengandalkan RLS dan pengecekan role di RPC.
- Seluruh migrasi belum dijalankan ke Supabase produksi dari sesi ini; jalankan manual sesuai urutan di atas sebelum memakai POS.
