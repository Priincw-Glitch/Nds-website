export type HamletStatus = "reachable" | "not_reachable";
export type VillageOverallStatus = "all_reachable" | "partially_reachable" | "none_reachable" | "no_data";

export interface HamletItem {
    id: number;
    village_code: string;
    service_coverage_id?: number | null;
    name: string;
    status: HamletStatus | null;
    direct_status?: HamletStatus | null;
    inherited?: boolean;
    status_label?: string;
    is_reachable: boolean;
    latitude: number | null;
    longitude: number | null;
    has_coordinates: boolean;
    notes?: string | null;
    is_active: boolean;
}

export interface HamletSummary {
    total: number;
    reachable: number;
    not_reachable: number;
    unknown?: number;
    mapped: number;
    unmapped: number;
    overall_status: VillageOverallStatus;
    overall_label: string;
}

export interface VillageMeta {
    code: string;
    name: string;
    type?: string | null;
    district_code?: string | null;
    district?: string | null;
    regency_code?: string | null;
    city?: string | null;
    province_code?: string | null;
    province?: string | null;
}

export interface ManagedVillageSummary extends VillageMeta {
    total: number;
    reachable: number;
    not_reachable: number;
    mapped: number;
    overall_status: VillageOverallStatus;
}

export type RegionLevel = "province" | "regency" | "district" | "village";
export type CoverageTone = "green" | "red" | "yellow" | "neutral";

export interface RegionChild {
    level: RegionLevel | "hamlet";
    id?: number;
    code: string;
    name: string;
    status: string | null;
    status_label: string;
    tone: CoverageTone;
    latitude?: number | null;
    longitude?: number | null;
    has_polygon: boolean;
}

/** Payload peta wilayah dari endpoint /coverage/region. */
export interface PublicRegionData {
    region: { level: RegionLevel; code: string; name: string; label: string };
    level: RegionLevel;
    code: string;
    child_level: RegionLevel | null;
    breadcrumb: Array<{ level: RegionLevel; code: string; name: string }>;
    effective_status: string | null;
    status_meta: { status: string | null; label: string; tone: CoverageTone };
    children: RegionChild[];
    stats: { total: number; reachable: number; not_reachable: number; partial: number; unset: number };
    boundary: {
        available: boolean;
        message: string;
        attribution: string;
        child_count: number;
        polygon_count: number;
    };
    geojson: { type: "FeatureCollection"; features: any[] };
}

export function isValidCoordinatePair(lat: unknown, lng: unknown): lat is number {
    if (typeof lat !== "number" || typeof lng !== "number") return false;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
    if (Math.abs(lat) < 0.000001 && Math.abs(lng) < 0.000001) return false;
    return true;
}
