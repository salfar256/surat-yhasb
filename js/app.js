import { firebaseConfig, ADMIN_EMAILS, KODE_YAYASAN, API_URL } from "./config.js";
import { UNITS, getUnit } from "./units.js";
import { TEMPLATES, getTemplate, perihalDari } from "./templates.js";
import { renderSurat, verifyLink, cekSemuaAset, adaLampiran } from "./render.js";
import { hariIni, idAcak, formatNomor, tahunDari, tglIndo } from "./util.js";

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

async function cetak(surat) {
  const urls = surat._gambar || (await muatGambar(surat).catch(() => []));
  const halPdf = surat._halPdf || (await muatPdfLampiran(surat).catch(() => ({ hal: [] }))).hal;
  $("cetak").innerHTML = renderSurat(surat, urls, halPdf);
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
  const wadah = $("pdf-kerja");
  wadah.innerHTML = `<div class="pdf-isi">${renderSurat(surat, surat._gambar || [], [], { tanpaPdf: true })}</div>`;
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
    $("pratinjau").innerHTML = renderSurat(suratDariForm(), gambarDraf.map((g) => g.url), pdfDraf.map((f) => f.hal));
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
        status: "berlaku",
        pdfPublik: ADA_API && draf.pdfPublik,
        dibuatPada: fs.serverTimestamp(),
      });
    });

    const urlGambar = gambarDraf.map((g) => g.url);
    const halPdf = pdfDraf.map((f) => f.hal);
    const blobPdf = pdfDraf.map((f) => f.blob);
    suratAktif = { ...draf, id, nomor, _gambar: urlGambar, _halPdf: halPdf, _pdf: blobPdf };
    if (urlGambar.length) cacheGambar[id] = urlGambar;
    if (blobPdf.length) cachePdf[id] = { blobs: blobPdf, hal: halPdf };
    $("hasil-nomor").textContent = nomor;
    $("hasil-id").textContent = `Kode verifikasi: ${id}`;
    $("form-panel").classList.add("hidden");
    $("hasil-panel").classList.remove("hidden");
    $("pratinjau").innerHTML = renderSurat(suratAktif, urlGambar, halPdf);
    pasSkala($("pratinjau-wrap"), $("pratinjau"));
    $("f-urut").value = "";
    toast("Surat tersimpan");

    if (gambarDraf.length || pdfDraf.length) {
      btn.textContent = "Mengunggah lampiran…";
      try {
        if (!ADA_API) throw new Error("API_URL belum diatur");
        await unggahGambar(id);
        await unggahPdfLampiran(id);
      } catch (e) {
        console.error(e);
        alert("Surat tersimpan, tetapi lampiran gagal diunggah: " + (e.message || e) +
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
  $("modal-isi").innerHTML = renderSurat(s, cacheGambar[s.id] || [], cachePdf[s.id]?.hal || []);
  $("modal").classList.remove("hidden");
  pasSkala($("modal").querySelector(".gulir"), $("modal-isi"));
  const perluGambar = (s.lampiranHal?.gambar || []).length && !cacheGambar[s.id];
  const perluPdf = (s.lampiranHal?.pdf || []).length && !cachePdf[s.id];
  if (perluGambar || perluPdf) {
    Promise.all([muatGambar(s).catch(() => []), muatPdfLampiran(s).catch(() => ({ hal: [] }))]).then(([urls, p]) => {
      if (suratAktif !== s) return;
      $("modal-isi").innerHTML = renderSurat(s, urls, p.hal);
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

// ---------------------------------------------------------------- TAB & AUTH
function pindahTab(nama) {
  document.querySelectorAll(".tab[data-tab]").forEach((b) => b.classList.toggle("aktif", b.dataset.tab === nama));
  $("t-buat").classList.toggle("hidden", nama !== "buat");
  $("t-arsip").classList.toggle("hidden", nama !== "arsip");
  if (nama === "arsip") muatArsip();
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
  });
}

// ---------------------------------------------------------------- MULAI
isiPilihan();
bangunField();
cekSemuaAset(UNITS.map((u) => u.kode)).then(segarkan);

$("f-unit").addEventListener("change", () => { isiPenandatangan(); segarkan(); });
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
