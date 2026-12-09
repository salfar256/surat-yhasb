import { firebaseConfig, ADMIN_EMAILS, KODE_YAYASAN, API_URL } from "./config.js";
import { UNITS, getUnit } from "./units.js";
import { TEMPLATES, getTemplate, perihalDari } from "./templates.js";
import { renderSurat, verifyLink, cekSemuaAset, adaLampiran, jabatanLengkap } from "./render.js";
import { hariIni, idAcak, formatNomor, tahunDari, tglIndo } from "./util.js";
import { initSuratJadi, tampilSuratJadi } from "./suratjadi.js";

const FB_VER = "10.12.2";
const $ = (id) => document.getElementById(id);
const DEMO = String(firebaseConfig.apiKey || "").startsWith("GANTI");
const ADA_API = /^https:\/\//.test(API_URL || "");
const adminList = ADMIN_EMAILS.map((e) => e.toLowerCase().trim());

let fb = null; // { db, auth, fs, au }
let arsip = [];
let suratAktif = null; // surat yang sedang dilihat di modal / hasil

// ---------------------------------------------------------------- util UI
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add("hidden"), 2800);
}

function el(tag, attrs = {}, ...anak) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) e.setAttribute(k, v);
  }
  for (const a of anak) e.append(a);
  return e;
}

// Skala pratinjau A4 agar muat di layar
function pasSkala(wadah, isi) {
  const lembar = [...isi.querySelectorAll(".surat")];
  if (!lembar.length) return;
  const lebar = wadah.clientWidth - 24;
  const asli = lembar[0].offsetWidth;
  const s = Math.min(1, lebar / asli);
  const tinggi = lembar.reduce((a, e, i) => a + e.offsetHeight + (i ? 16 : 0), 0);
  isi.style.transform = `scale(${s})`;
  isi.style.height = `${tinggi * s}px`;
  isi.style.width = `${asli}px`;
}

// ---------------------------------------------------------------- LAMPIRAN GAMBAR
let gambarDraf = []; // [{ blob, url, ket }]
const cacheGambar = {}; // id surat -> [url]

// Perkecil foto di browser: sisi terpanjang 1600 px, JPEG.
async function kompresGambar(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.82));
}

function gambarDaftar() {
  const w = $("lamp-daftar");
  w.innerHTML = "";
  gambarDraf.forEach((g, i) => {
    const ket = el("input", { placeholder: "Keterangan gambar (opsional)", value: g.ket || "" });
    ket.addEventListener("input", () => { g.ket = ket.value; segarkan(); });
    w.append(el("div", { class: "gambar-item" },
      el("img", { src: g.url, alt: "" }), ket,
      el("button", { type: "button", title: "Hapus", onclick: () => {
        URL.revokeObjectURL(g.url); gambarDraf.splice(i, 1); gambarDaftar(); segarkan();
      } }, "×")));
  });
}

async function tambahGambar(files) {
  for (const f of files) {
    if (gambarDraf.length >= 6) { toast("Maksimal 6 gambar"); break; }
    try {
      const blob = await kompresGambar(f);
      gambarDraf.push({ blob, url: URL.createObjectURL(blob), ket: "" });
    } catch (e) {
      toast("Gagal membaca " + f.name);
    }
  }
  $("lamp-file").value = "";
  gambarDaftar();
  segarkan();
}

function resetLampiran() {
  // URL gambar tidak dicabut: masih dipakai surat yang baru terbit (cetak ulang).
  gambarDraf = [];
  pdfDraf = [];
  pdfDaftar();
  $("lamp-judul").value = "";
  $("lamp-tabel").value = "";
  $("lampiran-form").open = false;
  gambarDaftar();
}

async function unggahGambar(id) {
  const token = await tokenAdmin();
  for (let i = 0; i < gambarDraf.length; i++) {
    const r = await fetch(`${API_URL}/lampiran/${encodeURIComponent(id)}/${i + 1}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/jpeg" },
      body: gambarDraf[i].blob,
    });
    if (!r.ok) throw new Error("Gagal mengunggah gambar lampiran " + (i + 1));
  }
}

// Ambil gambar lampiran surat yang sudah terbit (khusus admin).
async function muatGambar(s) {
  const daftar = s.lampiranHal?.gambar || [];
  if (!daftar.length || !ADA_API || DEMO) return [];
  if (cacheGambar[s.id]) return cacheGambar[s.id];
  const token = await tokenAdmin();
  const urls = await Promise.all(daftar.map(async (g, i) => {
    const r = await fetch(`${API_URL}/lampiran/${encodeURIComponent(s.id)}/${g.n || i + 1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return r.ok ? URL.createObjectURL(await r.blob()) : null;
  }));
  cacheGambar[s.id] = urls;
  return urls;
}

// ---------------------------------------------------------------- TANDA TANGAN & STEMPEL
// Gambar disimpan per orang (kunci = nama), beserta ukuran & posisinya, di bucket Railway.
const JENIS_TTD = [
  { k: "ttd", nama: "Tanda tangan", awal: { lebar: 40, x: 4, y: 0 } },
  { k: "stempel", nama: "Stempel", awal: { lebar: 30, x: -16, y: 2 } },
];
const MAKS_TTD_LAIN = 2;
const asetOrang = {}; // kunci -> { ttd: {blob,url}|null, stempel: ..., posisi: {ttd:{pakai,lebar,x,y}, stempel:...} }
const memuatAset = {}; // kunci -> Promise
const cacheTtd = {}; // id surat -> { ttd, stempel, ttd2, ... } url
let ttdLain = []; // [{ label, nama, jabatan, nip }]

const kunciOrang = (nama) => String(nama || "").toLowerCase().normalize("NFKD")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

function posisiAwal(simpan = {}) {
  const hasil = {};
  for (const j of JENIS_TTD) hasil[j.k] = { pakai: true, ...j.awal, ...(simpan[j.k] || {}) };
  return hasil;
}

