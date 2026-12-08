# e-Surat YHASB

Aplikasi pembuatan surat dengan **QR tanda tangan** dan **halaman verifikasi keaslian** untuk Yayasan Haji Agus Salim Bogor (Ibnu Aqil Education Center).

- Aplikasi admin: `https://surat.ibnuaqileducationcenter.id/`
- Halaman verifikasi (tujuan QR): `https://surat.ibnuaqileducationcenter.id/verifikasi/?id=XXXX-XXXX-XXXX`

## Cara kerja

1. Admin login dengan akun Google, memilih unit dan jenis surat, lalu mengisi formulir.
2. Saat **Terbitkan**, aplikasi membuat nomor surat otomatis (`001/YHASB/SMA/XII/2026`) dan kode verifikasi acak, lalu menyimpannya ke Firestore.
3. Surat dicetak dari tombol **Cetak Surat** (untuk file PDF, pilih "Simpan sebagai PDF" di jendela cetak).
4. Penerima memindai QR. Halaman verifikasi menampilkan **SURAT ASLI**, **SUDAH DICABUT**, atau **TIDAK TERDAFTAR**.

Data di Firestore:

| Koleksi | Isi | Akses |
|---|---|---|
| `surat` | data lengkap surat | hanya admin |
| `verifikasi` | ringkasan untuk halaman verifikasi | publik hanya bisa membaca 1 dokumen jika tahu kodenya |
| `counters` | nomor urut terakhir per unit per tahun | hanya admin |

## Pengaturan awal (sekali saja)

### 1. Firebase (project `surat-yhasb`)
1. **Project settings → General → Your apps → Add app → Web (`</>`)**. Salin isi `firebaseConfig` ke `js/config.js`.
2. Di `js/config.js`, ganti `GANTI_EMAIL_ANDA@gmail.com` dengan email Google Anda.
3. **Build → Authentication → Get started → Sign-in method → Google → Enable**.
4. **Authentication → Settings → Authorized domains → Add domain**: `surat.ibnuaqileducationcenter.id`.
5. **Build → Firestore Database → Create database** (edisi Standard, lokasi `asia-southeast2 (Jakarta)`, mode production).
6. **Firestore → Rules**: salin isi `firestore.rules`, ganti email yang sama, lalu **Publish**.

### 2. GitHub Pages
1. Repo ini → **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save**.
2. Custom domain sudah diatur lewat file `CNAME` (`surat.ibnuaqileducationcenter.id`). Setelah DNS aktif, centang **Enforce HTTPS**.

### 3. DNS di Rumahweb (cPanel → Zone Editor)
Tambah record:

| Type | Name | Value |
|---|---|---|
| CNAME | `surat` | `salfar256.github.io` |

### 4. Kop surat (opsional)
Lihat `kop/README.md`. Tanpa gambar, aplikasi memakai kop teks dari `js/units.js`.
Nama pimpinan tiap unit juga diatur di `js/units.js`.

## Menambah atau mengubah template surat
Semua template ada di `js/templates.js`. Setiap template berisi daftar isian (`fields`) dan isi surat (`body`).

## Keamanan
- Konfigurasi Firebase di `js/config.js` memang boleh terlihat publik; keamanan dijaga oleh `firestore.rules` dan login.
- **Jangan** menyimpan gambar tanda tangan, stempel, password, atau service account di repo ini (repo publik).
- Surat yang salah tidak diedit, tetapi **dicabut** dari menu Arsip lalu dibuat ulang.

## Penyimpanan PDF (Railway)

Saat surat diterbitkan, aplikasi membuat PDF A4 dan mengunggahnya ke bucket `arsip-surat`
di project Railway **surat-yhasb** lewat layanan `surat-api` (kode di folder `server/`).

- Alamat layanan diatur di `API_URL` pada `js/config.js`.
- Kunci bucket hanya tersimpan di variabel Railway, tidak pernah ada di repo atau browser.
- Variabel `ADMIN_EMAILS` di layanan `surat-api` harus berisi email yang sama dengan
  `ADMIN_EMAILS` di `js/config.js` (dipisah koma).
- Halaman verifikasi menampilkan tombol "Lihat surat asli" hanya untuk surat yang
  dicentang "Tampilkan salinan PDF" dan belum dicabut. Link PDF berlaku 5 menit.
- Railway hanya men-deploy ulang layanan jika isi folder `server/` berubah.
