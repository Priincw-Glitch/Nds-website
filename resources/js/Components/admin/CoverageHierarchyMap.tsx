import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { CoverageTone } from "@/types/coverage";

export type CoverageLevel = "province" | "regency" | "district" | "village";

export interface CoverageTarget {
    level: CoverageLevel;
    code: string;
}

export interface ChildRegion {
    level: CoverageLevel | "hamlet";
    id?: number;
    code: string;
    name: string;
    type?: string | null;
    status: string | null;
    status_label: string;
    tone: CoverageTone;
    direct_status?: string | null;
    is_exception?: boolean;
    notes?: string | null;
    has_polygon: boolean;
    latitude?: number | null;
    longitude?: number | null;
}

export interface HierarchyData {
    region: { level: CoverageLevel; code: string; name: string; type?: string | null; label: string };
    level: CoverageLevel;
    code: string;
    child_level: CoverageLevel | null;
    breadcrumb: Array<{ level: CoverageLevel; code: string; name: string }>;
    effective_status: string | null;
    status_meta: { status: string | null; label: string; tone: CoverageTone };
    children: ChildRegion[];
    stats: {
        total: number;
        reachable: number;
        not_reachable: number;
        partial: number;
        unset: number;
    };
    policy: {
        status: string | null;
        notes: string | null;
        base_status: string | null;
        inherited: boolean;
        status_label: string;
    };
    boundary: {
        available: boolean;
        /** Bounding box wilayah dari BIG; null bila polygon tidak tersedia. */
        bounds?: { north: number; south: number; east: number; west: number } | null;
        message: string;
        attribution: string;
        child_count: number;
        polygon_count: number;
    };
    geojson: { type: "FeatureCollection"; features: any[] };
    attribution: string;
}

export interface MapCoordinate {
    lat: number;
    lng: number;
}

interface CoverageHierarchyMapProps {
    data: HierarchyData | null;
    /** Titik marker dusun yang sedang disusun; hanya dipakai pada tingkat desa. */
    pendingCoordinate?: MapCoordinate | null;
    pendingOutsideBoundary?: boolean | null;
    /** Klik peta pada tingkat desa untuk mengisi koordinat dusun. */
    onMapClick?: (lat: number, lng: number) => void;
    /** Klik polygon wilayah anak untuk masuk ke tingkat hierarki berikutnya. */
    onDrillDown?: (target: CoverageTarget) => void;
    onSelectHamlet?: (hamletId: number) => void;
    focusedHamletId?: number | null;
    selectedHamletId?: number | null;
    /**
     * Pusat wilayah dari geocoder, dipakai hanya ketika polygon dan bounds BIG
     * tidak tersedia. `key` harus sama dengan `level:code` wilayah aktif agar
     * pusat dari wilayah sebelumnya tidak pernah dipakai.
     */
    fallbackCenter?: { lat: number; lng: number; zoom?: number | null; key: string } | null;
    /** Naikkan nilai ini untuk mengembalikan peta ke framing awal Indonesia. */
    resetViewKey?: number;
    className?: string;
    ariaLabel?: string;
}

const TONE_STYLE = {
    green: { color: "#15803D", fillColor: "#22C55E" },
    red: { color: "#B91C1C", fillColor: "#EF4444" },
    yellow: { color: "#B45309", fillColor: "#F59E0B" },
    neutral: { color: "#64748B", fillColor: "#94A3B8" },
} as const;