// Rapikan gambar: perkecil, hapus latar putih bila tidak transparan, potong tepi kosong.
async function prosesPng(file) {
  const bmp = await createImageBitmap(file);
  const sk = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * sk), h = Math.round(bmp.height * sk);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.drawImage(bmp, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  let transparan = false;
  for (let i = 3; i < px.length; i += 4) if (px[i] < 250) { transparan = true; break; }
  if (!transparan) {
    for (let i = 0; i < px.length; i += 4) {
      const terang = Math.min(px[i], px[i + 1], px[i + 2]);
      if (terang > 235) px[i + 3] = 0;
      else if (terang > 200) px[i + 3] = Math.round(255 * (235 - terang) / 35);
    }
  }
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (px[(y * w + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error("Gambar kosong");
  ctx.putImageData(data, 0, 0);
  const o = document.createElement("canvas");
  o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext("2d").drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return { blob: await new Promise((ok) => o.toBlob(ok, "image/png")), dihapusLatar: !transparan };
}

const bisaApi = () => ADA_API && !DEMO && fb?.auth?.currentUser;

async function ambilAset(pemilik, jenis, token) {
  const r = await fetch(`${API_URL}/aset/${pemilik}/${jenis}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  return r?.ok ? r.blob() : null;
}

async function kirimAset(pemilik, jenis, body, tipe) {
  const r = await fetch(`${API_URL}/aset/${pemilik}/${jenis}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${await tokenAdmin()}`, "Content-Type": tipe },
    body,
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
}

// Muat gambar & posisi seseorang. unitLama: pindahkan gambar yang dulu tersimpan per unit.
function muatAsetOrang(kunci, unitLama) {
  if (!kunci) return Promise.resolve(null);
  if (asetOrang[kunci]) return Promise.resolve(asetOrang[kunci]);
  if (ADA_API && !DEMO && !bisaApi()) return Promise.resolve(null); // tunggu login
  if (memuatAset[kunci]) return memuatAset[kunci];
  return (memuatAset[kunci] = (async () => {
    const hasil = { ttd: null, stempel: null, posisi: posisiAwal() };
    if (bisaApi()) {
      const token = await tokenAdmin();
      const [ttd, stempel, pos] = await Promise.all(["ttd", "stempel", "posisi"].map((j) => ambilAset(kunci, j, token)));
      const blobs = { ttd, stempel };
      if (!ttd && !stempel && unitLama) {
        for (const j of JENIS_TTD) {
          const b = await ambilAset(unitLama, j.k, token);
          if (b) { blobs[j.k] = b; kirimAset(kunci, j.k, b, "image/png").catch(() => {}); }
        }
      }
      for (const j of JENIS_TTD) if (blobs[j.k]) hasil[j.k] = { blob: blobs[j.k], url: URL.createObjectURL(blobs[j.k]) };
      let simpan = null;
      try { simpan = pos ? JSON.parse(await pos.text()) : JSON.parse(localStorage.getItem("ttdPos-" + unitLama) || "null"); } catch {}
      if (simpan) hasil.posisi = posisiAwal(simpan);
    }
    asetOrang[kunci] = hasil;
    delete memuatAset[kunci];
    return hasil;
  })());
}

const _simpanPos = {};
function simpanPosisi(kunci) {
  clearTimeout(_simpanPos[kunci]);
  _simpanPos[kunci] = setTimeout(() => {
    if (bisaApi()) kirimAset(kunci, "posisi", JSON.stringify(asetOrang[kunci].posisi), "application/json").catch(() => {});
  }, 800);
}

function gambarDariNama(nama) {
  const a = asetOrang[kunciOrang(nama)];
  const hasil = {};
  for (const j of JENIS_TTD) {
    const p = a?.posisi[j.k];
    hasil[j.k] = a?.[j.k] && p.pakai ? { lebar: +p.lebar, x: +p.x, y: +p.y } : null;
  }
  return hasil;
}

function urlDariNama(nama) {
  const a = asetOrang[kunciOrang(nama)] || {};
  return { ttd: a.ttd?.url, stempel: a.stempel?.url };
}

function ttdUrlDraf() {
  const hasil = urlDariNama($("f-ttd-nama").value);
  ttdLain.forEach((o, i) => {
    const u = urlDariNama(o.nama);
    hasil["ttd" + (i + 2)] = u.ttd;
    hasil["stempel" + (i + 2)] = u.stempel;
  });
  return hasil;
}

// Kotak unggah + penggeser untuk satu orang.
function kotakAset(wadah, ambilNama, unitLama) {
  const gambar = () => {
    wadah.innerHTML = "";
    const nama = ambilNama().trim();
    const kunci = kunciOrang(nama);
    if (!kunci) { wadah.append(el("div", { class: "sub" }, "Isi nama penandatangan dulu untuk mengunggah tanda tangan & stempel.")); return; }
    const a = asetOrang[kunci];
    if (!a) {
      wadah.append(el("div", { class: "sub" }, "Memuat tanda tangan…"));
      muatAsetOrang(kunci, unitLama?.()).then((h) => { if (h && kunciOrang(ambilNama()) === kunci) { gambar(); segarkan(); } });
      return;
    }
    for (const j of JENIS_TTD) {
      const p = a.posisi[j.k];
      const ada = a[j.k];
      const file = el("input", { type: "file", accept: "image/png,image/*" });
      file.addEventListener("change", async () => {
        const f = file.files[0];
        if (!f) return;
        try {
          const { blob, dihapusLatar } = await prosesPng(f);
          if (bisaApi()) await kirimAset(kunci, j.k, blob, "image/png");
          a[j.k] = { blob, url: URL.createObjectURL(blob) };
          p.pakai = true; simpanPosisi(kunci);
          toast(`${j.nama} ${nama} tersimpan` + (dihapusLatar ? " (latar putih dihapus otomatis)" : ""));
        } catch (e) {
          console.error(e);
          toast(`Gagal menyimpan ${j.nama.toLowerCase()}: ` + (e.message || e));
        }
        segarkanTtd();
      });
      const hapus = el("button", { type: "button", class: "aset-hapus", onclick: async () => {
        if (!confirm(`Hapus ${j.nama.toLowerCase()} ${nama}?`)) return;
        if (bisaApi()) {
          await fetch(`${API_URL}/aset/${kunci}/${j.k}`, { method: "DELETE", headers: { Authorization: `Bearer ${await tokenAdmin()}` } }).catch(() => {});
        }
        a[j.k] = null;
        segarkanTtd();
      } }, "Hapus");
      const pakai = el("input", { type: "checkbox" });
      pakai.checked = p.pakai;
      pakai.addEventListener("change", () => { p.pakai = pakai.checked; simpanPosisi(kunci); segarkan(); });
      const geser = (label, k, min, max) => {
        const nilai = el("span", { class: "aset-nilai" }, `${p[k]} mm`);
        const r = el("input", { type: "range", min, max, step: 1, value: p[k] });
        r.addEventListener("input", () => { p[k] = +r.value; nilai.textContent = `${r.value} mm`; simpanPosisi(kunci); segarkan(); });
        return el("label", { class: "aset-geser" }, el("span", {}, label), r, nilai);
      };
      wadah.append(el("div", { class: "aset-kotak" + (ada ? "" : " kosong") },
        el("div", { class: "aset-kepala" },
          el("b", {}, j.nama),
          ada ? el("label", { class: "aset-pakai" }, pakai, " Pakai") : el("span", { class: "sub" }, "belum ada")),
        el("div", { class: "aset-isi" },
          ada ? el("img", { src: ada.url, alt: "" }) : el("div", { class: "aset-kosong" }, "PNG"),
          el("label", { class: "aset-unggah" }, ada ? "Ganti" : "Unggah", file),
          ada ? hapus : ""),
        ...(ada ? [geser("Ukuran (lebar)", "lebar", 10, 80), geser("Kiri ↔ Kanan", "x", -50, 50), geser("Atas ↕ Bawah", "y", -25, 25)] : [])));
    }
  };
  gambar();
  return gambar;
}

let _gambarUtama = () => {};
const _gambarLain = [];
function segarkanTtd() {
  _gambarUtama();
  _gambarLain.forEach((g) => g());
  segarkan();
}

function bangunTtdUtama() {
  _gambarUtama = kotakAset($("aset-ttd"), () => $("f-ttd-nama").value, () => $("f-unit").value);
}

function bangunTtdLain() {
  const w = $("ttd-lain");
  w.innerHTML = "";
  _gambarLain.length = 0;
  ttdLain.forEach((o, i) => {
    const input = (label, k, ph = "") => {
      const e = el("input", { type: "text", value: o[k] || "", placeholder: ph });
      e.addEventListener("input", () => {
        o[k] = e.value; segarkan();
        if (k === "nama") { clearTimeout(e._t); e._t = setTimeout(() => _gambarLain[i]?.(), 600); }
      });
      return el("div", { class: "field" }, el("label", {}, label), e);
    };
    const pilih = el("select", {}, el("option", { value: "" }, "Pilih dari pimpinan unit…"),
      ...UNITS.filter((u) => u.pimpinan.nama).map((u) => el("option", { value: u.kode }, `${u.pimpinan.nama} (${u.nama})`)));
    pilih.addEventListener("change", () => {
      const u = getUnit(pilih.value);
      if (!pilih.value) return;
      Object.assign(o, { nama: u.pimpinan.nama, jabatan: jabatanLengkap(u.pimpinan.jabatan, u), nip: u.pimpinan.nip || "" });
      bangunTtdLain(); segarkan();
    });
    const aset = el("div", { class: "aset-ttd" });
    w.append(el("div", { class: "ttd-kartu" },
      el("div", { class: "ttd-kartu-kepala" },
        el("b", {}, `Penandatangan ${i + 2} · ${i === 0 ? "kiri" : "tengah bawah"}`),
        el("button", { type: "button", class: "aset-hapus", onclick: () => { ttdLain.splice(i, 1); bangunTtdLain(); segarkan(); } }, "Hapus")),
      el("div", { class: "field" }, el("label", {}, "Isi cepat"), pilih),
      input("Keterangan di atas jabatan", "label", "Mengetahui,"),
      input("Nama", "nama"),
      el("div", { class: "dua" }, input("Jabatan", "jabatan"), input("NIP/NIY (opsional)", "nip")),
      el("div", { class: "field" }, el("label", {}, "Tanda tangan & stempel"), aset)));
    _gambarLain[i] = kotakAset(aset, () => o.nama || "");
  });
  $("btn-tambah-ttd").classList.toggle("hidden", ttdLain.length >= MAKS_TTD_LAIN);
}

function tambahTtdLain() {
  if (ttdLain.length >= MAKS_TTD_LAIN) return;
  const yys = UNITS.find((u) => u.kode === "YYS");
  const pertama = !ttdLain.length && yys && $("f-unit").value !== "YYS";
  ttdLain.push(pertama
    ? { label: "Mengetahui,", nama: yys.pimpinan.nama, jabatan: jabatanLengkap(yys.pimpinan.jabatan, yys), nip: yys.pimpinan.nip || "" }
    : { label: "Mengetahui,", nama: "", jabatan: "", nip: "" });
  bangunTtdLain();
  segarkan();
}

function ttdLainDraf() {
  return ttdLain.filter((o) => (o.nama || "").trim()).map((o) => ({
    label: (o.label || "").trim(), nama: o.nama.trim(), jabatan: (o.jabatan || "").trim(), nip: (o.nip || "").trim(),
    gambar: gambarDariNama(o.nama),
  }));
}

// Daftar [kunci berkas surat, nama orang, jenis] untuk gambar yang dipakai di surat.
function berkasTtd(s) {
  const hasil = [];
  for (const j of JENIS_TTD) if (s.ttdGambar?.[j.k]) hasil.push([j.k, s.ttd.nama, j.k]);
  (s.ttdLain || []).forEach((o, i) => {
    for (const j of JENIS_TTD) if (o.gambar?.[j.k]) hasil.push([j.k + (i + 2), o.nama, j.k]);
  });
  return hasil;
}

async function unggahTtdSurat(id, draf) {
  const token = await tokenAdmin();
  for (const [berkas, nama, jenis] of berkasTtd(draf)) {
    const a = asetOrang[kunciOrang(nama)];
    if (!a?.[jenis]) continue;
    const r = await fetch(`${API_URL}/lampiran/${encodeURIComponent(id)}/${berkas}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
      body: a[jenis].blob,
    });
    if (!r.ok) throw new Error("Gagal mengunggah tanda tangan " + nama);
  }
}

// Ambil salinan tanda tangan/stempel surat yang sudah terbit.
async function muatTtd(s) {
  const daftar = berkasTtd(s);
  if (!daftar.length || !ADA_API || DEMO) return {};
  if (cacheTtd[s.id]) return cacheTtd[s.id];
  const token = await tokenAdmin();
  const hasil = {};
  await Promise.all(daftar.map(async ([berkas]) => {
    const r = await fetch(`${API_URL}/lampiran/${encodeURIComponent(s.id)}/${berkas}`, { headers: { Authorization: `Bearer ${token}` } });
    if (r.ok) hasil[berkas] = URL.createObjectURL(await r.blob());
  }));
  return (cacheTtd[s.id] = hasil);
}

// ---------------------------------------------------------------- LAMPIRAN PDF
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFLIB = "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js";
const MAKS_PDF = 5, MAKS_HAL = 30, MAKS_MB = 14;
let pdfDraf = []; // [{ blob, nama, halaman, hal: [url gambar halaman] }]
const cachePdf = {}; // id surat -> { blobs, hal }

async function pdfjs() {
  const m = await import(PDFJS);
  m.GlobalWorkerOptions.workerSrc = PDFJS.replace("pdf.min.mjs", "pdf.worker.min.mjs");
  return m;
}

// Ubah tiap halaman PDF menjadi gambar untuk pratinjau dan cetak.
async function halamanPdf(blob, sisaHal = MAKS_HAL) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const hal = [];
  for (let i = 1; i <= Math.min(doc.numPages, sisaHal); i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1.6 });
    const c = document.createElement("canvas");
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    hal.push(URL.createObjectURL(await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85))));
  }
  return { jumlah: doc.numPages, hal };
}

