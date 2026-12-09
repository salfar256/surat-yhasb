// Layanan kecil e-Surat YHASB untuk menyimpan PDF surat di Railway Bucket.
//
//   PUT  /pdf/:id          (admin)  unggah PDF surat  -> surat/<id>.pdf
//   DELETE /surat/:id      (admin)  hapus permanen PDF + semua lampiran surat
//   GET  /pdf/:id          (admin)  isi PDF arsip
//   GET  /pdf/:id/link     (admin)  link unduh sementara untuk arsip
//   PUT/GET /lampiran/:id/:n (admin) gambar lampiran surat (n=1..10) atau PDF lampiran (n=p1..p5)
//   PUT/GET/DELETE /aset/:kunci/:jenis (admin) tanda tangan/stempel PNG per orang (jenis = ttd|stempel|posisi)
//   GET  /berkas/:id       (publik) isi PDF untuk pratinjau di halaman verifikasi
//   GET  /lihat/:id        (publik) buka PDF dari halaman verifikasi,
//                                   hanya jika verifikasi/<id>.pdfPublik == true
//                                   dan surat belum dicabut
//
// Admin = token Firebase Auth (login Google) dengan email di ADMIN_EMAILS.
// Kunci bucket hanya ada di server ini, tidak pernah dikirim ke browser.

import http from "node:http";
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createRemoteJWKSet, jwtVerify } from "jose";

const env = (k, d) => process.env[k] ?? d;
const PORT = Number(env("PORT", 8080));
const PROJECT_ID = env("FIREBASE_PROJECT_ID", "surat-yhasb");
const FIREBASE_API_KEY = env("FIREBASE_API_KEY", "");
const ADMIN_EMAILS = env("ADMIN_EMAILS", "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
const ORIGINS = env("ALLOWED_ORIGINS", "https://surat.ibnuaqileducationcenter.id").split(",").map((s) => s.trim());
const BATAS_UKURAN = Number(env("MAX_PDF_MB", 15)) * 1024 * 1024;
const BUCKET = env("BUCKET");

const s3 = new S3Client({
  endpoint: env("ENDPOINT"),
  region: env("REGION", "auto"),
  forcePathStyle: env("URL_STYLE", "virtual-hosted") === "path",
  credentials: { accessKeyId: env("ACCESS_KEY_ID", ""), secretAccessKey: env("SECRET_ACCESS_KEY", "") },
});

const JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);

const POLA_ID = /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const kunci = (id) => `surat/${id}.pdf`;

class Galat extends Error {
  constructor(status, pesan) { super(pesan); this.status = status; }
}

async function cekAdmin(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || "");
  if (!m) throw new Galat(401, "Perlu login");
  let p;
  try {
    ({ payload: p } = await jwtVerify(m[1], JWKS, {
      issuer: `https://securetoken.google.com/${PROJECT_ID}`,
      audience: PROJECT_ID,
    }));
  } catch {
    throw new Galat(401, "Token tidak valid");
  }
  const email = String(p.email || "").toLowerCase();
  const lewatPassword = p.firebase?.sign_in_provider === "password";
  if (!ADMIN_EMAILS.includes(email) || !(p.email_verified || lewatPassword)) throw new Galat(403, "Bukan admin");
  return email;
}

