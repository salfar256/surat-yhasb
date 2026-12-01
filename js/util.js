// Fungsi bantu umum

const BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const HARI = ["Ahad", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const ROMAWI = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Teks bebas -> paragraf HTML (baris kosong = paragraf baru, enter = baris baru)
export function paragraf(s, cls = "") {
  const t = String(s ?? "").trim();
  if (!t) return "";
  return t
    .split(/\n\s*\n/)
    .map((p) => `<p class="${cls}">${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

function toDate(iso) {
  if (!iso) return null;
  const [y, m, d] = String(iso).split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

// "2026-12-01" -> "1 Desember 2026"
export function tglIndo(iso) {
  const d = toDate(iso);
  if (!d) return esc(iso || "");
  return `${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`;
}

// "2026-12-01" -> "Selasa, 1 Desember 2026"
export function hariTglIndo(iso) {
  const d = toDate(iso);
  if (!d) return esc(iso || "");
  return `${HARI[d.getDay()]}, ${tglIndo(iso)}`;
}

export function bulanRomawi(iso) {
  const d = toDate(iso) || new Date();
  return ROMAWI[d.getMonth()];
}

export function tahunDari(iso) {
  const d = toDate(iso) || new Date();
  return d.getFullYear();
}

export function hariIni() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Tahun pelajaran dari tanggal: Juli–Desember 2026 -> 2026/2027
export function tahunPelajaran(iso) {
  const d = toDate(iso) || new Date();
  const y = d.getFullYear();
  return d.getMonth() >= 6 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
}

// ID acak tanpa huruf yang mirip (0/O, 1/I/L): XXXX-XXXX-XXXX
export function idAcak() {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const buf = new Uint32Array(12);
  crypto.getRandomValues(buf);
  let s = "";
  for (let i = 0; i < 12; i++) {
    s += abc[buf[i] % abc.length];
    if (i === 3 || i === 7) s += "-";
  }
  return s;
}

export function formatNomor(urut, kodeYayasan, unit, iso) {
  const no = /^\d+$/.test(String(urut)) ? String(urut).padStart(3, "0") : "___";
  const bagian = [no, kodeYayasan];
  if (unit.nomorKode) bagian.push(unit.nomorKode);
  bagian.push(bulanRomawi(iso), tahunDari(iso));
  return bagian.join("/");
}