function pdfDaftar() {
  const w = $("lamp-pdf-daftar");
  w.innerHTML = "";
  pdfDraf.forEach((f, i) => {
    w.append(el("div", { class: "pdf-item" },
      el("span", {}, `📄 ${f.nama}`), el("small", {}, `${f.halaman} hal.`),
      el("button", { type: "button", title: "Hapus", onclick: () => {
        pdfDraf.splice(i, 1); pdfDaftar(); segarkan();
      } }, "×")));
  });
}

async function tambahPdf(files) {
  for (const f of files) {
    if (pdfDraf.length >= MAKS_PDF) { toast(`Maksimal ${MAKS_PDF} file PDF`); break; }
    if (f.size > MAKS_MB * 1024 * 1024) { toast(`${f.name} lebih dari ${MAKS_MB} MB`); continue; }
    const kepala = new TextDecoder().decode(await f.slice(0, 5).arrayBuffer());
    if (kepala !== "%PDF-") { toast(`${f.name} bukan file PDF`); continue; }
    try {
      toast(`Membaca ${f.name}…`);
      const sisa = MAKS_HAL - pdfDraf.reduce((a, x) => a + x.halaman, 0);
      if (sisa <= 0) { toast(`Total halaman lampiran PDF maksimal ${MAKS_HAL}`); break; }
      const { jumlah, hal } = await halamanPdf(f, sisa);
      if (jumlah > sisa) { toast(`${f.name}: ${jumlah} halaman, melebihi batas ${MAKS_HAL} halaman`); hal.forEach(URL.revokeObjectURL); continue; }
      pdfDraf.push({ blob: f, nama: f.name, halaman: jumlah, hal });
    } catch (e) {
      console.error(e);
      toast(`Gagal membaca ${f.name}` + (/password/i.test(e?.name || e?.message || "") ? " (dikunci kata sandi)" : ""));
    }
  }
  $("lamp-pdf").value = "";
  pdfDaftar();
  segarkan();
}

