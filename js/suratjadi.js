// Surat Jadi: unggah surat yang sudah ada (PDF atau foto), isi identitasnya,
// lalu tempel kode QR verifikasi tanpa mengubah isi surat.
import { API_URL } from "./config.js";
import { UNITS, getUnit } from "./units.js";
import { verifyLink, qrSvg, jabatanLengkap } from "./render.js";
import { hariIni, idAcak, tahunDari } from "./util.js";

const $ = (id) => document.getElementById(id);
const MM = 72 / 25.4; // 1 mm dalam satuan PDF (pt)
const A4 = [595.28, 841.89];

let ctx; // { fb(), tokenAdmin, toast, muatSkrip, pdfjs, PDFLIB, ADA_API, DEMO }
let st = null; // { bytes, halaman: [{w,h}], nama, id, qr:{hal,ukuran,x,y,ket}, doc (pdfjs) }
let hasilBlob = null;

const awalQr = () => ({ hal: 0, ukuran: 24, x: 15, y: null, ket: true });

// ---------------------------------------------------------------- berkas -> PDF
async function fotoKePdf(files) {
  await ctx.muatSkrip(ctx.PDFLIB);
  const { PDFDocument } = globalThis.PDFLib;
  const doc = await PDFDocument.create();
  for (const f of files) {
    const bmp = await createImageBitmap(f);
    const sk = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * sk);
    c.height = Math.round(bmp.height * sk);
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    const jpg = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.88));
    const img = await doc.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
    const [pw, ph] = c.width > c.height ? [A4[1], A4[0]] : A4;
    const s = Math.min(pw / c.width, ph / c.height);
    const w = c.width * s, h = c.height * s;
    doc.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return doc.save();
}

async function bacaBerkas(files) {
  if (!files.length) return;
  const pdf = files.filter((f) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
  const foto = files.filter((f) => f.type.startsWith("image/"));
  if (pdf.length > 1 || (pdf.length && foto.length)) {
    ctx.toast("Pilih 1 file PDF saja, atau beberapa foto sekaligus");
    return;
  }
  try {
    ctx.toast("Membaca berkas…");
    const bytes = pdf.length ? new Uint8Array(await pdf[0].arrayBuffer()) : await fotoKePdf(foto);
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error("Bukan file PDF");
    if (bytes.length > 14 * 1024 * 1024) throw new Error("Berkas lebih dari 14 MB");
    const lib = await ctx.pdfjs();
    const doc = await lib.getDocument({ data: bytes.slice() }).promise;
    const halaman = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
      halaman.push({ w: vp.width, h: vp.height });
    }
    st = { bytes, halaman, doc, nama: pdf[0]?.name || `${foto.length} foto`, id: st?.id || idAcak(), qr: awalQr() };
    const h0 = halaman[0];
    st.qr.y = Math.round(h0.h / MM - 15 - st.qr.ukuran - 8);
    $("j-info").textContent = `${st.nama} · ${halaman.length} halaman`;
    isiPilihanHal();
    aturGeser();
    $("j-atur").classList.remove("hidden");
    await gambarPratinjau();
  } catch (e) {
    console.error(e);
    ctx.toast("Gagal membaca berkas: " + (e.message || e));
  } finally {
    $("j-file").value = "";
  }
}

// ---------------------------------------------------------------- pengaturan QR
function isiPilihanHal() {
  const s = $("j-hal");
  s.innerHTML = "";
  st.halaman.forEach((_, i) => s.append(new Option(`Halaman ${i + 1}`, i)));
  if (st.halaman.length > 1) s.append(new Option("Semua halaman", "semua"));
  s.value = String(st.qr.hal);
}

const halAcuan = () => st.halaman[st.qr.hal === "semua" ? 0 : st.qr.hal];

function aturGeser() {
  const h = halAcuan();
  const maksX = Math.floor(h.w / MM - st.qr.ukuran);
  const maksY = Math.floor(h.h / MM - st.qr.ukuran);
  for (const [id, k, maks] of [["j-x", "x", maksX], ["j-y", "y", maksY]]) {
    $(id).max = Math.max(0, maks);
    st.qr[k] = Math.min(Math.max(0, st.qr[k]), maks);
    $(id).value = st.qr[k];
  }
  $("j-ukuran").value = st.qr.ukuran;
  $("j-ukuran-n").textContent = `${st.qr.ukuran} mm`;
  $("j-x-n").textContent = `${st.qr.x} mm`;
  $("j-y-n").textContent = `${st.qr.y} mm`;
  $("j-ket").checked = st.qr.ket;
}

