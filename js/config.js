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
  apiKey: "GANTI_API_KEY",
  authDomain: "surat-yhasb.firebaseapp.com",
  projectId: "surat-yhasb",
  storageBucket: "surat-yhasb.appspot.com",
  messagingSenderId: "GANTI_SENDER_ID",
  appId: "GANTI_APP_ID",
};

// 2) Email Google yang boleh login dan membuat surat.
//    Email yang sama juga harus ditulis di firestore.rules.
export const ADMIN_EMAILS = [
  "GANTI_EMAIL_ANDA@gmail.com",
];

// 3) Alamat halaman verifikasi (tujuan QR).
//    Tidak perlu diubah kecuali subdomainnya berbeda.
export const VERIFY_URL = "https://surat.ibnuaqileducationcenter.id/verifikasi/";

// 4) Kode yayasan di nomor surat: 001/YHASB/SMA/XII/2026
export const KODE_YAYASAN = "YHASB";