async function unggahPdfLampiran(id) {
  const token = await tokenAdmin();
  for (let i = 0; i < pdfDraf.length; i++) {
    const r = await fetch(`${API_URL}/lampiran/${encodeURIComponent(id)}/p${i + 1}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/pdf" },
      body: pdfDraf[i].blob,
    });
    if (!r.ok) throw new Error("Gagal mengunggah PDF lampiran " + (i + 1));
  }
}

// Ambil file PDF lampiran surat yang sudah terbit (khusus admin), beserta gambar halamannya.
async function muatPdfLampiran(s) {
  const daftar = s.lampiranHal?.pdf || [];
  if (!daftar.length || !ADA_API || DEMO) return { blobs: [], hal: [] };
  if (cachePdf[s.id]) return cachePdf[s.id];
  const token = await tokenAdmin();
  const blobs = await Promise.all(daftar.map(async (f, i) => {
    const r = await fetch(`${API_URL}/lampiran/${encodeURIComponent(s.id)}/p${f.n || i + 1}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return r.ok ? r.blob() : null;
  }));
  const hal = [];
  for (const b of blobs) hal.push(b ? (await halamanPdf(b).catch(() => ({ hal: [] }))).hal : []);
  return (cachePdf[s.id] = { blobs, hal });
}

// Sambungkan halaman asli file PDF lampiran di belakang PDF surat.
async function gabungPdf(blobSurat, blobsLampiran) {
  await muatSkrip(PDFLIB);
  const { PDFDocument } = globalThis.PDFLib;
  const hasil = await PDFDocument.load(await blobSurat.arrayBuffer());
  for (const b of blobsLampiran) {
    if (!b) continue;
    const sumber = await PDFDocument.load(await b.arrayBuffer(), { ignoreEncryption: true });
    const hal = await hasil.copyPages(sumber, sumber.getPageIndices());
    hal.forEach((h) => hasil.addPage(h));
  }
  return new Blob([await hasil.save()], { type: "application/pdf" });
}

// Surat jadi (diunggah): ambil PDF ber-QR dari arsip (khusus admin).
const cacheBerkas = {};
async function ambilPdfArsip(s) {
  if (cacheBerkas[s.id]) return cacheBerkas[s.id];
  const r = await fetch(`${API_URL}/pdf/${encodeURIComponent(s.id)}`, { headers: { Authorization: `Bearer ${await tokenAdmin()}` } });
  if (!r.ok) throw new Error(r.status === 404 ? "PDF belum tersimpan" : `HTTP ${r.status}`);
  return (cacheBerkas[s.id] = await r.blob());
}

async function cetak(surat) {
  if (surat.sumber === "unggah") {
    const w = window.open("", "_blank");
    try {
      const blob = await ambilPdfArsip(surat);
      const url = URL.createObjectURL(blob);
      if (w) w.location.href = url; else location.href = url;
    } catch (e) {
      w?.close();
      alert("Gagal membuka PDF: " + (e.message || e));
    }
    return;
  }
  const urls = surat._gambar || (await muatGambar(surat).catch(() => []));
  const halPdf = surat._halPdf || (await muatPdfLampiran(surat).catch(() => ({ hal: [] }))).hal;
  const ttd = surat._ttd || (await muatTtd(surat).catch(() => ({})));
  $("cetak").innerHTML = renderSurat(surat, urls, halPdf, { ttd });
  await Promise.all([...$("cetak").querySelectorAll("img")].map((i) =>
    i.complete ? null : new Promise((ok) => { i.onload = i.onerror = ok; })));
  document.title = `${surat.nomor.replace(/\//g, "-")} ${getTemplate(surat.template).nama}`;
  setTimeout(() => {
    window.print();
    document.title = "e-Surat YHASB";
  }, 300);
}

// ---------------------------------------------------------------- PDF (Railway)
function muatSkrip(src) {
  return new Promise((ok, gagal) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = document.createElement("script");
    s.src = src;
    s.onload = ok;
    s.onerror = () => gagal(new Error("Gagal memuat " + src));
    document.head.append(s);
  });
}