// Ukuran teks keterangan di bawah QR (pt), sebanding dengan ukuran QR.
const ukuranTeks = (mm) => Math.max(4.2, mm * 0.2);

function teksKet() {
  return ["Pindai untuk cek keaslian", st.id];
}

let _skala = 1;
async function gambarPratinjau() {
  const wadah = $("j-pratinjau");
  if (!st) { wadah.innerHTML = `<div class="jadi-kosong">Unggah PDF atau foto surat untuk mulai.</div>`; return; }
  const idx = st.qr.hal === "semua" ? 0 : st.qr.hal;
  const page = await st.doc.getPage(idx + 1);
  const lebar = Math.min(wadah.clientWidth || 600, 820);
  _skala = lebar / page.getViewport({ scale: 1 }).width;
  const vp = page.getViewport({ scale: _skala * (window.devicePixelRatio || 1) });
  const c = document.createElement("canvas");
  c.width = vp.width; c.height = vp.height;
  c.style.width = `${lebar}px`;
  await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
  const lembar = document.createElement("div");
  lembar.className = "jadi-lembar";
  lembar.append(c);
  wadah.innerHTML = "";
  wadah.append(lembar);
  if (st.qrTempel) return;
  const qr = document.createElement("div");
  qr.className = "jadi-qr";
  qr.id = "j-qr";
  qr.title = "Seret untuk memindahkan";
  lembar.append(qr);
  pasangSeret(qr);
  posisiQr();
}

function posisiQr() {
  const q = $("j-qr");
  if (!q) return;
  const px = MM * _skala; // px per mm
  const fs = ukuranTeks(st.qr.ukuran) * _skala;
  q.style.left = `${st.qr.x * px}px`;
  q.style.top = `${st.qr.y * px}px`;
  q.style.width = `${st.qr.ukuran * px}px`;
  q.innerHTML = qrSvg(verifyLink(st.id)) +
    (st.qr.ket ? `<div class="jadi-qr-ket" style="font-size:${fs}px">${teksKet().map((t) => `<div>${t}</div>`).join("")}</div>` : "");
}

