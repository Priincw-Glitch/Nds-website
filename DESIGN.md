# DESIGN.md — Nusantara Digital Solution (NDS)

> Dokumen ini mengikuti kode aktual. Sumber kebenaran token ada di
> `resources/css/app.css` (`@theme`). Jika README, catatan lama, atau laporan
> audit menyebut nilai lain, nilai di `app.css` yang berlaku.

---

## 1. Arah desain

**White Corporate Minimalist + Navy Interaction.**

NDS adalah mitra teknologi B2B: tenang, rapi, dan dapat dipercaya. Navbar putih
menjadi acuan visual. Navy adalah identitas sekaligus warna interaksi utama.
White space digunakan secara lapang; dekorasi hanya boleh punya fungsi.

- Bersih, profesional, elegan, minimalis.
- Tidak meniru template SaaS generik: hindari gradien warna-warni, glow tebal,
  dan kartu yang semua tampil sama.
- Struktur boleh bervariasi (split, grid asimetris, tabel), tetapi warnanya tidak.

---

## 2. Brand palette

| Peran | Token Tailwind | Hex | Catatan |
| --- | --- | --- | --- |
| Corporate Navy | `navy`, `primary` | `#10264A` | Brand + interaksi utama |
| Deep Navy | `deep-navy`, `primary-hover` | `#0B1730` | Surface gelap, hover |
| Navy aktif | `primary-active` | `#07132A` | State ditekan |
| White | `white` | `#FFFFFF` | Navbar dan surface utama |
| Soft Gray | `light-gray` | `#F5F7FA` | Background alternatif |
| Slate | `slate` | `#64748B` | Teks sekunder di atas white |
| Border | `border-soft` | `#E2E8F0` | Pemisah default |
| Navy Tint | `electric-light` | `#EAF1FF` | Background aksen navy, hover surface |
| Crimson | `crimson` | `#E52532` | Aksen komersial terbatas |
| Crimson Dark | `crimson-dark` | `#C41E29` | Hover crimson |
| Electric Blue | `tech-blue` | `#2563EB` | Aksen teknologi sekunder |

`primary`, `primary-hover`, `primary-active`, dan `focus-ring` adalah token
interaksi. `navy` adalah token identitas. Keduanya kebetulan bernilai sama
secara sengaja agar interaksi dan brand tidak berantai.

### Aturan navy

- Tombol utama, link, fokus, progress bar, dan menu aktif memakai navy.
- Navbar tetap putih solid saat scroll; border bawah opsional dan sangat tipis.
- Hover primary memakai `primary-hover`, active memakai `primary-active`.
- Jangan memakai `backdrop-filter` atau glow pada tombol.

### Aturan Electric Blue

- Hanya untuk aksen teknologi: ikon kecil, dot indikator, garis dekoratif,
  badge `info`, dan efek cahaya di atas surface gelap.
- Dilarang sebagai background tombol utama, warna link default, atau fokus ring
  di atas surface terang.
- `spotlight-glow` (`#4DA6F8`) adalah lapisan cahaya dekoratif, bukan warna
  brand, teks, atau surface.

### Aturan crimson

- Hanya untuk penawaran/promo, badge komersial, dan aksi destruktif.
- Bukan warna tombol universal.
- Teks crimson di atas tint memakai `crimson-dark`, bukan `crimson` polos.

---

## 3. Semantic colors

Warna status tidak mengikuti brand. Jangan mengubahnya menjadi navy demi
keseragaman. Setiap status punya pasangan foreground/background/border yang
sudah diuji kontrasnya.

| Status | Indicator | Foreground | Background | Border |
| --- | --- | --- | --- | --- |
| Success | `success` `#10B981` | `success-fg` `#047857` | `success-bg` `#ECFDF5` | `success-border` `#A7F3D0` |
| Warning | `warning` `#F59E0B` | `warning-fg` `#92400E` | `warning-bg` `#FFFBEB` | `warning-border` `#FDE68A` |
| Danger | `danger` `#EF4444` | `danger-fg` `#991B1B` | `danger-bg` `#FEF2F2` | `danger-border` `#FECACA` |
| Info | `info` `#2563EB` | `info-fg` `#1D4ED8` | `info-bg` `#EFF6FF` | `info-border` `#BFDBFE` |
| Pending | `pending` `#6366F1` | `pending-fg` `#4338CA` | `pending-bg` `#EEF2FF` | `pending-border` `#C7D2FE` |
| Neutral | — | `neutral-fg` `#475569` | `neutral-bg` `#F1F5F9` | `neutral-border` `#E2E8F0` |

