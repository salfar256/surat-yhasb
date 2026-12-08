// Menyusun tampilan surat (A4) dari data.
// Memakai library global `qrcode` (qrcode-generator) yang dimuat di HTML.

import { esc, tglIndo, tahunPelajaran } from "./util.js";
import { getTemplate, perihalDari } from "./templates.js";
import { getUnit } from "./units.js";
import { VERIFY_URL } from "./config.js";

export function verifyLink(id) {
  return `${VERIFY_URL}?id=${encodeURIComponent(id)}`;
}

// QR sebagai SVG (tajam saat dicetak)
export function qrSvg(text) {
  const qr = globalThis.qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let path = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) path += `M${c} ${r}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

// Cek sekali gambar kop/logo mana yang tersedia di folder /kop/
const aset = {};
const urlAset = (nama) => new URL(`../kop/${nama}.png`, import.meta.url).href;
export function cekAset(nama) {
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => { aset[nama] = true; ok(true); };
    img.onerror = () => { aset[nama] = false; ok(false); };
    img.src = urlAset(nama);
  });
}
export function cekSemuaAset(kodeUnit) {
  return Promise.all([...kodeUnit, ...kodeUnit.map((k) => `logo-${k}`)].map(cekAset));
}

// "Kepala Sekolah" + "SMA Ibnu Aqil" -> "Kepala Sekolah SMA Ibnu Aqil"
// "Ketua Yayasan" + "Yayasan Haji ..." -> "Ketua Yayasan Haji ..."
export function jabatanLengkap(jabatan, unit) {
  const j = String(jabatan || "").trim();
  const kata = j.split(/\s+/);
  const akhir = kata[kata.length - 1]?.toLowerCase();
  if (akhir && unit.nama.toLowerCase().startsWith(akhir + " ")) {
    return [...kata.slice(0, -1), unit.nama].join(" ");
  }
  return `${j} ${unit.nama}`;
}

function kop(unit) {
  // Jika ada kop/<KODE>.png (gambar kop utuh), gambar itu dipakai.
  if (aset[unit.kode]) {
    return `<div class="kop pakai-gambar"><img class="kop-gambar" src="${urlAset(unit.kode)}" alt=""></div>`;
  }
  // Logo kiri: logo unit; jika belum ada, logo yayasan.
  // Logo kanan: logo yayasan (hanya untuk unit, bukan surat yayasan).
  const kiri = aset[`logo-${unit.kode}`] ? `logo-${unit.kode}` : (aset["logo-YYS"] ? "logo-YYS" : null);
  const kanan = unit.kode !== "YYS" && kiri !== "logo-YYS" && aset["logo-YYS"] ? "logo-YYS" : null;
  const logo = (n, k) => n ? `<img class="kop-logo ${k}" src="${urlAset(n)}" alt="">` : `<div class="kop-logo ${k}"></div>`;
  const [alamat1, alamat2 = ""] = String(unit.alamat || "").split("|").map((x) => x.trim());
  const titik = `<span class="kop-titik">•</span>`;
  const baris4 = [alamat2, unit.telepon, unit.email, unit.kontak].filter(Boolean).map(esc).join(titik);
  const n = (unit.baris2 || "").length;
  const ukuran = n > 26 ? "sangat-panjang" : n > 18 ? "panjang" : "";
  return `
  <div class="kop">
    <div class="kop-teks">
      ${logo(kiri, "kiri")}
      <div class="kop-isi">
        <div class="kop-1">${esc(unit.baris1)}</div>
        <div class="kop-2 ${ukuran}">${esc(unit.baris2)}</div>
        ${unit.sub ? `<div class="kop-sub">${esc(unit.sub)}</div>` : ""}
        <div class="kop-3">${esc(alamat1)}</div>
        <div class="kop-3">${baris4}</div>
      </div>
      ${logo(kanan, "kanan")}
    </div>
    <div class="kop-garis"><span class="g1"></span><span class="g2"></span></div>
  </div>`;
}

// Gambar tanda tangan/stempel. g = { lebar, x, y } dalam mm, relatif terhadap ruang tanda tangan.
function gambarTtd(jenis, g, url) {
  if (!g) return "";
  const gaya = `width:${Number(g.lebar) || 40}mm;left:${Number(g.x) || 0}mm;top:${14 + (Number(g.y) || 0)}mm`;
  return url
    ? `<img class="ttd-img ttd-${jenis}" src="${url}" alt="" style="${gaya}">`
    : `<div class="ttd-img ttd-${jenis} ttd-memuat" style="${gaya}"></div>`;
}

// Satu kolom penandatangan. atas = baris pembuka (kota & tanggal, atau "Mengetahui,").
function kolomTtd(o, atas, isiRuang, kelas = "") {
  return `
    <div class="ttd ${kelas}">
      ${atas.map((b) => `<div>${b ? esc(b) : "&nbsp;"}</div>`).join("")}
      <div>${esc(o.jabatan)},</div>
      <div class="ttd-ruang">${isiRuang}</div>
      <div class="ttd-nama">${esc(o.nama)}</div>
      ${o.nip ? `<div>${esc(o.nip)}</div>` : ""}
    </div>`;
}

// urlTtd = { ttd, stempel, ttd2, stempel2, ttd3, stempel3 }
function blokTtd(s, unit, qr, urlTtd = {}) {
  const tg = s.ttdGambar || {};
  const lain = (s.ttdLain || []).filter((o) => o && (o.nama || o.jabatan));
  const qrDiRuang = s.mode_ttd !== "basah" && !(tg.ttd || tg.stempel);
  const qrBlok = `<div class="qr">${qr}</div><div class="qr-ket">Pindai untuk<br>cek keaslian</div>`;
  const ruangUtama = (qrDiRuang ? `<div class="qr">${qr}</div>` : "") +
    gambarTtd("ttd", tg.ttd, urlTtd.ttd) + gambarTtd("stempel", tg.stempel, urlTtd.stempel);
  const tanggal = `${unit.kota}, ${tglIndo(s.tanggal)}`;

  if (!lain.length) {
    return `
  <div class="ttd-wrap">
    <div class="ttd-qr-kiri">${qrDiRuang ? "" : qrBlok}</div>
    ${kolomTtd(s.ttd, [tanggal], ruangUtama)}
  </div>`;
  }
  const ruangLain = (o, i) => gambarTtd("ttd", o.gambar?.ttd, urlTtd["ttd" + (i + 2)]) +
    gambarTtd("stempel", o.gambar?.stempel, urlTtd["stempel" + (i + 2)]);
  const [kedua, ketiga] = lain;
  const i2 = s.ttdLain.indexOf(kedua), i3 = ketiga ? s.ttdLain.indexOf(ketiga) : -1;
  return `
  <div class="ttd-wrap ttd-banyak">
    <div class="ttd-baris">
      ${kolomTtd(kedua, [kedua.label || ""], ruangLain(kedua, i2), "ttd-kiri")}
      ${kolomTtd(s.ttd, [tanggal], ruangUtama)}
    </div>
    ${ketiga || !qrDiRuang ? `<div class="ttd-baris ttd-bawah">
      <div class="ttd-qr-bawah">${qrDiRuang ? "" : qrBlok}</div>
      ${ketiga ? kolomTtd(ketiga, [ketiga.label || ""], ruangLain(ketiga, i3), "ttd-tengah") : ""}
      <div class="ttd-qr-bawah"></div>
    </div>` : ""}
  </div>`;
}

// s = { id, template, unit, nomor, tanggal, data, ttd:{nama,jabatan,nip}, mode_ttd, status }
// ---------- Halaman lampiran ----------
// Halaman lampiran buatan aplikasi (tabel/foto)
function adaHalLampiran(s) {
  const l = s.lampiranHal || {};
  return Boolean(String(l.tabel || "").trim() || (l.gambar || []).length);
}

export function adaLampiran(s) {
  return adaHalLampiran(s) || Boolean((s.lampiranHal?.pdf || []).length);
}

// Halaman dari file PDF lampiran. halPdf = [[url halaman...] per file]; tanpa gambar -> kartu keterangan.
function renderLampiranPdf(s, halPdf = []) {
  return (s.lampiranHal?.pdf || []).map((f, i) => {
    const hal = halPdf[i] || [];
    if (hal.length) {
      return hal.map((u) => `<article class="surat lampiran-pdf"><img src="${u}" alt=""></article>`).join("");
    }
    return `<article class="surat lampiran-hal lampiran-pdf-ket">
      <div class="lampiran-kosong">📄 Lampiran PDF: <b>${esc(f.nama || "berkas.pdf")}</b><br>
      ${f.halaman ? `${f.halaman} halaman · ` : ""}tercantum utuh di PDF arsip surat ini</div>
    </article>`;
  }).join("");
}

// Teks tempelan Excel/Sheets (dipisah TAB) atau "|" -> baris & kolom
function uraiTabel(teks) {
  const baris = String(teks || "").split(/\r?\n/).map((b) => b.replace(/\s+$/, "")).filter((b) => b.trim());
  if (!baris.length) return [];
  const pisah = baris.some((b) => b.includes("\t")) ? "\t" : "|";
  return baris.map((b) => b.split(pisah).map((c) => c.trim()));
}

function renderLampiran(s, urlGambar = []) {
  const t = getTemplate(s.template);
  const l = s.lampiranHal || {};
  const rows = uraiTabel(l.tabel);
  let tabelHtml = "";
  if (rows.length) {
    const n = Math.max(...rows.map((r) => r.length));
    const [kepala, ...isi] = rows;
    const sel = (r) => Array.from({ length: n }, (_, i) => r[i] ?? "");
    tabelHtml = `<table class="daftar lampiran-tabel">
      <tr>${sel(kepala).map((c) => `<th>${esc(c)}</th>`).join("")}</tr>
      ${isi.map((r) => `<tr>${sel(r).map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}
    </table>`;
  }
  const gambarHtml = (l.gambar || []).map((g, i) => {
    const url = urlGambar[(g.n || i + 1) - 1];
    return `<figure class="lampiran-gambar">
      ${url ? `<img src="${url}" alt="">` : `<div class="lampiran-kosong">Memuat gambar…</div>`}
      ${g.ket ? `<figcaption>${esc(g.ket)}</figcaption>` : ""}
    </figure>`;
  }).join("");
  return `
  <article class="surat lampiran-hal ${s.status === "dicabut" ? "dicabut" : ""}">
    <table class="lampiran-kepala">
      <tr><td colspan="3"><b>Lampiran Surat</b></td></tr>
      <tr><td>Nomor</td><td>:</td><td>${esc(s.nomor)}</td></tr>
      <tr><td>Tanggal</td><td>:</td><td>${esc(tglIndo(s.tanggal))}</td></tr>
      <tr><td>Perihal</td><td>:</td><td>${esc(perihalDari(t, s.data || {}))}</td></tr>
    </table>
    ${l.judul ? `<div class="lampiran-judul">${esc(l.judul)}</div>` : ""}
    ${tabelHtml}
    ${gambarHtml}
    <footer class="kaki">
      Lampiran surat dengan kode verifikasi <b>${esc(s.id)}</b> ·
      <b>${esc(VERIFY_URL.replace(/^https?:\/\//, ""))}</b>
    </footer>
  </article>`;
}

