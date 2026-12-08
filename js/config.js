// =====================================================================
// KONFIGURASI APLIKASI SURAT YHASB
// Bagian yang WAJIB diganti ditandai dengan "GANTI".
// =====================================================================

// 1) Konfigurasi Firebase.
//    Ambil dari: Firebase Console > Project settings (ikon gerigi) >
//    General > "Your apps" > Web app > SDK setup and configuration > Config.
//    Nilai-nilai ini memang aman terlihat publik; keamanan dijaga oleh
//    firestore.rules dan login.
export const firebaseConfig = {
  apiKey: "AIzaSyCmRLPIWn8FrZu91EIR43zAkuJBW2dK_M8",
  authDomain: "surat-yhasb.firebaseapp.com",
  projectId: "surat-yhasb",
  storageBucket: "surat-yhasb.firebasestorage.app",
  messagingSenderId: "516682847683",
  appId: "1:516682847683:web:da76ec574f542403bf5976",
};

// 2) Email Google yang boleh login dan membuat surat.
//    Email yang sama juga harus ditulis di firestore.rules.
export const ADMIN_EMAILS = [
  "GANTI_EMAIL_ANDA@gmail.com",
];

// 3) Alamat halaman verifikasi (tujuan QR).
//    Tidak perlu diubah kecuali subdomainnya berbeda.
export const VERIFY_URL = "https://surat.ibnuaqileducationcenter.id/verifikasi/";

// 4) Alamat layanan penyimpanan PDF di Railway (tanpa garis miring di akhir).
//    Kosongkan ("") jika PDF tidak ingin disimpan.
export const API_URL = "https://surat-api-production-904cd7c0.up.railway.app";

// 5) Kode yayasan di nomor surat: 001/YHASB/SMA/XII/2026
export const KODE_YAYASAN = "YHASB";