function escapeHtml(value: unknown): string {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

/**
 * Framing awal peta Admin. Zoom dipilih dari lebar frame agar kepulauan
 * Indonesia mengisi peta tanpa menarik Australia utara ke dalam layar.
 */
function resolveInitialView(el: HTMLElement | null): { center: [number, number]; zoom: number } {
    const width = el?.clientWidth ?? 0;

    if (width >= 1024) return { center: [-2.0, 115.5], zoom: 5.75 };
    if (width >= 640) return { center: [-2.2, 116.5], zoom: 5.5 };
    return { center: [-2.5, 118.0], zoom: 5.25 };
}

/** fitBounds hanya pada bounds valid dan container yang sudah punya ukuran. */
function fitBoundsSafely(map: L.Map, bounds: L.LatLngBounds, options: L.FitBoundsOptions): boolean {
    if (!bounds.isValid()) return false;

    const size = map.getSize();
    if (size.x < 32 || size.y < 32) return false;

    map.fitBounds(bounds, options);

    return true;
}

/** Bounding box wilayah dari payload BIG, bila API mengirimkannya. */
function boundsFromApi(
    bounds: HierarchyData["boundary"]["bounds"] | undefined
): L.LatLngBounds | null {
    if (!bounds) return null;

    const { north, south, east, west } = bounds;
    const values = [north, south, east, west];

    if (!values.every((value) => typeof value === "number" && Number.isFinite(value))) return null;
    if (north < south || east < west) return null;

    return L.latLngBounds([south, west], [north, east]);
}

function hamletPinIcon(tone: CoverageTone, selected: boolean): L.DivIcon {
    const palette = TONE_STYLE[tone] ?? TONE_STYLE.neutral;
    const size = selected ? 30 : 24;
    const ring = selected ? "0 0 0 4px rgba(37,99,235,0.28)," : "";

    return L.divIcon({
        className: "nds-hierarchy-hamlet-pin",
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${palette.fillColor};border:2.5px solid #fff;box-shadow:${ring}0 3px 10px rgba(11,23,48,.3)"></div>`,
    });
}

/**
 * Satu-satunya instance Leaflet pada halaman Admin Cakupan Wilayah.
 *
 * Komponen ini hanya menggambar peta: batas wilayah berstatus, marker dusun,
 * pin draft, dan drill-down lewat klik polygon. Panel pengaturan wilayah
 * dirender halaman di luar peta agar tidak ada dua peta atau dua daftar.
 */
export function CoverageHierarchyMap({
    data,
    pendingCoordinate = null,
    pendingOutsideBoundary = null,
    onMapClick,
    onDrillDown,
    onSelectHamlet,
    focusedHamletId = null,
    selectedHamletId = null,
    fallbackCenter = null,
    resetViewKey = 0,
    className = "",
    ariaLabel = "Peta jangkauan wilayah administratif",
}: CoverageHierarchyMapProps) {
    const mapRef = useRef<L.Map | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const layerRef = useRef<L.LayerGroup | null>(null);
    const lastFitKeyRef = useRef("");
    const lastFocusKeyRef = useRef("");
    const lastResetKeyRef = useRef(resetViewKey);

    const dataRef = useRef<HierarchyData | null>(data);
    dataRef.current = data;
    const onMapClickRef = useRef(onMapClick);
    onMapClickRef.current = onMapClick;
    const onDrillDownRef = useRef(onDrillDown);
    onDrillDownRef.current = onDrillDown;
    const onSelectHamletRef = useRef(onSelectHamlet);
    onSelectHamletRef.current = onSelectHamlet;

    useEffect(() => {
        const element = containerRef.current;
        if (!element || mapRef.current) return;

        const initial = resolveInitialView(element);
        const map = L.map(element, {
            center: initial.center,
            zoom: initial.zoom,
            zoomSnap: 0.25,
            scrollWheelZoom: true,
            zoomControl: false,
            minZoom: 4,
            maxZoom: 19,
        });

        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
            maxZoom: 19,
        }).addTo(map);

        L.control.zoom({ position: "bottomright" }).addTo(map);

        // Klik peta hanya menambah titik dusun saat desa sedang dibuka.
        map.on("click", (event: L.LeafletMouseEvent) => {
            if (dataRef.current?.level !== "village" || !onMapClickRef.current) return;
            onMapClickRef.current(
                Number(event.latlng.lat.toFixed(7)),
                Number(event.latlng.lng.toFixed(7))
            );
        });

        const layer = L.layerGroup().addTo(map);
        mapRef.current = map;
        layerRef.current = layer;

        const observer = new ResizeObserver(() => map.invalidateSize());
        observer.observe(element);

        return () => {
            observer.disconnect();
            map.remove();
            mapRef.current = null;
            layerRef.current = null;
            lastFitKeyRef.current = "";
            lastFocusKeyRef.current = "";
        };
    }, []);

    useEffect(() => {
        const map = mapRef.current;
        const layer = layerRef.current;
        if (!map || !layer) return;

        layer.clearLayers();

        const boundsPoints: L.LatLngExpression[] = [];
        const features = data?.geojson?.features ?? [];
        const isVillageLevel = data?.level === "village";

        if (features.length > 0) {
            if (isVillageLevel) {
                // Batas desa sendiri hanya latar: klik di dalamnya tetap harus
                // bisa menempatkan titik dusun baru.
                const boundaryLayer = L.geoJSON(features as unknown as GeoJSON.GeoJsonObject, {
                    interactive: false,
                    style: (feature) => {
                        const tone = (feature?.properties?.tone ?? "neutral") as CoverageTone;
                        const palette = TONE_STYLE[tone] ?? TONE_STYLE.neutral;
                        // Garis biru menandai wilayah yang sedang dipilih;
                        // warna isian tetap mengikuti status jangkauannya.
                        return {
                            color: "#2563EB",
                            weight: 2.5,
                            opacity: 0.95,
                            fillColor: palette.fillColor,
                            fillOpacity: 0.2,
                            lineJoin: "round",
                        };
                    },
                });
                boundaryLayer.addTo(layer);
                const bounds = boundaryLayer.getBounds();
                if (bounds.isValid()) {
                    boundsPoints.push(bounds.getSouthWest(), bounds.getNorthEast());
                }
            } else {
                const regionLayer = L.geoJSON(features as unknown as GeoJSON.GeoJsonObject, {
                    style: (feature) => {
                        const tone = (feature?.properties?.tone ?? "neutral") as CoverageTone;
                        const palette = TONE_STYLE[tone] ?? TONE_STYLE.neutral;
                        return {
                            color: palette.color,
                            weight: 2,
                            opacity: 0.9,
                            fillColor: palette.fillColor,
                            fillOpacity: 0.3,
                            lineJoin: "round",
                        };
                    },
                    onEachFeature: (feature, featureLayer) => {
                        const properties = (feature.properties ?? {}) as {
                            code?: string;
                            name?: string;
                            level?: CoverageLevel;
                            status_label?: string;
                        };

                        if (properties.name) {
                            featureLayer.bindTooltip(
                                `<strong>${escapeHtml(properties.name)}</strong><br/><span style="font-size:11px">${escapeHtml(properties.status_label ?? "Belum diatur")}</span>`,
                                { sticky: true, direction: "top", opacity: 0.95 }
                            );
                        }

                        const featureCode = properties.code;
                        const featureLevel = properties.level;
                        if (featureCode && featureLevel) {
                            featureLayer.on("click", () => {
                                if (featureCode === dataRef.current?.code) return;
                                onDrillDownRef.current?.({ level: featureLevel, code: featureCode });
                            });
                        }
                    },
                });
                regionLayer.addTo(layer);
                const bounds = regionLayer.getBounds();
                if (bounds.isValid()) {
                    boundsPoints.push(bounds.getSouthWest(), bounds.getNorthEast());
                }
            }
        }

        (data?.children ?? []).forEach((child) => {
            if (child.level !== "hamlet") return;
            if (typeof child.latitude !== "number" || typeof child.longitude !== "number") return;

            const marker = L.marker([child.latitude, child.longitude], {
                icon: hamletPinIcon(child.tone, selectedHamletId !== null && child.id === selectedHamletId),
                title: `${child.name} — ${child.status_label}`,
            });

            marker.bindTooltip(
                `<strong>${escapeHtml(child.name)}</strong><br/><span style="font-size:11px">${escapeHtml(child.status_label)}</span>`,
                { direction: "top", opacity: 0.95 }
            );
            marker.on("click", () => {
                if (child.id) onSelectHamletRef.current?.(child.id);
            });
            marker.addTo(layer);
            boundsPoints.push([child.latitude as number, child.longitude as number]);
        });

        if (pendingCoordinate) {
            const color = pendingOutsideBoundary === true ? "#D97706" : "#2563EB";
            const draftMarker = L.marker([pendingCoordinate.lat, pendingCoordinate.lng], {
                draggable: true,
                icon: L.divIcon({
                    className: "nds-hierarchy-draft-pin",
                    iconSize: [30, 30],
                    iconAnchor: [15, 15],
                    html: `<div style="width:30px;height:30px;border-radius:9999px;background:${color};border:2.5px solid #fff;box-shadow:0 0 0 4px rgba(37,99,235,0.25),0 4px 12px rgba(11,23,48,.3)"></div>`,
                }),
                title: "Titik dusun baru",
                zIndexOffset: 600,
            });

            draftMarker.on("dragend", () => {
                const position = draftMarker.getLatLng();
                onMapClickRef.current?.(
                    Number(position.lat.toFixed(7)),
                    Number(position.lng.toFixed(7))
                );
            });

            draftMarker.addTo(layer);
        }

        // Fit hanya saat wilayah berganti; fokus dusun atau geser pin tidak
        // boleh mengembalikan tampilan peta yang sedang diatur Admin.
        //
        // Urutan sumber framing: polygon wilayah → bounding box BIG pada
        // payload → pusat hasil geocoder. Kunci fit baru dianggap selesai
        // setelah peta benar-benar dipindahkan, sehingga pusat fallback yang
        // datang belakangan tetap memicu perpindahan viewport.
        const fitKey = data ? `${data.level}:${data.code}` : "";

        if (!data) {
            lastFitKeyRef.current = "";
        } else if (fitKey !== lastFitKeyRef.current) {
            const polygonBounds = boundsPoints.length ? L.latLngBounds(boundsPoints) : null;
            const apiBounds = polygonBounds?.isValid()
                ? null
                : boundsFromApi(data.boundary?.bounds);
            const targetBounds = polygonBounds?.isValid() ? polygonBounds : apiBounds;

            if (targetBounds) {
                const fitted = fitBoundsSafely(map, targetBounds, {
                    padding: [32, 32],
                    maxZoom: data.level === "village" ? 15 : 12,
                    animate: false,
                });

                if (fitted) {
                    lastFitKeyRef.current = fitKey;
                }
            } else if (fallbackCenter && fallbackCenter.key === fitKey) {
                const zoom = Math.min(
                    map.getMaxZoom(),
                    Math.max(map.getMinZoom(), fallbackCenter.zoom ?? 13)
                );

                map.setView([fallbackCenter.lat, fallbackCenter.lng], zoom, { animate: false });
                lastFitKeyRef.current = fitKey;
            }
        }

        const focusKey = `${data?.code ?? ""}:${focusedHamletId ?? ""}`;
        if (focusedHamletId !== null && focusKey !== lastFocusKeyRef.current) {
            lastFocusKeyRef.current = focusKey;
            const focused = data?.children.find((child) => child.id === focusedHamletId);
            if (focused && typeof focused.latitude === "number" && typeof focused.longitude === "number") {
                map.setView(
                    [focused.latitude, focused.longitude],
                    Math.max(map.getZoom(), 16),
                    { animate: true }
                );
            }
        }

        if (resetViewKey !== lastResetKeyRef.current) {
            lastResetKeyRef.current = resetViewKey;
            const initial = resolveInitialView(containerRef.current);
            map.setView(initial.center, initial.zoom, { animate: true });
        }
    }, [
        data,
        pendingCoordinate?.lat,
        pendingCoordinate?.lng,
        pendingOutsideBoundary,
        focusedHamletId,
        selectedHamletId,
        fallbackCenter?.lat,
        fallbackCenter?.lng,
        fallbackCenter?.zoom,
        fallbackCenter?.key,
        resetViewKey,
    ]);

    return (
        <div
            ref={containerRef}
            className={className}
            role="region"
            aria-label={ariaLabel}
        />
    );
}