Gunakan pasangan lengkap, misalnya
`bg-success-bg text-success-fg border-success-border` — jangan mencampur
`text-success` dengan `bg-success-bg` untuk teks kecil.

Kelas siap pakai: `.badge-success`, `.badge-warning`, `.badge-danger`,
`.badge-info`, `.badge-pending`, `.badge-neutral`, `.badge-primary`,
`.badge-secondary`, `.badge-crimson`.

---

## 4. Surface, border, shadow

- Surface utama: `bg-white`.
- Surface alternatif: `bg-light-gray`.
- Surface aksen: `bg-electric-light`.
- Surface netral tambahan: `bg-surface-muted` (`#F1F5F9`).
- Baris tabel hover: `bg-row-hover` (`#F8FAFD`).
- Border: `border-soft` untuk default, `border-strong` untuk penekanan.

| Token | Utilitas | Penggunaan |
| --- | --- | --- |
| `shadow-subtle` | `shadow-subtle` | Kartu Padat, input, header meja |
| `shadow-default` | `shadow-default` | Kartu konten, popover ringan |
| `shadow-elevated` | `shadow-elevated` | Hover kartu, dropdown |
| `shadow-modal` | `shadow-modal` | Dialog, popup, toast |
| `shadow-glow` | `shadow-glow` | Dot indikator teknologi |

Dilarang: `shadow-2xl`, `shadow-[rgba(...)]` baru, dan glow besar pada kartu.

---

## 5. Typography

- Font: `Inter` dengan fallback sistem (token `--font-sans`).
- Heading memakai `heading-1` sampai `heading-4`; warnanya `navy`.
- `hero-title` khusus teks di atas surface gelap.
- Body: `text-body-text`, line-height bawaan Tailwind.
- Caption dan label memakai `text-caption` / `text-label` dari `@theme`.
- Tracking heading: `-0.02em`; jangan menambah letter-spacing dekoratif.

---

## 6. Contoh penggunaan

```tsx
// CTA utama: navy, bukan electric blue
<Button variant="primary">Simpan Perubahan</Button>

// CTA sekunder: white + border
<Button variant="secondary">Batal</Button>

// Status: pasangan foreground/background/border dari token yang sama
<span className="rounded-full border border-success-border bg-success-bg px-2 py-1 text-xs font-semibold text-success-fg">
    Aktif
</span>

// Surface alternatif + teks navy
<section className="bg-light-gray py-20 text-navy">...</section>

// Fokus: token, bukan angka yang ditebak
<input className="focus-visible:ring-2 focus-visible:ring-primary" />

// Aksi destruktif: token danger, bukan palet red mentah
<button className="btn-danger">Hapus</button>
```

---

## 7. Penggunaan yang dilarang

- Tombol primary/link memakai `tech-blue` atau `electric-blue`.
- `bg-primary` diganti `bg-tech-blue` di komponen baru.
- Crimson sebagai warna tombol umum.
- Hardcoded hex di TSX (`#4da6f8`, `#2563EB`, dll.).
- `shadow-[...]` dan `bg-red-*`/`text-emerald-*` untuk status baru.
- `text-body-text/50` atau `/60` untuk teks kecil: kontrasnya 2.34:1 dan
  2.88:1 di atas white. Pakai `text-slate`.
- Teks `text-white/40` di atas navy: 3.60:1. Minimum `text-white/70`.
- `text-slate` di atas `bg-light-gray` (4.43:1): pakai `text-body-text`.
- `tailwind.config.js` baru. Proyek memakai Tailwind CSS 4 lewat
  `@tailwindcss/vite` dan `@theme`.

---

## 8. Catatan migrasi

Beberapa nama token lama sengaja dipertahankan karena pemakaiannya luas dan
nilainya sudah sesuai palette final: `light-gray` (Soft Gray),
`electric-light` (Navy Tint), `tech-blue` (Electric Blue), `body-text` (dark
slate), `body-dark`. Alias yang menduplikasi nilai sudah dihapus.

`welcome.blade.php` masih berisi palet default Laravel dan tidak mengikuti
tema NDS; halaman tersebut tidak termasuk alur aplikasi dan disengaja tidak
disentuh pada Phase 1.
