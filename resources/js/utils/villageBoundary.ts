import { appBase } from "@/utils/assets";

/**
 * Geometri batas desa berasal dari dataset batas desa Badan Informasi
 * Geospasial (BIG) lewat endpoint internal NDS. Frontend tidak pernah
 * menggambar polygon sendiri: bila BIG belum memiliki batas desa,
 * `available` bernilai false dan peta berjalan tanpa batas.
 */
export interface BoundaryGeometry {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
}

export interface BoundaryBounds {
    north: number;
    south: number;
    east: number;
    west: number;
}

export interface VillageBoundary {
    available: boolean;
    villageCode: string;
    villageName: string | null;
    name: string | null;
    displayName: string | null;
    adminLevel: number;
    /** Kode PUM desa pada dataset BIG, mis. `11.01.01.2001`. */
    pumCode: string | null;
    /** Jumlah verteks setelah BIG menyederhanakan geometri. */
    pointCount: number | null;
    geojson: BoundaryGeometry | null;
    bounds: BoundaryBounds | null;
    source: string;
    attribution: string;
    message: string | null;
    cached: boolean;
    throttled: boolean;
    retryAfter: number;
}

export interface VillageBoundaryFailure {
    available: false;
    message: string;
    throttled: boolean;
    retryAfter: number;
}

function asText(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function asGeometry(value: unknown): BoundaryGeometry | null {
    if (!value || typeof value !== "object") return null;

    const type = (value as { type?: unknown }).type;
    const coordinates = (value as { coordinates?: unknown }).coordinates;

    if (type !== "Polygon" && type !== "MultiPolygon") return null;
    if (!Array.isArray(coordinates) || coordinates.length === 0) return null;

    return { type, coordinates } as BoundaryGeometry;
}

function asBounds(value: unknown, geometry: BoundaryGeometry | null): BoundaryBounds | null {
    if (value && typeof value === "object") {
        const raw = value as Record<string, unknown>;
        const north = Number(raw.north);
        const south = Number(raw.south);
        const east = Number(raw.east);
        const west = Number(raw.west);

        if ([north, south, east, west].every((n) => Number.isFinite(n))) {
            return { north, south, east, west };
        }
    }

    return geometry ? geometryBounds(geometry) : null;
}

/**
 * Kumpulkan semua cincin luar (dan lubang) dari sebuah geometri GeoJSON.
 * Struktur yang tidak wajar diabaikan agar tidak ada area palsu yang dirender.
 */
function collectRings(geometry: BoundaryGeometry): { outer: number[][]; holes: number[][][] }[] {
    const polygons: number[][][][] =
        geometry.type === "Polygon"
            ? [geometry.coordinates as number[][][]]
            : (geometry.coordinates as number[][][][]);

    const result: { outer: number[][]; holes: number[][][] }[] = [];

    for (const polygon of polygons) {
        if (!Array.isArray(polygon) || polygon.length === 0) continue;
        const outer = polygon[0];
        if (!Array.isArray(outer) || outer.length < 3) continue;
        const holes = polygon.slice(1).filter((ring) => Array.isArray(ring) && ring.length >= 3);
        result.push({ outer, holes });
    }

    return result;
}

function isPointInRing(lat: number, lng: number, ring: number[][]): boolean {
    let inside = false;

    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const pointI = ring[i];
        const pointJ = ring[j];
        if (!Array.isArray(pointI) || !Array.isArray(pointJ)) continue;

        const xi = Number(pointI[0]);
        const yi = Number(pointI[1]);
        const xj = Number(pointJ[0]);
        const yj = Number(pointJ[1]);

        if (![xi, yi, xj, yj].every((n) => Number.isFinite(n))) continue;

        const crossesLatitude = yi > lat !== yj > lat;
        if (!crossesLatitude) continue;

        const intersectLng = ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
        if (lng < intersectLng) inside = !inside;
    }

    return inside;
}

/**
 * Uji apakah sebuah koordinat berada di dalam batas desa. Lubang (mis. danau
 * atau enclave) dihormati: titik di dalam lubang dianggap di luar batas.
 */