// Membuat file PDF A4 dari tampilan surat (sama dengan pratinjau).
async function buatPdf(surat) {
  await muatSkrip("https://cdn.jsdelivr.net/npm/html2pdf.js@0.10.2/dist/html2pdf.bundle.min.js");
  const ttd = surat._ttd || (await muatTtd(surat).catch(() => ({})));
  const wadah = $("pdf-kerja");
  wadah.innerHTML = `<div class="pdf-isi">${renderSurat(surat, surat._gambar || [], [], { tanpaPdf: true, ttd })}</div>`;
  const isiPdf = wadah.firstElementChild;
  await document.fonts?.ready;
  // Sedikit di bawah 297mm agar tidak muncul halaman kosong karena pembulatan.
  for (const l of wadah.querySelectorAll(".surat")) l.style.minHeight = "296mm";
  // html2canvas kurang akurat menggambar SVG langsung: ubah QR menjadi <img>.
  for (const svg of wadah.querySelectorAll("svg")) {
    const r = svg.getBoundingClientRect();
    const img = new Image();
    img.style.width = `${r.width}px`;
    img.style.height = `${r.height}px`;
    img.style.display = "block";
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
      svg.outerHTML.replace("<svg ", `<svg width="${r.width * 4}" height="${r.height * 4}" `));
    svg.replaceWith(img);
  }
  await Promise.all([...wadah.querySelectorAll("img")].map((i) =>
    i.complete ? null : new Promise((ok) => { i.onload = i.onerror = ok; })));
  let blob;
  try {
    blob = await globalThis.html2pdf().set({
      margin: 0,
      image: { type: "jpeg", quality: 0.95 },
      // scrollX/scrollY 0: tanpa ini, isi surat bergeser jika halaman sedang tergulir.
      html2canvas: { scale: 2, useCORS: true, backgroundColor: "#fff", scrollX: 0, scrollY: 0 },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      pagebreak: { mode: ["css", "legacy"] },
    }).from(isiPdf).outputPdf("blob");
  } finally {
    wadah.innerHTML = "";
  }
  if ((surat.lampiranHal?.pdf || []).length) {
    const blobs = surat._pdf || (await muatPdfLampiran(surat)).blobs;
    blob = await gabungPdf(blob, blobs);
  }
  return blob;
}

async function tokenAdmin() {
  return fb.auth.currentUser.getIdToken();
}

// Buat PDF lalu simpan ke bucket Railway. Mengembalikan true jika berhasil.
async function simpanPdf(surat) {
  if (!ADA_API || DEMO) return false;
  const blob = await buatPdf(surat);
  const r = await fetch(`${API_URL}/pdf/${encodeURIComponent(surat.id)}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${await tokenAdmin()}`, "Content-Type": "application/pdf" },
    body: blob,
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
  await fb.fs.updateDoc(fb.fs.doc(fb.db, "surat", surat.id), { pdf: true });
  surat.pdf = true;
  return true;
}

async function salinLink(id) {
  const link = verifyLink(id);
  try {
    await navigator.clipboard.writeText(link);
    toast("Link verifikasi disalin");
  } catch {
    prompt("Salin link ini:", link);
  }
}

// ---------------------------------------------------------------- FORM
let dataTabel = {}; // key -> array baris

function isiPilihan() {
  for (const u of UNITS) {
    $("f-unit").append(el("option", { value: u.kode }, u.nama));
    $("filter-unit").append(el("option", { value: u.kode }, u.nama));
  }
  for (const t of TEMPLATES) $("f-template").append(el("option", { value: t.id }, t.nama));
  $("f-tanggal").value = hariIni();
  isiPenandatangan();
}

function isiPenandatangan() {
  const u = getUnit($("f-unit").value);
  $("f-ttd-nama").value = u.pimpinan.nama;
  $("f-ttd-jabatan").value = u.pimpinan.jabatan;
  $("f-ttd-nip").value = u.pimpinan.nip;
}

function bangunField() {
  const t = getTemplate($("f-template").value);
  const wadah = $("f-fields");
  wadah.innerHTML = "";
  dataTabel = {};
  for (const f of t.fields) {
    const label = el("label", {}, f.label);
    if (f.required) label.append(el("span", { class: "wajib" }, " *"));
    const box = el("div", { class: "field" }, label);

    if (f.type === "table") {
      dataTabel[f.key] = [{}];
      const tbl = el("table", { class: "tbl-edit" });
      const gambarTabel = () => {
        tbl.innerHTML = "";
        dataTabel[f.key].forEach((row, i) => {
          const tr = el("tr");
          for (const c of f.columns) {
            const inp = el("input", { placeholder: c.label, value: row[c.key] || "" });
            inp.addEventListener("input", () => { row[c.key] = inp.value; segarkan(); });
            tr.append(el("td", {}, inp));
          }
          tr.append(el("td", {}, el("button", {
            class: "hapus", type: "button", title: "Hapus baris",
            onclick: () => { dataTabel[f.key].splice(i, 1); if (!dataTabel[f.key].length) dataTabel[f.key].push({}); gambarTabel(); segarkan(); },
          }, "×")));
          tbl.append(tr);
        });
      };
      gambarTabel();
      box.append(tbl, el("button", {
        class: "btn kecil sekunder", type: "button",
        onclick: () => { dataTabel[f.key].push({}); gambarTabel(); },
      }, "+ Tambah baris"));
    } else {
      let inp;
      if (f.type === "textarea") inp = el("textarea", { rows: f.rows || 3 });
      else if (f.type === "select") {
        inp = el("select");
        for (const o of f.options) inp.append(el("option", { value: o }, o));
      } else inp = el("input", { type: f.type || "text" });
      inp.id = `fld-${f.key}`;
      if (f.placeholder) inp.placeholder = f.placeholder;
      if (f.default !== undefined) inp.value = f.default;
      inp.addEventListener("input", segarkan);
      inp.addEventListener("change", segarkan);
      box.append(inp);
    }
    wadah.append(box);
  }
  segarkan();
}

function ambilData() {
  const t = getTemplate($("f-template").value);
  const d = {};
  for (const f of t.fields) {
    if (f.type === "table") {
      d[f.key] = dataTabel[f.key]
        .map((r) => Object.fromEntries(f.columns.map((c) => [c.key, (r[c.key] || "").trim()])))
        .filter((r) => Object.values(r).some(Boolean));
    } else {
      d[f.key] = ($(`fld-${f.key}`)?.value || "").trim();
    }
  }
  return d;
}

