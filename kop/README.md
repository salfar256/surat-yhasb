# Folder kop surat

Kop surat memakai gambar kop utuh `<KODE>.png` (YYS, SMA, SMP, SMK, MI, SDIT, MDIIA, KBIHU, TK).
Jika gambar kop sebuah unit dihapus, aplikasi kembali ke kop otomatis dari teks `js/units.js` dan logo di bawah.

| Nama file | Fungsi |
|-----------|--------|
| `logo-YYS.png` | Logo Yayasan (YHASB). Tampil di kiri kop Yayasan dan di kanan kop setiap unit. |
| `logo-SMA.png`, `logo-SMP.png`, `logo-SMK.png`, `logo-MI.png`, `logo-MDIIA.png`, `logo-KBIHU.png`, `logo-SDIT.png`, `logo-TK.png` | Logo unit, tampil di kiri kop unit tersebut. |

Format PNG persegi dengan latar transparan, sekitar 400×400 px.

Jika ingin memakai **gambar kop utuh** buatan sendiri, simpan sebagai `<KODE>.png`
(contoh `SMA.png`, selebar kertas ± 2000 px). Gambar ini otomatis menggantikan kop otomatis.

Huruf kop memakai Montserrat (folder `fonts/`, lisensi SIL OFL).

**Jangan** menaruh gambar tanda tangan atau stempel di sini — repo ini publik.