export function isPointInGeometry(lat: number, lng: number, geometry: BoundaryGeometry): boolean {
    const polygons = collectRings(geometry);

    return polygons.some(({ outer, holes }) => {
        if (!isPointInRing(lat, lng, outer)) return false;
        return !holes.some((hole) => isPointInRing(lat, lng, hole));
    });
}

export function geometryBounds(geometry: BoundaryGeometry): BoundaryBounds | null {
    let north: number | null = null;
    let south: number | null = null;
    let east: number | null = null;
    let west: number | null = null;

    for (const { outer, holes } of collectRings(geometry)) {
        for (const ring of [outer, ...holes]) {
            for (const point of ring) {
                if (!Array.isArray(point)) continue;
                const lng = Number(point[0]);
                const lat = Number(point[1]);
                if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

                north = north === null ? lat : Math.max(north, lat);
                south = south === null ? lat : Math.min(south, lat);
                east = east === null ? lng : Math.max(east, lng);
                west = west === null ? lng : Math.min(west, lng);
            }
        }
    }

    if (north === null || south === null || east === null || west === null) return null;

    return { north, south, east, west };
}

/**
 * Muat batas administratif desa dari server. Server yang memanggil layanan BIG
 * (bukan browser: CSP situs memblokir koneksi keluar) dan menyimpan hasilnya di
 * cache, jadi pemanggilan berulang untuk desa yang sama tidak menambah beban.
 */
const boundaryCache = new Map<string, VillageBoundary>();

/** Hadirkan kembali permintaan yang dibatalkan sebagai null, bukan error. */
function isAbortError(error: unknown): boolean {
    return error instanceof DOMException && error.name === "AbortError";
}

export async function fetchVillageBoundary(
    villageCode: string,
    signal?: AbortSignal,
    scope: "admin" | "public" = "admin"
): Promise<VillageBoundary | VillageBoundaryFailure | null> {
    if (!villageCode) return null;

    const cachedBoundary = boundaryCache.get(villageCode);
    if (cachedBoundary) return cachedBoundary;

    const params = new URLSearchParams({ village_code: villageCode });
    const path =
        scope === "public"
            ? `${appBase()}/coverage/village-boundary`
            : `${appBase()}/admin/coverages/village-boundary`;

    try {
        const response = await fetch(`${path}?${params.toString()}`, {
            signal,
            headers: { Accept: "application/json" },
        });

        if (response.status === 429) {
            const data = await response.json().catch(() => null);
            const retryAfter = Number(data?.retry_after);

            return {
                available: false,
                message: asText(data?.message) ?? "Pencarian batas desa dibatasi sementara.",
                throttled: true,
                retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 1,
            };
        }

        if (!response.ok) return null;

        const data = await response.json();
        if (!data || typeof data !== "object") return null;

        const geometry = asGeometry(data.geojson);
        const available = data.available === true && geometry !== null;
        const pointCount = Number(data.point_count);

        const boundary: VillageBoundary = {
            available,
            villageCode: asText(data.village_code) ?? villageCode,
            villageName: asText(data.village_name),
            name: asText(data.name),
            displayName: asText(data.display_name),
            adminLevel: Number(data.admin_level) || 7,
            pumCode: asText(data.pum_code),
            pointCount: Number.isFinite(pointCount) ? pointCount : null,
            geojson: available ? geometry : null,
            bounds: available ? asBounds(data.bounds, geometry) : null,
            source: asText(data.source) ?? "Badan Informasi Geospasial (BIG)",
            attribution:
                asText(data.attribution) ?? "Sumber: Badan Informasi Geospasial (BIG)",
            message: asText(data.message),
            cached: data.cached === true,
            throttled: false,
            retryAfter: 0,
        };

        // Hanya batas yang tersedia yang di-cache: desa tanpa batas bisa
        // menyusul di dataset BIG, jadi hasil kosong selalu dicek ulang.
        if (boundary.available) {
            boundaryCache.set(villageCode, boundary);
        }

        return boundary;
    } catch (error) {
        if (isAbortError(error)) return null;
        return null;
    }
}