async function bacaVerifikasi(id) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/verifikasi/${id}` +
    (FIREBASE_API_KEY ? `?key=${encodeURIComponent(FIREBASE_API_KEY)}` : "");
  const r = await fetch(url);
  if (r.status === 404) return null;
  if (!r.ok) throw new Galat(502, "Gagal membaca data verifikasi");
  const f = (await r.json()).fields || {};
  return { pdfPublik: f.pdfPublik?.booleanValue === true, status: f.status?.stringValue || "" };
}

async function bacaBody(req) {
  const potong = [];
  let total = 0;
  for await (const c of req) {
    total += c.length;
    if (total > BATAS_UKURAN) throw new Galat(413, "File terlalu besar");
    potong.push(c);
  }
  return Buffer.concat(potong);
}

const linkUnduh = (id, detik) =>
  getSignedUrl(s3, new GetObjectCommand({
    Bucket: BUCKET,
    Key: kunci(id),
    ResponseContentType: "application/pdf",
    ResponseContentDisposition: `inline; filename="surat-${id}.pdf"`,
  }), { expiresIn: detik });

async function adaFile(id) {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: kunci(id) }));
    return true;
  } catch (e) {
    if (e?.$metadata?.httpStatusCode === 404 || e?.name === "NotFound") return false;
    throw e;
  }
}

function cors(req, res) {
  const o = req.headers.origin;
  if (o && (ORIGINS.includes(o) || ORIGINS.includes("*"))) {
    res.setHeader("Access-Control-Allow-Origin", o);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
}

const json = (res, status, obj) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
};

function halaman(res, status, judul, pesan) {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${judul}</title><body style="font-family:system-ui,sans-serif;max-width:480px;margin:15vh auto;padding:0 20px;text-align:center;color:#333">
<h2>${judul}</h2><p>${pesan}</p></body>`);
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

  const url = new URL(req.url, "http://x");
  const bagian = url.pathname.split("/").filter(Boolean);

  try {
    if (url.pathname === "/" || url.pathname === "/health") return json(res, 200, { ok: true });

    // PUT /pdf/:id
    if (req.method === "PUT" && bagian[0] === "pdf" && bagian.length === 2) {
      const id = bagian[1];
      if (!POLA_ID.test(id)) throw new Galat(400, "ID tidak valid");
      const email = await cekAdmin(req);
      const isi = await bacaBody(req);
      if (isi.subarray(0, 5).toString() !== "%PDF-") throw new Galat(400, "Bukan file PDF");
      await s3.send(new PutObjectCommand({
        Bucket: BUCKET, Key: kunci(id), Body: isi, ContentType: "application/pdf",
        Metadata: { diunggaholeh: email },
      }));
      return json(res, 200, { ok: true, ukuran: isi.length });
    }

    // PUT /lampiran/:id/:n (admin) dan GET /lampiran/:id/:n (admin): gambar lampiran surat
    if (bagian[0] === "lampiran" && bagian.length === 3 && (req.method === "PUT" || req.method === "GET")) {
      // :n = 1..10 untuk gambar, p1..p5 untuk file PDF lampiran,
      // atau ttd/stempel untuk salinan gambar tanda tangan & stempel pada surat ini
      const id = bagian[1];
      const pdf = /^p\d+$/.test(bagian[2]);
      const ttd = /^(ttd|stempel)[23]?$/.test(bagian[2]);
      const n = Number(pdf ? bagian[2].slice(1) : bagian[2]);
      if (!POLA_ID.test(id) || (!ttd && (!Number.isInteger(n) || n < 1 || n > (pdf ? 5 : 10)))) throw new Galat(400, "Alamat tidak valid");
      await cekAdmin(req);
      const kunciGambar = ttd ? `lampiran/${id}/${bagian[2]}.png` : pdf ? `lampiran/${id}/${n}.pdf` : `lampiran/${id}/${n}.jpg`;
      if (req.method === "PUT") {
        const isi = await bacaBody(req);
        let tipe;
        if (pdf) {
          if (isi.subarray(0, 5).toString() !== "%PDF-") throw new Galat(400, "Bukan file PDF");
          tipe = "application/pdf";
        } else {
          const jpeg = isi[0] === 0xff && isi[1] === 0xd8;
          const png = isi.subarray(0, 4).toString("hex") === "89504e47";
          if (!jpeg && !png) throw new Galat(400, "Bukan file gambar JPEG/PNG");
          tipe = jpeg ? "image/jpeg" : "image/png";
        }
        await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: kunciGambar, Body: isi, ContentType: tipe }));
        return json(res, 200, { ok: true, ukuran: isi.length });
      }
      let obj;
      try {
        obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: kunciGambar }));
      } catch (e) {
        if (e?.$metadata?.httpStatusCode === 404 || e?.name === "NoSuchKey") throw new Galat(404, "Lampiran tidak ditemukan");
        throw e;
      }
      res.writeHead(200, { "Content-Type": obj.ContentType || "image/jpeg", "Cache-Control": "private, max-age=3600" });
      for await (const potong of obj.Body) res.write(potong);
      return res.end();
    }

    // PUT/GET/DELETE /aset/:kunci/:jenis (admin): tanda tangan & stempel PNG yang dipakai ulang.
    // kunci = nama orang (huruf kecil-tanda-hubung) atau kode unit lama; posisi = pengaturan ukuran/letak (JSON).
    if (bagian[0] === "aset" && bagian.length === 3 && ["PUT", "GET", "DELETE"].includes(req.method)) {
      const [, pemilik, jenis] = bagian;
      if (!/^[A-Za-z0-9-]{2,60}$/.test(pemilik) || !["ttd", "stempel", "posisi"].includes(jenis)) throw new Galat(400, "Alamat tidak valid");
      await cekAdmin(req);
      const posisi = jenis === "posisi";
      const k = `aset/${pemilik}/${jenis}.${posisi ? "json" : "png"}`;
      if (req.method === "PUT") {
        const isi = await bacaBody(req);
        if (posisi) {
          if (isi.length > 4096) throw new Galat(413, "Terlalu besar");
          try { JSON.parse(isi.toString()); } catch { throw new Galat(400, "Bukan JSON"); }
        } else if (isi.subarray(0, 4).toString("hex") !== "89504e47") throw new Galat(400, "Bukan file PNG");
        await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: k, Body: isi, ContentType: posisi ? "application/json" : "image/png" }));
        return json(res, 200, { ok: true });
      }
      if (req.method === "DELETE") {
        await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: k }));
        return json(res, 200, { ok: true });
      }
      let obj;
      try {
        obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: k }));
      } catch (e) {
        if (e?.$metadata?.httpStatusCode === 404 || e?.name === "NoSuchKey") throw new Galat(404, "Belum ada");
        throw e;
      }
      res.writeHead(200, { "Content-Type": posisi ? "application/json" : "image/png", "Cache-Control": "no-store" });
      for await (const potong of obj.Body) res.write(potong);
      return res.end();
    }

    // DELETE /surat/:id (admin): hapus permanen PDF surat dan semua lampirannya dari bucket
    if (req.method === "DELETE" && bagian[0] === "surat" && bagian.length === 2) {
      const id = bagian[1];
      if (!POLA_ID.test(id)) throw new Galat(400, "ID tidak valid");
      const email = await cekAdmin(req);
      const kunciHapus = [kunci(id)];
      let token;
      do {
        const daftar = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: `lampiran/${id}/`, ContinuationToken: token }));
        for (const o of daftar.Contents || []) kunciHapus.push(o.Key);
        token = daftar.IsTruncated ? daftar.NextContinuationToken : undefined;
      } while (token);
      for (const k of kunciHapus) await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: k }));
      console.log(`hapus ${id} oleh ${email}: ${kunciHapus.length} berkas`);
      return json(res, 200, { ok: true, dihapus: kunciHapus.length });
    }

    // GET /pdf/:id (admin): isi PDF arsip untuk ditampilkan di aplikasi
    if (req.method === "GET" && bagian[0] === "pdf" && bagian.length === 2) {
      const id = bagian[1];
      if (!POLA_ID.test(id)) throw new Galat(400, "ID tidak valid");
      await cekAdmin(req);
      let obj;
      try {
        obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: kunci(id) }));
      } catch (e) {
        if (e?.$metadata?.httpStatusCode === 404 || e?.name === "NoSuchKey") throw new Galat(404, "PDF belum tersimpan");
        throw e;
      }
      res.writeHead(200, { "Content-Type": "application/pdf", "Cache-Control": "private, no-store" });
      for await (const potong of obj.Body) res.write(potong);
      return res.end();
    }

    // GET /pdf/:id/link
    if (req.method === "GET" && bagian[0] === "pdf" && bagian[2] === "link" && bagian.length === 3) {
      const id = bagian[1];
      if (!POLA_ID.test(id)) throw new Galat(400, "ID tidak valid");
      await cekAdmin(req);
      if (!(await adaFile(id))) throw new Galat(404, "PDF belum tersimpan");
      return json(res, 200, { url: await linkUnduh(id, 600) });
    }

    // GET /lihat/:id (publik)  -> alihkan ke link PDF sementara
    // GET /berkas/:id (publik) -> isi PDF langsung (untuk pratinjau di halaman verifikasi)
    if (req.method === "GET" && (bagian[0] === "lihat" || bagian[0] === "berkas") && bagian.length === 2) {
      const id = String(bagian[1]).toUpperCase();
      const tolak = (status, judul, pesan) =>
        bagian[0] === "lihat" ? halaman(res, status, judul, pesan) : json(res, status, { error: judul });
      if (!POLA_ID.test(id)) return tolak(400, "Kode tidak valid", "Format kode verifikasi tidak dikenali.");
      const v = await bacaVerifikasi(id);
      if (!v) return tolak(404, "Surat tidak terdaftar", "Kode ini tidak ada dalam arsip resmi.");
      if (v.status === "dicabut") return tolak(410, "Surat sudah dicabut", "Salinan surat ini tidak ditampilkan lagi.");
      if (!v.pdfPublik) return tolak(403, "Salinan tidak ditampilkan", "Salinan surat ini tidak dibuka untuk umum. Data keasliannya tetap bisa dilihat di halaman verifikasi.");
      if (bagian[0] === "lihat") {
        if (!(await adaFile(id))) return tolak(404, "Salinan belum tersedia", "PDF surat ini belum tersimpan.");
        res.writeHead(302, { Location: await linkUnduh(id, 300), "Cache-Control": "no-store" });
        return res.end();
      }
      let obj;
      try {
        obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: kunci(id) }));
      } catch (e) {
        if (e?.$metadata?.httpStatusCode === 404 || e?.name === "NoSuchKey") return tolak(404, "Salinan belum tersedia");
        throw e;
      }
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="surat-${id}.pdf"`,
        "Cache-Control": "private, max-age=300",
        ...(obj.ContentLength ? { "Content-Length": String(obj.ContentLength) } : {}),
      });
      for await (const potong of obj.Body) res.write(potong);
      return res.end();
    }

    json(res, 404, { error: "Tidak ditemukan" });
  } catch (e) {
    const status = e instanceof Galat ? e.status : 500;
    if (status === 500) console.error(e);
    json(res, status, { error: e instanceof Galat ? e.message : "Kesalahan server" });
  }
});

server.listen(PORT, () => console.log(`e-Surat server di port ${PORT}`));
