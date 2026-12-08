// =====================================================================
// TEMPLATE SURAT
// Setiap template punya:
//   id, nama, layout ("judul" = judul di tengah, "formal" = Nomor/Perihal/Kepada)
//   judul (untuk layout "judul"), perihal (untuk layout "formal")
//   fields  : isian formulir
//   body(d) : isi surat (HTML) dari data isian
//   ringkas(d): teks singkat yang tampil di halaman verifikasi
//
// Jenis isian: text, textarea, date, time, select, table
// =====================================================================

import { esc, paragraf, hariTglIndo, tglIndo } from "./util.js";

// ---------- potongan yang sering dipakai ----------

const SALAM_BUKA = `<p><em>Assalamu'alaikum Warahmatullahi Wabarakatuh,</em></p>`;
const SALAM_TUTUP = `<p><em>Wassalamu'alaikum Warahmatullahi Wabarakatuh.</em></p>`;

// Tabel data "Nama : ..."
function rincian(baris) {
  const isi = baris
    .filter(([, v]) => String(v ?? "").trim() !== "")
    .map(
      ([k, v]) =>
        `<tr><td class="k">${esc(k)}</td><td class="t">:</td><td>${esc(v)}</td></tr>`
    )
    .join("");
  return `<table class="rincian">${isi}</table>`;
}

// Tabel daftar (petugas, siswa, barang) dengan kolom No.
export function tabel(kolom, rows) {
  const data = (rows || []).filter((r) => kolom.some((c) => String(r[c.key] ?? "").trim()));
  if (!data.length) return "";
  const head = `<tr><th class="no">No.</th>${kolom.map((c) => `<th>${esc(c.label)}</th>`).join("")}</tr>`;
  const body = data
    .map(
      (r, i) =>
        `<tr><td class="no">${i + 1}.</td>${kolom.map((c) => `<td>${esc(r[c.key])}</td>`).join("")}</tr>`
    )
    .join("");
  return `<table class="daftar">${head}${body}</table>`;
}

function jadwal(d) {
  return rincian([
    ["Hari, tanggal", d.tanggal_acara ? hariTglIndo(d.tanggal_acara) : ""],
    ["Waktu", d.waktu ? `${d.waktu} WIB s.d. ${d.waktu_selesai || "selesai"}` : ""],
    ["Tempat", d.tempat],
    ["Acara", d.acara],
  ]);
}

const F = {
  kepada: { key: "kepada", label: "Kepada Yth.", type: "textarea", rows: 2, placeholder: "Bapak/Ibu Orang Tua/Wali Santri\ndi Tempat", required: true },
  lampiran: { key: "lampiran", label: "Lampiran", type: "text", placeholder: "- (kosongkan jika tidak ada)" },
  tanggal_acara: { key: "tanggal_acara", label: "Tanggal acara", type: "date" },
  waktu: { key: "waktu", label: "Jam mulai", type: "time" },
  waktu_selesai: { key: "waktu_selesai", label: "Jam selesai (kosong = selesai)", type: "time" },
  tempat: { key: "tempat", label: "Tempat", type: "text" },
  nama: { key: "nama", label: "Nama lengkap", type: "text", required: true },
  nisn: { key: "nisn", label: "NIS / NISN", type: "text" },
  ttl: { key: "ttl", label: "Tempat, tanggal lahir", type: "text", placeholder: "Bogor, 12 Maret 2010" },
  kelas: { key: "kelas", label: "Kelas", type: "text" },
  ortu: { key: "ortu", label: "Nama orang tua/wali", type: "text" },
  alamat: { key: "alamat", label: "Alamat", type: "textarea", rows: 2 },
  keperluan: { key: "keperluan", label: "Keperluan", type: "text", placeholder: "Persyaratan pengajuan beasiswa", required: true },
};

// ---------- daftar template ----------

