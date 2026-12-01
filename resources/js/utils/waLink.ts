// Nomor WhatsApp baik datang sebagai "08..", "62..", "8..", atau dengan
// pemisah. Ikon wa.me dibangun dari satu sumber (Pengaturan Situs) via
// helper ini, dipakai footer publik dan pratinjau admin agar identik.
export function waNumber(raw: string | null | undefined): string {
    const digits = (raw ?? "").replace(/\D/g, "");
    if (digits === "") return "";
    if (digits.startsWith("62")) return digits;
    if (digits.startsWith("0")) return `62${digits.slice(1)}`;
    if (digits.startsWith("8")) return `62${digits}`;
    return digits;
}

// Pesan sambutan dipakai tombol "Hubungi Kami" agar customer cukup menekan
// Kirim di WhatsApp. Nomor dan pesan tetap berasal dari konfigurasi situs.
export const WA_CONTACT_MESSAGE =
    "Halo Nusantara Digital Solution, saya ingin bertanya mengenai layanan yang tersedia. Mohon informasi lebih lanjut. Terima kasih.";

/**
 * Pesan WhatsApp untuk sebuah promo. Nama promo selalu berasal dari data promo
 * yang sedang dibuka/diklik, jadi admin penerima langsung tahu penawarannya.
 */
export function promoWhatsAppMessage(promoTitle: string): string {
    return `Halo Nusantara Digital Solution, saya tertarik dengan promo ${promoTitle}. Mohon informasi lebih lanjut mengenai promo ini. Terima kasih.`;
}

/**
 * Satu-satunya pembangun tautan WhatsApp promo. Dipakai semua CTA promo supaya
 * format nomor dan pesan selalu sama: angka internasional tanpa +/spasi/strip,
 * pesan ter-encode, dan string kosong bila nomor belum dikonfigurasi.
 */
export function promoWhatsAppUrl(
    raw: string | null | undefined,
    promoTitle: string
): string {
    const digits = waNumber(raw);
    if (digits === "") return "";
    return `https://wa.me/${digits}?text=${encodeURIComponent(promoWhatsAppMessage(promoTitle))}`;
}

export function waMeLink(raw: string | null | undefined, message?: string): string {
    const digits = waNumber(raw);
    if (digits === "") return "";

    const base = `https://wa.me/${digits}`;
    return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}
