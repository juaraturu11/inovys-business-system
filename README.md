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
