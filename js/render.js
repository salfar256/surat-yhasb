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
  return Promise.all(["logo", ...kodeUnit].map(cekAset));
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
  // Jika ada kop/<KODE>.png, gambar itu dipakai utuh; jika tidak, kop teks.
  if (aset[unit.kode]) {
    return `<div class="kop pakai-gambar"><img class="kop-gambar" src="${urlAset(unit.kode)}" alt=""></div>`;
  }
  return `
  <div class="kop">
    <div class="kop-teks">
      ${aset.logo ? `<img class="kop-logo" src="${urlAset("logo")}" alt="">` : `<div class="kop-logo"></div>`}
      <div class="kop-isi">
        <div class="kop-1">${esc(unit.baris1)}</div>
        <div class="kop-2">${esc(unit.baris2)}</div>
        <div class="kop-3">${esc(unit.alamat)}</div>
        <div class="kop-3">${esc(unit.kontak)}</div>
      </div>
      <div class="kop-logo kop-spacer"></div>
    </div>
  </div>`;
}

function blokTtd(s, unit, qr) {
  const basah = s.mode_ttd === "basah";
  return `
  <div class="ttd-wrap">
    <div class="ttd-qr-kiri">${basah ? `<div class="qr">${qr}</div><div class="qr-ket">Pindai untuk<br>cek keaslian</div>` : ""}</div>
    <div class="ttd">
      <div>${esc(unit.kota)}, ${tglIndo(s.tanggal)}</div>
      <div>${esc(s.ttd.jabatan)},</div>
      <div class="ttd-ruang">${basah ? "" : `<div class="qr">${qr}</div>`}</div>
      <div class="ttd-nama">${esc(s.ttd.nama)}</div>
      ${s.ttd.nip ? `<div>${esc(s.ttd.nip)}</div>` : ""}
    </div>
  </div>`;
}

// s = { id, template, unit, nomor, tanggal, data, ttd:{nama,jabatan,nip}, mode_ttd, status }
export function renderSurat(s) {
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
        <tr><td class="k">Lampiran</td><td class="t">:</td><td>${esc(d.lampiran || "-")}</td></tr>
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
    ${blokTtd(s, unit, qr)}
    <footer class="kaki">
      Keaslian dokumen ini dapat diperiksa dengan memindai kode QR atau membuka
      <b>${esc(VERIFY_URL.replace(/^https?:\/\//, ""))}</b> dengan kode <b>${esc(s.id)}</b>.
      Pastikan isi yang tampil sama dengan surat ini.
    </footer>
  </article>`;
}