export function renderSurat(s, urlGambar = [], halPdf = [], opsi = {}) {
  const t = getTemplate(s.template);
  const unit = getUnit(s.unit);
  const d = s.data || {};
  const ctx = {
    unit,
    ttd: { ...s.ttd, jabatan: jabatanLengkap(s.ttd.jabatan, unit) },
    tp: tahunPelajaran(s.tanggal),
  };
  const link = verifyLink(s.id);
  const qr = qrSvg(link);

  let kepala;
  if (t.layout === "formal") {
    kepala = `
      <table class="kepala-formal">
        <tr><td class="k">Nomor</td><td class="t">:</td><td>${esc(s.nomor)}</td></tr>
        <tr><td class="k">Lampiran</td><td class="t">:</td><td>${esc(d.lampiran || (adaLampiran(s) ? "1 (satu) berkas" : "-"))}</td></tr>
        <tr><td class="k">Perihal</td><td class="t">:</td><td><b>${esc(perihalDari(t, d))}</b></td></tr>
      </table>
      <div class="kepada">
        <div>Kepada Yth.</div>
        ${String(d.kepada || "").split("\n").map((b) => `<div>${esc(b)}</div>`).join("")}
      </div>`;
  } else {
    kepala = `
      <div class="judul">
        <div class="judul-1">${esc(t.judul)}</div>
        <div class="judul-2">Nomor: ${esc(s.nomor)}</div>
      </div>`;
  }

  return `
  <article class="surat ${s.status === "dicabut" ? "dicabut" : ""}">
    ${kop(unit)}
    ${kepala}
    <div class="isi">${t.body(d, ctx)}</div>
    ${blokTtd(s, unit, qr, opsi.ttd)}
    <footer class="kaki">
      Keaslian dokumen ini dapat diperiksa dengan memindai kode QR atau membuka
      <b>${esc(VERIFY_URL.replace(/^https?:\/\//, ""))}</b> dengan kode <b>${esc(s.id)}</b>.
      Pastikan isi yang tampil sama dengan surat ini.
    </footer>
  </article>${adaHalLampiran(s) ? renderLampiran(s, urlGambar) : ""}${opsi.tanpaPdf ? "" : renderLampiranPdf(s, halPdf)}`;
}
