import { appBase } from "@/utils/assets";
import { isValidCoordinatePair } from "@/types/coverage";

export interface VillageGeocodeInput {
    name?: string | null;
    district?: string | null;
    city?: string | null;
    province?: string | null;
}

export interface VillageGeocodeResult {
    lat: number;
    lng: number;
    zoom: number;
}

export interface ReverseGeocodeResult {
    found: boolean;
    /** Nama level dusun/lingkungan yang boleh mengisi otomatis kolom nama. */
    name: string | null;
    /** Nama wilayah terdekat, dipakai sebagai saran yang harus diperiksa Admin. */
    suggestion: string | null;
    suggestionContext: string | null;
    confidence: "detected" | "suggestion" | "none";
    matchType: string | null;
    matchLabel: string | null;
    displayName: string | null;
    address: Record<string, string>;
    lat: number;
    lng: number;
    message: string | null;
    throttled: boolean;
    retryAfter: number;
}

// Hanya hasil positif yang di-cache agar kegagalan jaringan sementara tidak
// membuat desa tersebut selamanya jatuh ke tampilan peta Indonesia.
const cache = new Map<string, VillageGeocodeResult>();

function buildCacheKey(village: VillageGeocodeInput): string {
    return [village.name, village.district, village.city, village.province]
        .map((part) => (part ?? "").trim().toLowerCase())
        .join("|");
}

function hasAnyLocationPart(village: VillageGeocodeInput): boolean {
    return Boolean(
        village.name?.trim() ||
            village.district?.trim() ||
            village.city?.trim() ||
            village.province?.trim()
    );
}

async function requestGeocode(
    village: VillageGeocodeInput,
    signal?: AbortSignal
): Promise<VillageGeocodeResult | null> {
    const params = new URLSearchParams();
    const fields = ["name", "district", "city", "province"] as const;

    for (const field of fields) {
        const value = village[field]?.trim();
        if (value) params.set(field, value);
    }

    try {
        // Pencarian dilakukan di server: CSP `connect-src` tidak mengizinkan
        // browser memanggil Nominatim langsung, dan server bisa menyimpan cache
        // serta mengirim User-Agent sesuai kebijakan Nominatim.
        const response = await fetch(`${appBase()}/coverage/geocode?${params.toString()}`, {
            signal,
            headers: { Accept: "application/json" },
        });
        if (!response.ok) return null;

        const data = await response.json();
        if (!data || data.found !== true) return null;

        const lat = Number(data.lat);
        const lng = Number(data.lng);
        if (!isValidCoordinatePair(lat, lng)) return null;

        const zoom = Number(data.zoom);

        return { lat, lng, zoom: Number.isFinite(zoom) ? zoom : 15 };
    } catch {
        return null;
    }
}

/**
 * Mencari pusat desa lewat endpoint internal NDS (proxy Nominatim/OpenStreetMap).
 * Hanya untuk memusatkan tampilan peta; tidak ada koordinat hasil pencarian yang
 * disimpan sebagai marker dusun.
 */
export async function geocodeVillage(
    village: VillageGeocodeInput,
    signal?: AbortSignal
): Promise<VillageGeocodeResult | null> {
    if (!hasAnyLocationPart(village)) return null;

    const key = buildCacheKey(village);
    const cached = cache.get(key);
    if (cached) return { ...cached };

    const found = await requestGeocode(village, signal);
    if (found) {
        cache.set(key, found);
    }

    return found;
}

function asText(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

async function requestReverseGeocode(
    lat: number,
    lng: number,
    signal?: AbortSignal
): Promise<ReverseGeocodeResult | null> {
    const params = new URLSearchParams({
        lat: lat.toFixed(7),
        lng: lng.toFixed(7),
    });

    try {
        // Server yang memanggil Nominatim: browser tidak boleh memanggilnya
        // langsung (CSP), dan server bisa memberi User-Agent, cache, serta
        // membatasi laju permintaan sesuai kebijakan Nominatim.
        const response = await fetch(
            `${appBase()}/admin/coverages/reverse-geocode?${params.toString()}`,
            {
                signal,
                headers: { Accept: "application/json" },
            }
        );

        if (response.status === 429) {
            const data = await response.json().catch(() => null);
            const retryAfter = Number(data?.retry_after);

            return {
                found: false,
                name: null,
                suggestion: null,
                suggestionContext: null,
                confidence: "none",
                matchType: null,
                matchLabel: null,
                displayName: null,
                address: {},
                lat,
                lng,
                message: asText(data?.message) ?? "Pencarian nama dibatasi sementara.",
                throttled: true,
                retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 1,
            };
        }

        if (!response.ok) return null;

        const data = await response.json();
        if (!data || typeof data !== "object") return null;

        const rawAddress =
            data.address && typeof data.address === "object"
                ? (data.address as Record<string, unknown>)
                : {};
        const address: Record<string, string> = {};
        for (const [key, value] of Object.entries(rawAddress)) {
            if (typeof value === "string" && value.trim() !== "") {
                address[key] = value.trim();
            }
        }

        const confidence =
            data.confidence === "detected" || data.confidence === "suggestion"
                ? data.confidence
                : "none";

        return {
            found: data.found === true,
            name: asText(data.name),
            suggestion: asText(data.suggestion),
            suggestionContext: asText(data.suggestion_context),
            confidence,
            matchType: asText(data.match_type),
            matchLabel: asText(data.match_label),
            displayName: asText(data.display_name),
            address,
            lat: Number(data.lat) || lat,
            lng: Number(data.lng) || lng,
            message: asText(data.message),
            throttled: false,
            retryAfter: 0,
        };
    } catch {
        return null;
    }
}

/**
 * Membaca nama wilayah dari koordinat lewat endpoint Admin yang mem-proxy
 * Nominatim. Dipakai hanya saat Admin memasang atau menggeser marker; hasilnya
 * tidak pernah mengubah desa induk yang sedang dipilih.
 */
export async function reverseGeocodeCoordinate(
    lat: number,
    lng: number,
    signal?: AbortSignal
): Promise<ReverseGeocodeResult | null> {
    if (!isValidCoordinatePair(lat, lng)) return null;
    return requestReverseGeocode(lat, lng, signal);
}