function pasangSeret(q) {
  let awal = null;
  q.addEventListener("pointerdown", (e) => {
    awal = { x: e.clientX, y: e.clientY, qx: st.qr.x, qy: st.qr.y };
    q.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  q.addEventListener("pointermove", (e) => {
    if (!awal) return;
    const px = MM * _skala;
    st.qr.x = Math.round(awal.qx + (e.clientX - awal.x) / px);
    st.qr.y = Math.round(awal.qy + (e.clientY - awal.y) / px);
    aturGeser();
    posisiQr();
  });
  const lepas = () => { awal = null; };
  q.addEventListener("pointerup", lepas);
  q.addEventListener("pointercancel", lepas);
}

// ---------------------------------------------------------------- tempel QR ke PDF
async function buatPdfAkhir() {
  await ctx.muatSkrip(ctx.PDFLIB);
  const { PDFDocument, StandardFonts, rgb } = globalThis.PDFLib;
  const doc = await PDFDocument.load(st.bytes, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const qr = globalThis.qrcode(0, "M");
  qr.addData(verifyLink(st.id));
  qr.make();
  const n = qr.getModuleCount();
  const pages = doc.getPages();
  const target = st.qr.hal === "semua" ? pages.map((_, i) => i) : [st.qr.hal];
  const sisi = st.qr.ukuran * MM;
  const modul = sisi / n;
  const fs = ukuranTeks(st.qr.ukuran);
  const ket = st.qr.ket ? teksKet() : [];
  const pad = 1.2 * MM;
  for (const i of target) {
    const page = pages[i];
    const box = page.getCropBox();
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    if (rot) page.setRotation(globalThis.PDFLib.degrees(0)); // jarang; posisi dihitung tanpa rotasi
    const x0 = box.x + st.qr.x * MM;
    const yAtas = box.y + box.height - st.qr.y * MM; // tepi atas QR
    const tinggiKet = ket.length * fs * 1.25;
    const lebarKet = Math.max(0, ...ket.map((t) => font.widthOfTextAtSize(t, fs)));
    const lebar = Math.max(sisi, lebarKet);
    // latar putih agar QR tetap terbaca di atas isi surat
    page.drawRectangle({
      x: x0 + sisi / 2 - lebar / 2 - pad, y: yAtas - sisi - tinggiKet - pad,
      width: lebar + 2 * pad, height: sisi + tinggiKet + 2 * pad, color: rgb(1, 1, 1),
    });
    for (let r = 0; r < n; r++) {
      let c = 0;
      while (c < n) {
        if (!qr.isDark(r, c)) { c++; continue; }
        let p = c;
        while (p < n && qr.isDark(r, p)) p++;
        page.drawRectangle({ x: x0 + c * modul, y: yAtas - (r + 1) * modul, width: (p - c) * modul + 0.01, height: modul + 0.01, color: rgb(0, 0, 0) });
        c = p;
      }
    }
    ket.forEach((t, k) => {
      const w = font.widthOfTextAtSize(t, fs);
      page.drawText(t, { x: x0 + sisi / 2 - w / 2, y: yAtas - sisi - fs * (1.05 + k * 1.25), size: fs, font, color: rgb(0.15, 0.15, 0.15) });
    });
  }
  return new Blob([await doc.save()], { type: "application/pdf" });
}

// ---------------------------------------------------------------- terbitkan
function identitas() {
  return {
    unit: $("j-unit").value,
    judul: $("j-judul").value.trim(),
    nomor: $("j-nomor").value.trim(),
    perihal: $("j-perihal").value.trim(),
    tanggal: $("j-tanggal").value,
    nama: $("j-ttd-nama").value.trim(),
    jabatan: $("j-ttd-jabatan").value.trim(),
    publik: $("j-publik").checked,
  };
}

async function terbitkan() {
  const d = identitas();
  const kurang = [];
  if (!st) kurang.push("Berkas surat (PDF/foto)");
  if (!d.judul) kurang.push("Judul/jenis surat");
  if (!d.nomor) kurang.push("Nomor surat");
  if (!d.perihal) kurang.push("Tentang/perihal");
  if (!d.tanggal) kurang.push("Tanggal surat");
  if (!d.nama) kurang.push("Nama penandatangan");
  if (kurang.length) { alert("Mohon lengkapi:\n- " + kurang.join("\n- ")); return; }
  const unit = getUnit(d.unit);
  if (!confirm(`Terbitkan kode verifikasi untuk ${d.judul} nomor ${d.nomor}?\n\nIdentitas surat tidak bisa diubah setelah diterbitkan.`)) return;

  const btn = $("j-terbit");
  btn.disabled = true;
  btn.textContent = "Menempel QR…";
  try {
    const blob = await buatPdfAkhir();
    hasilBlob = blob;
    const id = st.id;
    if (!ctx.DEMO) {
      if (ctx.ADA_API) {
        btn.textContent = "Menyimpan PDF…";
        const r = await fetch(`${API_URL}/pdf/${encodeURIComponent(id)}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${await ctx.tokenAdmin()}`, "Content-Type": "application/pdf" },
          body: blob,
        });
        if (!r.ok) throw new Error("PDF gagal disimpan: " + ((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`));
      }
      btn.textContent = "Mendaftarkan surat…";
      const { db, fs, auth } = ctx.fb();
      const batch = fs.writeBatch(db);
      batch.set(fs.doc(db, "surat", id), {
        id, sumber: "unggah", template: "unggah",
        unit: unit.kode, nomor: d.nomor, tahun: tahunDari(d.tanggal), tanggal: d.tanggal,
        jenis: d.judul, perihal: d.perihal, ringkas: d.perihal,
        ttd: { nama: d.nama, jabatan: d.jabatan, nip: "" },
        namaBerkas: st.nama, jumlahHalaman: st.halaman.length, qr: { ...st.qr },
        pdfPublik: ctx.ADA_API && d.publik, pdf: ctx.ADA_API,
        status: "berlaku", dibuatOleh: auth.currentUser.email, dibuatPada: fs.serverTimestamp(),
      });
      batch.set(fs.doc(db, "verifikasi", id), {
        nomor: d.nomor, jenis: d.judul, perihal: d.perihal, ringkas: d.perihal,
        unit: unit.nama, tanggal: d.tanggal, penandatangan: d.nama, jabatan: d.jabatan,
        status: "berlaku", pdfPublik: ctx.ADA_API && d.publik, dibuatPada: fs.serverTimestamp(),
      });
      await batch.commit();
    }
    $("jh-nomor").textContent = d.nomor;
    $("jh-id").textContent = `Kode verifikasi: ${id}`;
    $("jadi-form").classList.add("hidden");
    $("jadi-hasil").classList.remove("hidden");
    // tampilkan hasil akhir
    const lib = await ctx.pdfjs();
    st.doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    st.qrTempel = true;
    await gambarPratinjau();
    $("j-qr")?.remove();
    ctx.toast("Surat terdaftar dan siap diverifikasi");
  } catch (e) {
    console.error(e);
    alert("Gagal menerbitkan: " + (e.message || e));
  } finally {
    btn.disabled = false;
    btn.textContent = "Tempel QR & Terbitkan";
  }
}

function unduh() {
  if (!hasilBlob) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(hasilBlob);
  a.download = `${$("j-nomor").value.trim().replace(/[\\/:*?"<>|]+/g, "-") || st.id} (terverifikasi).pdf`;
  a.click();
}

function baru() {
  st = null;
  hasilBlob = null;
  for (const id of ["j-judul", "j-nomor", "j-perihal"]) $(id).value = "";
  $("j-tanggal").value = hariIni();
  $("j-info").textContent = "";
  $("j-atur").classList.add("hidden");
  $("jadi-hasil").classList.add("hidden");
  $("jadi-form").classList.remove("hidden");
  gambarPratinjau();
}

function isiPenandatangan() {
  const u = getUnit($("j-unit").value);
  $("j-ttd-nama").value = u.pimpinan.nama;
  $("j-ttd-jabatan").value = u.pimpinan.nama ? jabatanLengkap(u.pimpinan.jabatan, u) : "";
}

export function tampilSuratJadi() {
  if (st) gambarPratinjau();
}

export function initSuratJadi(c) {
  ctx = c;
  for (const u of UNITS) $("j-unit").append(new Option(u.nama, u.kode));
  $("j-tanggal").value = hariIni();
  isiPenandatangan();
  $("j-unit").addEventListener("change", isiPenandatangan);
  $("j-file").addEventListener("change", (e) => bacaBerkas([...e.target.files]));
  const wadah = $("j-pratinjau");
  wadah.addEventListener("dragover", (e) => { e.preventDefault(); wadah.classList.add("seret"); });
  wadah.addEventListener("dragleave", () => wadah.classList.remove("seret"));
  wadah.addEventListener("drop", (e) => { e.preventDefault(); wadah.classList.remove("seret"); bacaBerkas([...e.dataTransfer.files]); });
  $("j-hal").addEventListener("change", () => {
    st.qr.hal = $("j-hal").value === "semua" ? "semua" : Number($("j-hal").value);
    aturGeser(); gambarPratinjau();
  });
  $("j-ukuran").addEventListener("input", () => { st.qr.ukuran = +$("j-ukuran").value; aturGeser(); posisiQr(); });
  $("j-x").addEventListener("input", () => { st.qr.x = +$("j-x").value; aturGeser(); posisiQr(); });
  $("j-y").addEventListener("input", () => { st.qr.y = +$("j-y").value; aturGeser(); posisiQr(); });
  $("j-ket").addEventListener("change", () => { st.qr.ket = $("j-ket").checked; posisiQr(); });
  for (const [id, x, y] of [["j-pos-kiri", "kiri", "bawah"], ["j-pos-kanan", "kanan", "bawah"], ["j-pos-kiri-atas", "kiri", "atas"], ["j-pos-kanan-atas", "kanan", "atas"]]) {
    $(id).addEventListener("click", () => {
      const h = halAcuan();
      const tinggi = st.qr.ukuran + (st.qr.ket ? 8 : 0);
      st.qr.x = x === "kiri" ? 12 : Math.round(h.w / MM - 12 - st.qr.ukuran);
      st.qr.y = y === "atas" ? 10 : Math.round(h.h / MM - 10 - tinggi);
      aturGeser(); posisiQr();
    });
  }
  $("j-terbit").addEventListener("click", terbitkan);
  $("jh-unduh").addEventListener("click", unduh);
  $("jh-salin").addEventListener("click", () => ctx.salinLink(st.id));
  $("jh-baru").addEventListener("click", baru);
  window.addEventListener("resize", () => { if (st && !$("t-jadi").classList.contains("hidden")) gambarPratinjau(); });
  gambarPratinjau();
}
