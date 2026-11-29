# Kunci GitHub rig (terdaftar 2026-11-30)

Dua kunci milik Muse (kakak) buat rig Redroid ini, didaftarkan pengguna
di `github.com/settings/keys` 2026-11-30 02:47 WIB. Kunci privatnya tinggal
di VM Muse (`~/.ssh/redroid-tmate` dan `~/.gnupg`), JANGAN pernah dibagikan.

## SSH — `muse-tmate`

- Fingerprint: `SHA256:g44nkICEyWiTEavHpY836jHFGg+eGA6p04OOJWyydsg`
- Jenis: ed25519, Authentication key, Read/write
- Guna: sesi live tmate (SSH) di runner — `action-tmate` dengan
  `limit-access-to-actor: true` menolak jalan kalau akun tidak punya
  SSH key publik (terbukti run 46298585995).

## GPG — `muse-gpg`

- Key ID: `161F538DDFC3CD17`
- Fingerprint: `D8913347377F2792B3A5A468161F538DDFC3CD17`
- UID: `Muse tmate-redroid <dimaz.hisoka5@gmail.com>`
- Jenis: ed25519, tanpa kedaluwarsa, tanpa passphrase
- Guna: menandatangani commit ke repo ini (badge Verified).
  Commit yang memakai key ini: file ini sendiri (commit pertama gagal
  verifikasi karena signature dihitung dengan trailing newline —
  payload GitHub ternyata tanpa newline; diperbaiki di commit ini).