export const TEMPLATES = [
  // 1. SURAT TUGAS
  {
    id: "tugas",
    nama: "Surat Tugas",
    layout: "judul",
    judul: "SURAT TUGAS",
    fields: [
      { key: "dasar", label: "Dasar (opsional)", type: "textarea", rows: 2, placeholder: "Surat undangan Dinas Pendidikan Nomor ..." },
      {
        key: "petugas", label: "Yang ditugaskan", type: "table",
        columns: [
          { key: "nama", label: "Nama" },
          { key: "jabatan", label: "Jabatan" },
          { key: "ket", label: "Keterangan" },
        ],
      },
      { key: "untuk", label: "Untuk (tugasnya)", type: "textarea", rows: 2, required: true, placeholder: "Mengikuti Bimbingan Teknis Literasi dan Numerasi" },
      F.tanggal_acara, F.waktu, F.waktu_selesai, F.tempat,
    ],
    body(d, c) {
      return `
        ${d.dasar ? `<p><b>Dasar:</b></p>${paragraf(d.dasar, "indent")}` : ""}
        <p>Yang bertanda tangan di bawah ini, ${esc(c.ttd.jabatan)}, memberikan tugas kepada:</p>
        ${tabel(this.fields[1].columns, d.petugas)}
        <p>Untuk ${esc(d.untuk)}, yang akan dilaksanakan pada:</p>
        ${jadwal(d)}
        <p>Demikian surat tugas ini dibuat untuk dilaksanakan dengan penuh tanggung jawab dan melaporkan hasilnya kepada pimpinan.</p>`;
    },
    ringkas: (d) => `Tugas: ${d.untuk || "-"} (${(d.petugas || []).filter((r) => r.nama).map((r) => r.nama).join(", ")})`,
  },

  // 2. KETERANGAN AKTIF SISWA
  {
    id: "aktif_siswa",
    nama: "Surat Keterangan Aktif Siswa",
    layout: "judul",
    judul: "SURAT KETERANGAN AKTIF",
    fields: [F.nama, F.nisn, F.ttl, F.kelas, F.ortu, F.alamat, F.keperluan],
    body(d, c) {
      return `
        <p>Yang bertanda tangan di bawah ini, ${esc(c.ttd.jabatan)}, menerangkan bahwa:</p>
        ${rincian([["Nama", d.nama], ["NIS / NISN", d.nisn], ["Tempat, tgl. lahir", d.ttl], ["Kelas", d.kelas], ["Nama orang tua/wali", d.ortu], ["Alamat", d.alamat]])}
        <p>adalah benar siswa ${esc(c.unit.nama)} dan sampai saat ini masih <b>aktif</b> mengikuti kegiatan belajar pada Tahun Pelajaran ${esc(c.tp)}.</p>
        <p>Surat keterangan ini dibuat untuk keperluan <b>${esc(d.keperluan)}</b>.</p>
        <p>Demikian surat keterangan ini dibuat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.</p>`;
    },
    ringkas: (d) => `Keterangan aktif a.n. ${d.nama}${d.kelas ? `, kelas ${d.kelas}` : ""} — ${d.keperluan}`,
  },

  // 3. KETERANGAN AKTIF GURU/PEGAWAI
  {
    id: "aktif_pegawai",
    nama: "Surat Keterangan Aktif Guru/Pegawai",
    layout: "judul",
    judul: "SURAT KETERANGAN",
    fields: [
      F.nama,
      { key: "niy", label: "NIY / NUPTK / NIP", type: "text" },
      F.ttl,
      { key: "jabatan", label: "Jabatan / tugas", type: "text", placeholder: "Guru Mata Pelajaran Matematika" },
      { key: "mulai", label: "Bertugas sejak", type: "text", placeholder: "Juli 2015" },
      F.keperluan,
    ],
    body(d, c) {
      return `
        <p>Yang bertanda tangan di bawah ini, ${esc(c.ttd.jabatan)}, menerangkan bahwa:</p>
        ${rincian([["Nama", d.nama], ["NIY / NUPTK / NIP", d.niy], ["Tempat, tgl. lahir", d.ttl], ["Jabatan", d.jabatan], ["Bertugas sejak", d.mulai]])}
        <p>adalah benar guru/pegawai di ${esc(c.unit.nama)} dan sampai saat ini masih <b>aktif</b> melaksanakan tugas.</p>
        <p>Surat keterangan ini dibuat untuk keperluan <b>${esc(d.keperluan)}</b>.</p>
        <p>Demikian surat keterangan ini dibuat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.</p>`;
    },
    ringkas: (d) => `Keterangan aktif bertugas a.n. ${d.nama} — ${d.keperluan}`,
  },

  // 4. UNDANGAN
  {
    id: "undangan",
    nama: "Surat Undangan",
    layout: "formal",
    perihal: "Undangan",
    fields: [
      F.kepada, F.lampiran,
      { key: "pembuka", label: "Kalimat pembuka", type: "textarea", rows: 2, default: "Puji syukur kita panjatkan ke hadirat Allah SWT. Shalawat dan salam semoga tercurah kepada Nabi Muhammad SAW. Dengan ini kami mengharap kehadiran Bapak/Ibu pada:" },
      F.tanggal_acara, F.waktu, F.waktu_selesai, F.tempat,
      { key: "acara", label: "Acara", type: "text", required: true },
      { key: "catatan", label: "Catatan (opsional)", type: "textarea", rows: 2 },
    ],
    body(d) {
      return `
        ${SALAM_BUKA}
        ${paragraf(d.pembuka)}
        ${jadwal(d)}
        ${paragraf(d.catatan)}
        <p>Mengingat pentingnya acara tersebut, kami mengharap Bapak/Ibu dapat hadir tepat waktu. Atas perhatian dan kehadirannya kami ucapkan terima kasih.</p>
        ${SALAM_TUTUP}`;
    },
    ringkas: (d) => `Undangan: ${d.acara || "-"}${d.tanggal_acara ? `, ${tglIndo(d.tanggal_acara)}` : ""}`,
  },

  // 5. IZIN / DISPENSASI
  // UNDANGAN RAPAT
  {
    id: "undangan_rapat",
    nama: "Surat Undangan Rapat",
    layout: "formal",
    perihal: "Undangan Rapat",
    fields: [
      { ...F.kepada, placeholder: "Bapak/Ibu Dewan Guru dan Tenaga Kependidikan\ndi Tempat", default: "Bapak/Ibu Dewan Guru dan Tenaga Kependidikan\ndi Tempat" },
      F.lampiran,
      { key: "rapat", label: "Nama rapat", type: "text", required: true, placeholder: "Rapat Evaluasi Kegiatan Belajar Mengajar Semester Ganjil" },
      F.tanggal_acara, F.waktu, F.waktu_selesai, F.tempat,
      { key: "agenda", label: "Agenda rapat (satu agenda per baris)", type: "textarea", rows: 4, placeholder: "Evaluasi KBM semester ganjil\nPersiapan Penilaian Akhir Semester\nLain-lain" },
      { key: "catatan", label: "Catatan (opsional)", type: "textarea", rows: 2, placeholder: "Dimohon membawa laptop dan data nilai masing-masing." },
    ],
    body(d) {
      const agenda = String(d.agenda || "").split("\n").map((x) => x.trim()).filter(Boolean);
      return `
        ${SALAM_BUKA}
        <p>Puji syukur kita panjatkan ke hadirat Allah SWT. Shalawat dan salam semoga tercurah kepada Nabi Muhammad SAW. Sehubungan dengan akan dilaksanakannya ${esc(d.rapat || "rapat")}, dengan ini kami mengundang Bapak/Ibu untuk hadir pada:</p>
        ${rincian([
          ["Hari, tanggal", d.tanggal_acara ? hariTglIndo(d.tanggal_acara) : ""],
          ["Waktu", d.waktu ? `${d.waktu} WIB s.d. ${d.waktu_selesai || "selesai"}` : ""],
          ["Tempat", d.tempat],
          ["Acara", d.rapat],
        ])}
        ${agenda.length ? `<p>Adapun agenda rapat adalah sebagai berikut:</p><ol class="agenda">${agenda.map((a) => `<li>${esc(a)}</li>`).join("")}</ol>` : ""}
        ${paragraf(d.catatan)}
        <p>Mengingat pentingnya rapat tersebut, kami mengharap Bapak/Ibu dapat hadir tepat waktu. Atas perhatian dan kehadirannya kami ucapkan terima kasih.</p>
        ${SALAM_TUTUP}`;
    },
    ringkas: (d) => `Undangan rapat: ${d.rapat || "-"}${d.tanggal_acara ? `, ${tglIndo(d.tanggal_acara)}` : ""}`,
  },

  {
    id: "dispensasi",
    nama: "Surat Izin / Dispensasi",
    layout: "judul",
    judul: "SURAT DISPENSASI",
    fields: [
      { key: "kepada_dispen", label: "Ditujukan kepada", type: "text", default: "Bapak/Ibu Guru Mata Pelajaran" },
      {
        key: "siswa", label: "Siswa yang diberi izin", type: "table",
        columns: [
          { key: "nama", label: "Nama" },
          { key: "kelas", label: "Kelas" },
        ],
      },
      { key: "alasan", label: "Alasan / kegiatan", type: "textarea", rows: 2, required: true, placeholder: "Mengikuti Lomba Cerdas Cermat tingkat Kabupaten Bogor" },
      { key: "tgl_mulai", label: "Tanggal mulai", type: "date" },
      { key: "tgl_selesai", label: "Tanggal selesai (kosong = 1 hari)", type: "date" },
    ],
    body(d, c) {
      const waktu = d.tgl_selesai && d.tgl_selesai !== d.tgl_mulai
        ? `${hariTglIndo(d.tgl_mulai)} s.d. ${hariTglIndo(d.tgl_selesai)}`
        : hariTglIndo(d.tgl_mulai);
      return `
        <p>Yang bertanda tangan di bawah ini, ${esc(c.ttd.jabatan)}, memohon kepada ${esc(d.kepada_dispen)} untuk memberikan izin/dispensasi kepada siswa berikut:</p>
        ${tabel(this.fields[1].columns, d.siswa)}
        <p>untuk tidak mengikuti kegiatan belajar mengajar pada <b>${waktu}</b> karena ${esc(d.alasan)}.</p>
        <p>Demikian surat dispensasi ini dibuat. Atas perhatian dan kerja samanya kami ucapkan terima kasih.</p>`;
    },
    ringkas: (d) => `Dispensasi ${(d.siswa || []).filter((r) => r.nama).length} siswa — ${d.alasan || "-"}`,
  },

  // 6. PEMBERITAHUAN
  {
    id: "pemberitahuan",
    nama: "Surat Pemberitahuan",
    layout: "formal",
    perihal: "Pemberitahuan",
    fields: [
      F.kepada, F.lampiran,
      { key: "perihal_khusus", label: "Perihal (opsional)", type: "text", placeholder: "Pemberitahuan Libur Semester" },
      { key: "isi", label: "Isi pemberitahuan", type: "textarea", rows: 6, required: true },
    ],
    body(d) {
      return `
        ${SALAM_BUKA}
        <p>Puji syukur kita panjatkan ke hadirat Allah SWT. Dengan ini kami sampaikan bahwa:</p>
        ${paragraf(d.isi)}
        <p>Demikian pemberitahuan ini kami sampaikan. Atas perhatian dan kerja samanya kami ucapkan terima kasih.</p>
        ${SALAM_TUTUP}`;
    },
    ringkas: (d) => d.perihal_khusus || "Pemberitahuan",
  },

  // 7. PANGGILAN ORANG TUA
  {
    id: "panggilan",
    nama: "Surat Panggilan Orang Tua/Wali",
    layout: "formal",
    perihal: "Panggilan Orang Tua/Wali",
    fields: [
      { ...F.kepada, default: "Bapak/Ibu Orang Tua/Wali dari\ndi Tempat" },
      F.nama, F.kelas, F.tanggal_acara, F.waktu, F.tempat,
      { key: "keperluan", label: "Keperluan", type: "text", required: true, placeholder: "Konsultasi perkembangan belajar" },
    ],
    body(d) {
      return `
        ${SALAM_BUKA}
        <p>Dengan hormat, sehubungan dengan ${esc(d.keperluan)} putra/putri Bapak/Ibu:</p>
        ${rincian([["Nama", d.nama], ["Kelas", d.kelas]])}
        <p>kami mengharap kehadiran Bapak/Ibu di sekolah pada:</p>
        ${jadwal({ ...d, acara: d.keperluan })}
        <p>Mengingat pentingnya hal tersebut, kami mohon Bapak/Ibu dapat hadir tepat waktu. Atas perhatian dan kerja samanya kami ucapkan terima kasih.</p>
        ${SALAM_TUTUP}`;
    },
    ringkas: (d) => `Panggilan orang tua siswa a.n. ${d.nama}${d.kelas ? `, kelas ${d.kelas}` : ""}`,
  },

  // 8. PERMOHONAN
  {
    id: "permohonan",
    nama: "Surat Permohonan",
    layout: "formal",
    perihal: "Permohonan",
    fields: [
      F.kepada, F.lampiran,
      { key: "perihal_khusus", label: "Perihal", type: "text", required: true, placeholder: "Permohonan Izin Penggunaan Lapangan" },
      { key: "isi", label: "Isi permohonan", type: "textarea", rows: 6, required: true },
    ],
    body(d) {
      return `
        ${SALAM_BUKA}
        <p>Dengan hormat,</p>
        ${paragraf(d.isi)}
        <p>Demikian permohonan ini kami sampaikan. Atas perhatian dan kebijaksanaan Bapak/Ibu kami ucapkan terima kasih.</p>
        ${SALAM_TUTUP}`;
    },
    ringkas: (d) => d.perihal_khusus || "Permohonan",
  },

  // 9. REKOMENDASI
  {
    id: "rekomendasi",
    nama: "Surat Rekomendasi",
    layout: "judul",
    judul: "SURAT REKOMENDASI",
    fields: [
      F.nama, F.nisn, F.kelas,
      { key: "untuk", label: "Direkomendasikan untuk", type: "text", required: true, placeholder: "Mengikuti seleksi beasiswa ..." },
      { key: "alasan", label: "Alasan / prestasi (opsional)", type: "textarea", rows: 3 },
    ],
    body(d, c) {
      return `
        <p>Yang bertanda tangan di bawah ini, ${esc(c.ttd.jabatan)}, dengan ini memberikan rekomendasi kepada:</p>
        ${rincian([["Nama", d.nama], ["NIS / NISN", d.nisn], ["Kelas", d.kelas]])}
        <p>untuk <b>${esc(d.untuk)}</b>.</p>
        ${paragraf(d.alasan)}
        <p>Demikian surat rekomendasi ini dibuat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.</p>`;
    },
    ringkas: (d) => `Rekomendasi a.n. ${d.nama} — ${d.untuk}`,
  },

  // 10. KELAKUAN BAIK
  {
    id: "kelakuan_baik",
    nama: "Surat Keterangan Berkelakuan Baik",
    layout: "judul",
    judul: "SURAT KETERANGAN BERKELAKUAN BAIK",
    fields: [F.nama, F.nisn, F.ttl, F.kelas, F.alamat, F.keperluan],
    body(d, c) {
      return `
        <p>Yang bertanda tangan di bawah ini, ${esc(c.ttd.jabatan)}, menerangkan bahwa:</p>
        ${rincian([["Nama", d.nama], ["NIS / NISN", d.nisn], ["Tempat, tgl. lahir", d.ttl], ["Kelas", d.kelas], ["Alamat", d.alamat]])}
        <p>selama menjadi siswa ${esc(c.unit.nama)} berkelakuan <b>baik</b> dan tidak pernah terlibat pelanggaran berat terhadap tata tertib sekolah.</p>
        <p>Surat keterangan ini dibuat untuk keperluan <b>${esc(d.keperluan)}</b>.</p>
        <p>Demikian surat keterangan ini dibuat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.</p>`;
    },
    ringkas: (d) => `Keterangan berkelakuan baik a.n. ${d.nama} — ${d.keperluan}`,
  },

  // 11. KETERANGAN PINDAH
  {
    id: "pindah",
    nama: "Surat Keterangan Pindah",
    layout: "judul",
    judul: "SURAT KETERANGAN PINDAH SEKOLAH",
    fields: [
      F.nama, F.nisn, F.ttl, F.kelas, F.ortu, F.alamat,
      { key: "tujuan", label: "Sekolah tujuan", type: "text", required: true },
      { key: "alasan", label: "Alasan pindah", type: "text", placeholder: "Mengikuti orang tua pindah domisili" },
    ],
    body(d, c) {
      return `
        <p>Yang bertanda tangan di bawah ini, ${esc(c.ttd.jabatan)}, menerangkan bahwa:</p>
        ${rincian([["Nama", d.nama], ["NIS / NISN", d.nisn], ["Tempat, tgl. lahir", d.ttl], ["Kelas", d.kelas], ["Nama orang tua/wali", d.ortu], ["Alamat", d.alamat]])}
        <p>terhitung sejak tanggal surat ini dikeluarkan telah <b>pindah</b> dari ${esc(c.unit.nama)} ke <b>${esc(d.tujuan)}</b>${d.alasan ? ` dengan alasan ${esc(d.alasan)}` : ""}. Kami tidak berkeberatan atas kepindahan siswa tersebut.</p>
        <p>Demikian surat keterangan ini dibuat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.</p>`;
    },
    ringkas: (d) => `Keterangan pindah a.n. ${d.nama} ke ${d.tujuan}`,
  },

  // 12. PENGANTAR
  {
    id: "pengantar",
    nama: "Surat Pengantar",
    layout: "formal",
    perihal: "Pengantar",
    fields: [
      F.kepada,
      { key: "perihal_khusus", label: "Perihal (opsional)", type: "text", placeholder: "Pengiriman Laporan BOS Semester 1" },
      {
        key: "barang", label: "Yang dikirim", type: "table",
        columns: [
          { key: "uraian", label: "Uraian" },
          { key: "jumlah", label: "Jumlah" },
          { key: "ket", label: "Keterangan" },
        ],
      },
    ],
    body(d) {
      return `
        ${SALAM_BUKA}
        <p>Dengan hormat, bersama ini kami kirimkan:</p>
        ${tabel(this.fields[2].columns, d.barang)}
        <p>Mohon diterima dengan baik. Atas perhatiannya kami ucapkan terima kasih.</p>
        ${SALAM_TUTUP}`;
    },
    ringkas: (d) => d.perihal_khusus || "Surat pengantar",
  },

  // 13. SURAT UMUM (isi bebas)
  {
    id: "umum",
    nama: "Surat Umum (isi bebas)",
    layout: "formal",
    perihal: "",
    fields: [
      F.kepada, F.lampiran,
      { key: "perihal_khusus", label: "Perihal", type: "text", required: true },
      { key: "isi", label: "Isi surat", type: "textarea", rows: 8, required: true, placeholder: "Tulis isi surat. Baris kosong = paragraf baru." },
      { key: "pakai_salam", label: "Pakai salam pembuka/penutup", type: "select", options: ["Ya", "Tidak"], default: "Ya" },
    ],
    body(d) {
      const salam = d.pakai_salam !== "Tidak";
      return `${salam ? SALAM_BUKA : ""}${paragraf(d.isi)}${salam ? SALAM_TUTUP : ""}`;
    },
    ringkas: (d) => d.perihal_khusus || "Surat",
  },
];

export function getTemplate(id) {
  return TEMPLATES.find((t) => t.id === id) || TEMPLATES[0];
}

export function perihalDari(t, d) {
  return (d.perihal_khusus || t.perihal || t.judul || t.nama || "").trim();
}
