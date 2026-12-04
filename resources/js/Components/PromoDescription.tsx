import { useMemo } from "react";

// Deskripsi promo disimpan apa adanya oleh Admin. Sebagian promo lama memakai
// baris berawalan "*" atau "-" sebagai poin, sehingga teks tersebut perlu
// ditampilkan sebagai list tanpa mengubah data yang tersimpan. Baris biasa
// tetap menjadi paragraf agar deskripsi naratif tidak ikut terpecah.
type DescriptionBlock =
    | { type: "paragraph"; text: string }
    | { type: "list"; items: string[] };

// Tanda "-" wajib diikuti spasi supaya nominal seperti "-50%" tidak dianggap
// poin. Tanda "*", "•", dan "·" boleh langsung menempel pada teks.
const BULLET_PATTERN = /^(?:[-–—]\s+|\*\s*|•\s*|·\s*)(.+)$/;

// Dipakai form Admin untuk memuat kembali poin yang sudah tersimpan. Baris
// biasa ikut menjadi satu poin agar deskripsi lama tidak hilang saat diedit.
export function parsePromoDescriptionPoints(text?: string | null): string[] {
    if (!text) return [];

    const points: string[] = [];

    for (const rawLine of text.replace(/\r\n?/g, "\n").split("\n")) {
        const line = rawLine.trim();
        if (!line) continue;

        const bullet = line.match(BULLET_PATTERN);
        const item = (bullet ? bullet[1] : line).trim();
        if (item) points.push(item);
    }

    return points;
}

export function parsePromoDescription(text: string): DescriptionBlock[] {
    const blocks: DescriptionBlock[] = [];
    let paragraph: string[] = [];
    let listItems: string[] = [];

    const flushParagraph = () => {
        if (paragraph.length === 0) return;
        // Baris teks biasa tetap dipertahankan sebagai baris terpisah agar
        // deskripsi lama yang memakai enter tidak digabung menjadi satu kalimat.
        blocks.push({ type: "paragraph", text: paragraph.join("\n") });
        paragraph = [];
    };

    const flushList = () => {
        if (listItems.length === 0) return;
        blocks.push({ type: "list", items: listItems });
        listItems = [];
    };

    for (const rawLine of text.replace(/\r\n?/g, "\n").split("\n")) {
        const line = rawLine.trim();

        // Baris kosong memisahkan blok, bukan menambah paragraf kosong.
        if (!line) {
            flushParagraph();
            flushList();
            continue;
        }

        const bullet = line.match(BULLET_PATTERN);

        if (bullet) {
            flushParagraph();
            const item = bullet[1].trim();
            if (item) listItems.push(item);
            continue;
        }

        flushList();
        paragraph.push(line);
    }

    flushParagraph();
    flushList();

    return blocks;
}

interface PromoDescriptionProps {
    text: string;
    className?: string;
}

export function PromoDescription({ text, className }: PromoDescriptionProps) {
    const blocks = useMemo(() => parsePromoDescription(text), [text]);

    return (
        <div className={className ? `break-words ${className}` : "break-words"}>
            {blocks.map((block, index) =>
                block.type === "list" ? (
                    <ul
                        key={index}
                        className="my-2 list-disc space-y-1.5 pl-5 marker:text-tech-blue first:mt-0 last:mb-0"
                    >
                        {block.items.map((item, itemIndex) => (
                            <li key={itemIndex} className="pl-0.5">
                                {item}
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p key={index} className="my-2 whitespace-pre-line first:mt-0 last:mb-0">
                        {block.text}
                    </p>
                )
            )}
        </div>
    );
}
