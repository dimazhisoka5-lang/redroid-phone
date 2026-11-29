# HP Ketiga — GitHub Actions ARM64 + Redroid (buat tes mod game)

HP ketiga di armada tes: **runner `ubuntu-24.04-arm` (ARM64 beneran, 4 vCPU/16 GB) + Redroid 13
64-bit-only (Android-in-Docker)**. Pola ini terbukti di proyek game-engine nyata (kirikiroid2-web:
adb + Frida jalan di atas Redroid di runner yang sama).

Kenapa ini yang dipilih:
- **Gratis ongoing, tanpa kartu.** Repo PUBLIK = Actions gratis tanpa cap menit/bulan.
  (Repo privat jatahnya ±2.000 menit/bulan.) Daftar cuma butuh akun GitHub.
- **Kendali agen penuh:** trigger lewat API, install/launch/screenshot/logcat otomatis
  di dalam job, hasil diunduh sebagai artifact; sesi live via tmate (SSH) kalau perlu
  kendali manual.
- **ARM64 asli** — game ARM64 yang crash (SIGABRT) di emulator x86 Revyl/Emuly bisa
  jalan di sini (soal GPU lihat catatan di bawah).

## Cara kerja

Tiap run = HP baru (ephemeral):
1. Runner nyalain Redroid 13 ARM64 (binder + Docker, ±1–3 menit).
2. APK diunduh dari URL yang dikasih pas trigger (bukan dari repo — repo publik,
   jadi APK jangan disimpan di repo; dan artifact cuma 500 MB).
   **Link Google Drive mentah juga bisa** (`drive.google.com/file/d/<ID>/view`,
   file harus di-share "Anyone with the link") — workflow mengubah otomatis ke
   direct download + lewati warning virus-scan, dan gagal keras kalau yang
   keunduh ternyata halaman HTML.
3. APK diinstal, dibuka, ditunggu, lalu diambil screenshot + logcat + status
   proses (RUNNING / CRASHED) sebagai artifact `hasil-tes`. Izin overlay
   dikasih dulu sebelum launch (biar menu mod melayang tidak menendang game
   ke Settings); verdict dilengkapi hitung `FATAL EXCEPTION` di logcat.
4. Kalau `live: true`, sesudah tes ada sesi tmate (SSH, maks 6 jam) buat kendali
   manual lewat adb dari laptop/VM.

## Setup (sekali saja)

1. Buat repo **publik** baru di GitHub, misal `redroid-phone`.
2. Push isi folder ini ke repo itu (yang penting `.github/workflows/redroid-phone.yml`).
3. Selesai — tidak ada secret, tidak ada kartu, tidak ada billing.

## Cara pakai

**Lewat web GitHub:** buka repo → tab Actions → workflow "Redroid Phone" →
Run workflow → isi `apk_url` (URL unduhan langsung APK-nya, atau link Drive
mentah), `wait_seconds` (default 45), `taps` (opsional, format
`x,y,tunggu; x,y,tunggu` buat tap otomatis sesudah tunggu), centang `live`
kalau mau sesi SSH, centang `frida_test` kalau mau uji hook Frida scripted
(attach ke gadget di port 27042, jalankan `frida-test/hook.js`, tap tombol,
cek hasil — bukti: `frida.log`, `frida-verdict.txt`, `uidump-before/after.xml`,
`shot2.png`) → Run. Hasilnya di bagian Artifacts run itu (`hasil-tes`:
`shot0.png` sebelum tap, `shot1.png` sesudah tap, `logcat.txt`, `dumpsys.txt`,
`verdict.txt`, `fatal.txt`).
- **Sesi live (tmate) butuh SSH public key di profil GitHub pemicu run**
  (Settings → SSH and GPG keys). Tanpa itu tmate gagal: `No public SSH keys
  registered with <user>'s GitHub profile` (terbukti run 46298585995). Kalau
  belum ada key, pakai `frida_test` (scripted, tanpa tmate) buat kerja Frida.

**Lewat terminal (butuh token):** `./trigger.sh <owner/repo> <apk_url> [wait_seconds] [live]`
dengan `GH_TOKEN` = Personal Access Token (scope `repo` + `workflow`) di environment.
Skrip ini trigger run-nya, nunggu selesai, lalu unduh artifact ke `./hasil-tes/`.

URL APK harus unduhan langsung (misal link Muse storage atau file host langsung).
APK 650 MB muat (disk runner 14 GB), tapi JANGAN di-upload sebagai artifact
GitHub (batas 500 MB) — selalu unduh pas runtime dari URL.

## Batasan (jujur)

- **GPU software** (SwiftShader) — game 3D berat bakal lemot; yang dites di sini
  terutama: instal, launch, crash/tidak, menu muncul, hook jalan (via logcat).
- **Tanpa Play Store** — game yang wajib login Play Services bisa gagal login.
- **Android 13** (Redroid 13 64-bit-only) — bukan Android 14/15/16.
- **Tiap run maks 6 jam**, HP-nya hilang sesudah run selesai — data tes cuma yang
  ada di artifact.
- **Sesi live (tmate)** cuma bisa diakses pemicu run-nya (SSH key dia) —
  dan wajib ada SSH public key di profil GitHub-nya (lihat atas).

## Langkah berikut (kalau v1 ini jalan)

- ~~Tambah Frida~~ **SELESAI 2026-11-30:** step Frida scripted (input
  `frida_test`) — venv frida-tools 14.13.2 + frida core 17.27.4 dipin,
  forward host 27043 → device 27042, hook `frida-test/hook.js`, tap dari
  bounds dump, verdict `FRIDA_HOOK_OK`. Terbukti run 46299688394
  (aplikasi uji FridaTest: "Premium: NO" → "Premium: YES", hook fired).
  Jebakan: pip runner tanpa flag `--break-system-externally-managed`
  (pakai venv); port 27042 di runner kadang terpakai (pakai 27043).
- Tap otomatis sudah ada (input `taps`); tinggal tambah skenario tap per game.
