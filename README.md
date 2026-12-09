# Toko Buku

Project praktikum mata kuliah Teknologi Web Service: REST API dan aplikasi mobile untuk toko buku.

## Struktur

- `app/`, `routes/`, `database/`, `public/` — backend Laravel dan dashboard admin.
- `mobile/` — aplikasi Expo / React Native.
- `postman/` — koleksi request untuk menguji API.

## Menjalankan backend

Persyaratan: PHP 8.3+ dan Composer.

```powershell
composer install
Copy-Item .env.example .env
php artisan key:generate
php artisan migrate --seed
php artisan serve --host 0.0.0.0 --port 8000
```

Jalankan `migrate --seed` untuk database lokal baru. Seeder menyediakan akun contoh:

- Admin: `admin@toko.test` / `password`
- Pembeli: `budi@toko.test` / `password`

## Menjalankan aplikasi mobile

Persyaratan: Node.js dan Expo Go pada perangkat untuk menjalankan aplikasi.

```powershell
cd mobile
npm install
npm start
```

Aplikasi mobile memanggil URL API yang ditentukan di `mobile/App.js`. Untuk mengakses API dari ponsel, jalankan tunnel ke port 8000, lalu atur URL tersebut ke URL tunnel dengan akhiran `/api`. Contoh:

```powershell
cloudflared tunnel --url http://127.0.0.1:8000
```

## Pengujian

Jalankan dari root project:

```powershell
php artisan test
```
