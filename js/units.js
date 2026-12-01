// =====================================================================
// DATA UNIT & KOP SURAT
// - Teks kop di bawah dipakai otomatis.
// - Kalau ingin memakai GAMBAR kop utuh, simpan file di folder /kop/
//   dengan nama sesuai "kode" (contoh: kop/SMA.png). Gambar akan otomatis
//   menggantikan kop teks.
// - Logo bulat di kiri kop: kop/logo.png (opsional).
// - Silakan perbaiki nama, alamat, NPSN, dan pimpinan masing-masing unit.
// =====================================================================

const ALAMAT =
  "Jl. Lingkar Laladon No.256, RT.02/RW.04, Desa Laladon, Kec. Ciomas, Kab. Bogor 16610";

export const UNITS = [
  {
    kode: "YYS",
    nomorKode: "", // nomor: 001/YHASB/XII/2026
    nama: "Yayasan Haji Agus Salim Bogor",
    baris1: "YAYASAN HAJI AGUS SALIM BOGOR",
    baris2: "Ibnu Aqil Education Center",
    alamat: ALAMAT,
    kontak: "ibnuaqileducationcenter.id",
    kota: "Bogor",
    pimpinan: { nama: "Hj. Saidah Hilmiyah, S.Pd., M.M.", jabatan: "Ketua Yayasan", nip: "" },
  },
  {
    kode: "SMA",
    nomorKode: "SMA",
    nama: "SMA Ibnu Aqil",
    baris1: "YAYASAN HAJI AGUS SALIM BOGOR",
    baris2: "SMA IBNU AQIL",
    alamat: ALAMAT,
    kontak: "ibnuaqileducationcenter.id",
    kota: "Bogor",
    pimpinan: { nama: "Hidmatullah, S.E., M.Pd.", jabatan: "Kepala Sekolah", nip: "" },
  },
  {
    kode: "SMP",
    nomorKode: "SMP",
    nama: "SMP Ibnu Aqil",
    baris1: "YAYASAN HAJI AGUS SALIM BOGOR",
    baris2: "SMP IBNU AQIL",
    alamat: ALAMAT,
    kontak: "ibnuaqileducationcenter.id",
    kota: "Bogor",
    pimpinan: { nama: "", jabatan: "Kepala Sekolah", nip: "" },
  },
  {
    kode: "SMK",
    nomorKode: "SMK",
    nama: "SMK Ibnu Aqil",
    baris1: "YAYASAN HAJI AGUS SALIM BOGOR",
    baris2: "SMK IBNU AQIL",
    alamat: ALAMAT,
    kontak: "ibnuaqileducationcenter.id",
    kota: "Bogor",
    pimpinan: { nama: "", jabatan: "Kepala Sekolah", nip: "" },
  },
  {
    kode: "MI",
    nomorKode: "MI",
    nama: "MI Ibnu Aqil",
    baris1: "YAYASAN HAJI AGUS SALIM BOGOR",
    baris2: "MADRASAH IBTIDAIYAH IBNU AQIL",
    alamat: ALAMAT,
    kontak: "ibnuaqileducationcenter.id",
    kota: "Bogor",
    pimpinan: { nama: "", jabatan: "Kepala Madrasah", nip: "" },
  },
  {
    kode: "SDIT",
    nomorKode: "SDIT",
    nama: "SD IT Ibnu Aqil",
    baris1: "YAYASAN HAJI AGUS SALIM BOGOR",
    baris2: "SD ISLAM TERPADU IBNU AQIL",
    alamat: ALAMAT,
    kontak: "ibnuaqileducationcenter.id",
    kota: "Bogor",
    pimpinan: { nama: "", jabatan: "Kepala Sekolah", nip: "" },
  },
  {
    kode: "TK",
    nomorKode: "TK",
    nama: "TK Ibnu Aqil",
    baris1: "YAYASAN HAJI AGUS SALIM BOGOR",
    baris2: "TAMAN KANAK-KANAK IBNU AQIL",
    alamat: ALAMAT,
    kontak: "ibnuaqileducationcenter.id",
    kota: "Bogor",
    pimpinan: { nama: "Hj. Mia Hamidiyah, S.Sos., M.M.", jabatan: "Kepala TK", nip: "" },
  },
];

export function getUnit(kode) {
  return UNITS.find((u) => u.kode === kode) || UNITS[0];
}