function suratDariForm(id = "XXXX-XXXX-XXXX", nomor = null) {
  const unit = getUnit($("f-unit").value);
  const tanggal = $("f-tanggal").value || hariIni();
  return {
    id,
    template: $("f-template").value,
    unit: unit.kode,
    tanggal,
    nomor: nomor || formatNomor($("f-urut").value || "…", KODE_YAYASAN, unit, tanggal),
    data: ambilData(),
    ttd: {
      nama: $("f-ttd-nama").value.trim(),
      jabatan: $("f-ttd-jabatan").value.trim(),
      nip: $("f-ttd-nip").value.trim(),
    },
    mode_ttd: $("f-mode").value,
    ttdGambar: gambarDariNama($("f-ttd-nama").value),
    ttdLain: ttdLainDraf(),
    pdfPublik: $("f-pdf-publik").checked,
    lampiranHal: {
      judul: $("lamp-judul").value.trim(),
      tabel: $("lamp-tabel").value,
      gambar: gambarDraf.map((g, i) => ({ n: i + 1, ket: (g.ket || "").trim() })),
      pdf: pdfDraf.map((f, i) => ({ n: i + 1, nama: f.nama, halaman: f.halaman })),
    },
    status: "berlaku",
  };
}

let _jeda;
function segarkan() {
  clearTimeout(_jeda);
  _jeda = setTimeout(() => {
    $("pratinjau").innerHTML = renderSurat(suratDariForm(), gambarDraf.map((g) => g.url), pdfDraf.map((f) => f.hal), { ttd: ttdUrlDraf() });
    pasSkala($("pratinjau-wrap"), $("pratinjau"));
  }, 120);
}

function cekWajib(s) {
  const t = getTemplate(s.template);
  const kurang = t.fields
    .filter((f) => f.required && !String(s.data[f.key] || "").trim())
    .map((f) => f.label);
  if (!s.ttd.nama) kurang.push("Nama penandatangan");
  if (!s.ttd.jabatan) kurang.push("Jabatan penandatangan");
  return kurang;
}

// ---------------------------------------------------------------- TERBITKAN
async function terbitkan() {
  if (DEMO) {
    alert("Mode pratinjau: isi dulu konfigurasi Firebase di js/config.js agar surat bisa disimpan.");
    return;
  }
  const draf = suratDariForm();
  const kurang = cekWajib(draf);
  if (kurang.length) {
    alert("Mohon lengkapi:\n- " + kurang.join("\n- "));
    return;
  }
  const t = getTemplate(draf.template);
  const unit = getUnit(draf.unit);
  if (!confirm(`Terbitkan ${t.nama} untuk ${unit.nama}?\n\nSetelah diterbitkan, isi surat tidak bisa diubah.`)) return;

  const btn = $("btn-terbit");
  btn.disabled = true;
  btn.textContent = "Menyimpan…";
  const { db, fs } = fb;
  const id = idAcak();
  const tahun = tahunDari(draf.tanggal);
  const urutManual = parseInt($("f-urut").value, 10);

  try {
    let nomor;
    await fs.runTransaction(db, async (tx) => {
      const cRef = fs.doc(db, "counters", `${unit.kode}_${tahun}`);
      const cSnap = await tx.get(cRef);
      const terakhir = cSnap.exists() ? cSnap.data().last || 0 : 0;
      const urut = urutManual > 0 ? urutManual : terakhir + 1;
      nomor = formatNomor(urut, KODE_YAYASAN, unit, draf.tanggal);

      tx.set(cRef, { last: Math.max(terakhir, urut), updatedAt: fs.serverTimestamp() });
      tx.set(fs.doc(db, "surat", id), {
        ...draf, id, nomor, urut, tahun,
        jenis: t.nama,
        perihal: perihalDari(t, draf.data),
        ringkas: t.ringkas(draf.data),
        dibuatOleh: fb.auth.currentUser.email,
        dibuatPada: fs.serverTimestamp(),
      });
      tx.set(fs.doc(db, "verifikasi", id), {
        nomor,
        jenis: t.nama,
        perihal: perihalDari(t, draf.data),
        ringkas: t.ringkas(draf.data),
        unit: unit.nama,
        tanggal: draf.tanggal,
        penandatangan: draf.ttd.nama,
        jabatan: draf.ttd.jabatan,
        penandatanganLain: draf.ttdLain.map((o) => ({ nama: o.nama, jabatan: o.jabatan })),
        status: "berlaku",
        pdfPublik: ADA_API && draf.pdfPublik,
        dibuatPada: fs.serverTimestamp(),
      });
    });

    const urlGambar = gambarDraf.map((g) => g.url);
    const halPdf = pdfDraf.map((f) => f.hal);
    const blobPdf = pdfDraf.map((f) => f.blob);
    const urlTtd = ttdUrlDraf();
    suratAktif = { ...draf, id, nomor, _gambar: urlGambar, _halPdf: halPdf, _pdf: blobPdf, _ttd: urlTtd };
    cacheTtd[id] = urlTtd;
    if (urlGambar.length) cacheGambar[id] = urlGambar;
    if (blobPdf.length) cachePdf[id] = { blobs: blobPdf, hal: halPdf };
    $("hasil-nomor").textContent = nomor;
    $("hasil-id").textContent = `Kode verifikasi: ${id}`;
    $("form-panel").classList.add("hidden");
    $("hasil-panel").classList.remove("hidden");
    $("pratinjau").innerHTML = renderSurat(suratAktif, urlGambar, halPdf, { ttd: urlTtd });
    pasSkala($("pratinjau-wrap"), $("pratinjau"));
    $("f-urut").value = "";
    toast("Surat tersimpan");

    if (gambarDraf.length || pdfDraf.length || berkasTtd(draf).length) {
      btn.textContent = "Mengunggah lampiran…";
      try {
        if (!ADA_API) throw new Error("API_URL belum diatur");
        await unggahTtdSurat(id, draf);
        await unggahGambar(id);
        await unggahPdfLampiran(id);
      } catch (e) {
        console.error(e);
        alert("Surat tersimpan, tetapi lampiran/tanda tangan gagal diunggah: " + (e.message || e) +
          "\n\nCetak surat sekarang dari halaman ini agar lampiran ikut tercetak.");
      }
    }

    if (ADA_API) {
      $("hasil-pdf").textContent = "Menyimpan PDF ke arsip…";
      btn.textContent = "Menyimpan PDF…";
      try {
        await simpanPdf(suratAktif);
        $("hasil-pdf").textContent = "PDF tersimpan di arsip.";
      } catch (e) {
        console.error(e);
        $("hasil-pdf").textContent = "Salinan PDF untuk halaman verifikasi belum tersimpan (" + (e.message || e) + "). Surat tetap sah dan bisa dicetak.";
      }
    }
  } catch (e) {
    console.error(e);
    alert("Gagal menyimpan surat: " + (e.message || e));
  } finally {
    btn.disabled = false;
    btn.textContent = "Terbitkan Surat";
  }
}

function suratBaru() {
  $("hasil-panel").classList.add("hidden");
  $("hasil-pdf").textContent = "";
  $("form-panel").classList.remove("hidden");
  resetLampiran();
  bangunField();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ---------------------------------------------------------------- ARSIP
async function muatArsip() {
  if (DEMO) {
    $("daftar").innerHTML = `<div class="kosong">Arsip tersedia setelah Firebase diatur.</div>`;
    return;
  }
  const { db, fs } = fb;
  $("daftar").innerHTML = `<div class="kosong">Memuat…</div>`;
  try {
    const q = fs.query(fs.collection(db, "surat"), fs.orderBy("dibuatPada", "desc"), fs.limit(300));
    const snap = await fs.getDocs(q);
    arsip = snap.docs.map((d) => d.data());
    gambarArsip();
  } catch (e) {
    console.error(e);
    $("daftar").innerHTML = `<div class="kosong">Gagal memuat arsip: ${e.message}</div>`;
  }
}

function gambarArsip() {
  const kata = $("cari").value.toLowerCase().trim();
  const unit = $("filter-unit").value;
  const hasil = arsip.filter((s) => {
    if (unit && s.unit !== unit) return false;
    if (!kata) return true;
    return [s.nomor, s.jenis, s.perihal, s.ringkas, s.id].join(" ").toLowerCase().includes(kata);
  });
  const wadah = $("daftar");
  wadah.innerHTML = "";
  if (!hasil.length) {
    wadah.innerHTML = `<div class="kosong">Belum ada surat.</div>`;
    return;
  }
  for (const s of hasil) {
    wadah.append(el("div", { class: "kartu" },
      el("div", { class: "info" },
        el("div", { class: "nomor" }, s.nomor + "  "),
        el("div", {}, `${s.jenis} — ${s.ringkas || s.perihal || ""}`),
        el("div", { class: "ket" }, `${getUnit(s.unit).nama} · ${tglIndo(s.tanggal)} · ${s.id}`),
      ),
      el("span", { class: `lencana ${s.status === "dicabut" ? "dicabut" : ""}` }, s.status === "dicabut" ? "Dicabut" : "Berlaku"),
      el("button", { class: "btn kecil", onclick: () => bukaModal(s) }, "Lihat / Cetak"),
    ));
  }
}

function bukaModal(s) {
  suratAktif = s;
  $("modal-judul").textContent = `${s.nomor} · ${s.jenis}`;
  $("modal-cabut").classList.toggle("hidden", s.status === "dicabut");
  if (s.sumber === "unggah") {
    $("modal-cetak").textContent = "Buka PDF";
    $("modal-isi").innerHTML = `<article class="surat lampiran-hal"><div class="lampiran-kosong">Memuat PDF…</div></article>`;
    $("modal").classList.remove("hidden");
    pasSkala($("modal").querySelector(".gulir"), $("modal-isi"));
    ambilPdfArsip(s).then((b) => halamanPdf(b)).then(({ hal }) => {
      if (suratAktif !== s) return;
      $("modal-isi").innerHTML = hal.map((u) => `<article class="surat lampiran-pdf"><img src="${u}" alt=""></article>`).join("");
      pasSkala($("modal").querySelector(".gulir"), $("modal-isi"));
    }).catch((e) => {
      $("modal-isi").innerHTML = `<article class="surat lampiran-hal"><div class="lampiran-kosong">${e.message || e}</div></article>`;
    });
    return;
  }
  $("modal-cetak").textContent = "Cetak";
  $("modal-isi").innerHTML = renderSurat(s, cacheGambar[s.id] || [], cachePdf[s.id]?.hal || [], { ttd: cacheTtd[s.id] || {} });
  $("modal").classList.remove("hidden");
  pasSkala($("modal").querySelector(".gulir"), $("modal-isi"));
  const perluGambar = (s.lampiranHal?.gambar || []).length && !cacheGambar[s.id];
  const perluPdf = (s.lampiranHal?.pdf || []).length && !cachePdf[s.id];
  const perluTtd = berkasTtd(s).length && !cacheTtd[s.id];
  if (perluGambar || perluPdf || perluTtd) {
    Promise.all([muatGambar(s).catch(() => []), muatPdfLampiran(s).catch(() => ({ hal: [] })), muatTtd(s).catch(() => ({}))]).then(([urls, p, ttd]) => {
      if (suratAktif !== s) return;
      $("modal-isi").innerHTML = renderSurat(s, urls, p.hal, { ttd });
      pasSkala($("modal").querySelector(".gulir"), $("modal-isi"));
    });
  }
}

async function cabut() {
  const s = suratAktif;
  if (!s) return;
  const alasan = prompt(`Cabut surat ${s.nomor}?\n\nTulis alasan pencabutan (akan tampil di halaman verifikasi):`);
  if (alasan === null) return;
  const { db, fs } = fb;
  try {
    const batch = fs.writeBatch(db);
    const upd = { status: "dicabut", alasanCabut: alasan.trim() || "-", dicabutPada: fs.serverTimestamp() };
    batch.update(fs.doc(db, "surat", s.id), upd);
    batch.update(fs.doc(db, "verifikasi", s.id), upd);
    await batch.commit();
    s.status = "dicabut";
    toast("Surat dicabut");
    $("modal").classList.add("hidden");
    gambarArsip();
  } catch (e) {
    alert("Gagal mencabut: " + e.message);
  }
}

// Hapus permanen: PDF & lampiran di bucket Railway, lalu data di Firebase.
async function hapusPermanen() {
  const s = suratAktif;
  if (!s) return;
  const ketik = prompt(
    `HAPUS PERMANEN surat ${s.nomor}?\n\n` +
    "PDF, lampiran, tanda tangan, dan data surat akan dihapus dari arsip dan tidak bisa dikembalikan. " +
    "QR pada surat yang sudah beredar akan tampil \"tidak terdaftar\".\n\n" +
    "Jika surat hanya perlu dibatalkan, pakai tombol Cabut.\n\nKetik HAPUS untuk melanjutkan:");
  if (ketik === null) return;
  if (ketik.trim().toUpperCase() !== "HAPUS") { toast("Dibatalkan: ketik HAPUS untuk menghapus"); return; }
  const btn = $("modal-hapus");
  btn.disabled = true;
  btn.textContent = "Menghapus…";
  try {
    if (ADA_API && !DEMO) {
      const r = await fetch(`${API_URL}/surat/${encodeURIComponent(s.id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${await tokenAdmin()}` },
      });
      if (!r.ok) throw new Error("Berkas di Railway gagal dihapus: " + ((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`));
    }
    const { db, fs } = fb;
    const batch = fs.writeBatch(db);
    batch.delete(fs.doc(db, "surat", s.id));
    batch.delete(fs.doc(db, "verifikasi", s.id));
    await batch.commit();
    arsip = arsip.filter((x) => x.id !== s.id);
    for (const c of [cacheGambar, cachePdf, cacheTtd, cacheBerkas]) delete c[s.id];
    $("modal").classList.add("hidden");
    gambarArsip();
    toast(`Surat ${s.nomor} dihapus permanen`);
  } catch (e) {
    console.error(e);
    alert("Gagal menghapus: " + (e.message || e));
  } finally {
    btn.disabled = false;
    btn.textContent = "Hapus permanen";
  }
}

// ---------------------------------------------------------------- TAB & AUTH
function pindahTab(nama) {
  document.querySelectorAll(".tab[data-tab]").forEach((b) => b.classList.toggle("aktif", b.dataset.tab === nama));
  $("t-buat").classList.toggle("hidden", nama !== "buat");
  $("t-arsip").classList.toggle("hidden", nama !== "arsip");
  $("t-jadi").classList.toggle("hidden", nama !== "jadi");
  if (nama === "arsip") muatArsip();
  else if (nama === "jadi") tampilSuratJadi();
  else segarkan();
}

function tampilkanApp(email) {
  $("v-login").classList.add("hidden");
  $("v-app").classList.remove("hidden");
  $("user-email").textContent = email || "mode pratinjau";
  $("btn-logout").classList.toggle("hidden", !email);
  segarkan();
}

async function mulaiFirebase() {
  const [app, au, fs] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-auth.js`),
    import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-firestore.js`),
  ]);
  const fbApp = app.initializeApp(firebaseConfig);
  const auth = au.getAuth(fbApp);
  const db = fs.getFirestore(fbApp);
  fb = { auth, db, au, fs };

  $("btn-login").onclick = async () => {
    $("login-error").textContent = "";
    try {
      await au.signInWithPopup(auth, new au.GoogleAuthProvider());
    } catch (e) {
      $("login-error").textContent = "Gagal masuk: " + (e.code || e.message);
    }
  };
  $("form-login").onsubmit = async (ev) => {
    ev.preventDefault();
    $("login-error").textContent = "";
    try {
      await au.signInWithEmailAndPassword(auth, $("login-email").value.trim(), $("login-pass").value);
      $("login-pass").value = "";
    } catch (e) {
      const salah = ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"];
      $("login-error").textContent = salah.includes(e.code) ? "Email atau password salah." : "Gagal masuk: " + (e.code || e.message);
    }
  };
  $("btn-logout").onclick = () => au.signOut(auth);

  au.onAuthStateChanged(auth, async (user) => {
    if (!user) {
      $("v-app").classList.add("hidden");
      $("v-login").classList.remove("hidden");
      return;
    }
    if (!adminList.includes((user.email || "").toLowerCase())) {
      await au.signOut(auth);
      $("login-error").textContent = `Akun ${user.email} tidak terdaftar sebagai admin e-Surat.`;
      return;
    }
    tampilkanApp(user.email);
    segarkanTtd();
  });
}

// ---------------------------------------------------------------- MULAI
isiPilihan();
bangunField();
cekSemuaAset(UNITS.map((u) => u.kode)).then(segarkan);

$("f-unit").addEventListener("change", () => { isiPenandatangan(); _gambarUtama(); segarkan(); });
$("f-ttd-nama").addEventListener("input", () => { clearTimeout(bangunTtdUtama._t); bangunTtdUtama._t = setTimeout(() => _gambarUtama(), 600); });
$("btn-tambah-ttd").onclick = tambahTtdLain;
bangunTtdUtama();
bangunTtdLain();
initSuratJadi({ fb: () => fb, tokenAdmin, toast, muatSkrip, pdfjs, PDFLIB, ADA_API, DEMO, salinLink });
$("f-template").addEventListener("change", bangunField);
["f-tanggal", "f-urut", "f-ttd-nama", "f-ttd-jabatan", "f-ttd-nip", "f-mode"].forEach((id) =>
  $(id).addEventListener("input", segarkan)
);
$("btn-terbit").onclick = terbitkan;
$("btn-hasil-cetak").onclick = () => cetak(suratAktif);
$("btn-hasil-salin").onclick = () => salinLink(suratAktif.id);
$("btn-hasil-baru").onclick = suratBaru;
document.querySelectorAll(".tab[data-tab]").forEach((b) => (b.onclick = () => pindahTab(b.dataset.tab)));
$("cari").addEventListener("input", gambarArsip);
$("filter-unit").addEventListener("change", gambarArsip);
$("btn-muat").onclick = muatArsip;
$("modal-tutup").onclick = () => $("modal").classList.add("hidden");
$("modal-cetak").onclick = () => cetak(suratAktif);
$("modal-salin").onclick = () => salinLink(suratAktif.id);
$("modal-cabut").onclick = cabut;
$("modal-hapus").onclick = hapusPermanen;
window.addEventListener("resize", () => {
  pasSkala($("pratinjau-wrap"), $("pratinjau"));
  if (!$("modal").classList.contains("hidden")) pasSkala($("modal").querySelector(".gulir"), $("modal-isi"));
});

if (!ADA_API) {
  $("f-pdf-publik").closest(".field").classList.add("hidden");
}

if (DEMO) {
  $("banner-demo").classList.remove("hidden");
  tampilkanApp(null);
} else {
  mulaiFirebase().catch((e) => {
    console.error(e);
    alert("Gagal memuat Firebase: " + e.message);
  });
}

$("lamp-file").addEventListener("change", (e) => tambahGambar([...e.target.files]));
$("lamp-pdf").addEventListener("change", (e) => tambahPdf([...e.target.files]));
["lamp-judul", "lamp-tabel"].forEach((id) => $(id).addEventListener("input", segarkan));
