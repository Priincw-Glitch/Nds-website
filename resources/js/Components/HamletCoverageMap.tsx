import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
    isValidCoordinatePair,
    type CoverageTone,
    type HamletItem,
    type PublicRegionData,
    type RegionChild,
    type RegionLevel,
} from "@/types/coverage";
import type { BoundaryGeometry } from "@/utils/villageBoundary";

export interface MapCoordinate {
    lat: number;
    lng: number;
}

interface HamletCoverageMapProps {
    hamlets: HamletItem[];
    mode?: "view" | "edit";
    /** Koordinat draft/pin yang sedang dipilih atau digeser di Admin Panel. */
    draftCoordinate?: MapCoordinate | null;
    /** ID dusun yang sedang diedit agar pin aslinya digantikan oleh draft pin yang bisa digeser. */
    editingHamletId?: number | null;
    /** ID dusun yang difokuskan dari daftar dusun di luar peta. */
    focusedHamletId?: number | null;
    /** Target pusat peta tambahan (mis. dari pencarian posisi desa oleh Admin). */
    viewportTarget?: { lat: number; lng: number; zoom?: number; key: number } | null;
    /**
     * Batas administratif desa dari dataset BIG. `key` berubah saat desa
     * berganti sehingga layer lama diganti dan peta di-zoom ke batas baru.
     * `null` berarti batas desa belum tersedia (tidak ada polygon pengganti).
     */
    boundary?: { geometry: BoundaryGeometry; key: string } | null;
    /** Status pin draft terhadap batas desa; null bila batas tidak tersedia. */
    draftOutsideBoundary?: boolean | null;
    onMapClick?: (lat: number, lng: number) => void;
    onMarkerSelect?: (hamlet: HamletItem) => void;
    /**
     * Data peta wilayah (provinsi/kabupaten/kecamatan) dari endpoint
     * /coverage/region. Polygon status dan titik dusun digambar pada instance
     * Leaflet yang sama, bukan peta kedua.
     */
    region?: PublicRegionData | null;
    /** Klik polygon anak wilayah untuk masuk ke tingkat hierarki berikutnya. */
    onRegionChildSelect?: (child: RegionChild) => void;
    /**
     * Naikkan nilai ini untuk mengembalikan peta ke framing awal Indonesia
     * (mis. saat pencarian wilayah dikosongkan).
     */
    resetViewKey?: number;
    zoomControlPosition?: L.ControlPosition;
    /** Tampilkan bingkai kartu di sekitar peta. Matikan saat peta menjadi latar utama. */
    chrome?: boolean;
    className?: string;
    heightClassName?: string;
    ariaLabel?: string;
}

/**
 * Basemap citra satelit untuk peta Cek Jangkauan.
 *
 * Citra diambil dari Esri World Imagery (layanan raster publik, tanpa kunci
 * API) dan wajib diberi atribusi. Citra satelit tidak memuat label, sehingga
 * dua layanan referensi transparan Esri ditumpuk di atasnya agar nama wilayah
 * dan nama jalan tetap terbaca pada zoom yang dipakai fitur ini.
 */
const SATELLITE_TILE_URL =
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const SATELLITE_LABEL_TILE_URLS = [
    "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
    "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
];
const SATELLITE_ATTRIBUTION =
    'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener noreferrer">Esri</a> &mdash; Source: Esri, Maxar, Earthstar Geographics, dan komunitas pengguna GIS';

/** Zoom native citra Esri; di atasnya Leaflet memperbesar tile terakhir. */
const SATELLITE_MAX_NATIVE_ZOOM = 18;

const REGION_TONES: Record<CoverageTone, { stroke: string; fill: string }> = {
    green: { stroke: "#15803D", fill: "#22C55E" },
    red: { stroke: "#B91C1C", fill: "#EF4444" },
    yellow: { stroke: "#B45309", fill: "#F59E0B" },
    neutral: { stroke: "#64748B", fill: "#94A3B8" },
};

function escapeHtml(value: unknown): string {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

/**
 * Framing awal peta publik.
 *
 * Memaksa seluruh Indonesia (95°–141° BT) masuk frame menuntut zoom sekitar 5
 * pada frame lebar. Pada skala itu Australia utara ikut terlihat dan
 * kepulauan Indonesia hanya mengisi sebagian kecil frame, sehingga peta
 * terlihat kosong. Karena itu zoom awal dipilih dari lebar frame agar
 * kepulauan Indonesia bagian barat–tengah mengisi peta secara wajar.
 */
function resolveInitialView(el: HTMLElement | null): { center: [number, number]; zoom: number } {
    const width = el?.clientWidth ?? 0;

    if (width >= 1024) return { center: [-2.0, 115.5], zoom: 5.75 };
    if (width >= 640) return { center: [-2.2, 116.5], zoom: 5.5 };
    return { center: [-2.5, 118.0], zoom: 5.25 };
}

/**
 * fitBounds hanya dijalankan pada bounds valid dan container yang sudah punya
 * ukuran. Tanpa penjagaan ini, pemanggilan saat peta belum ter-layout atau saat
 * data kosong dapat melempar peta ke skala dunia.
 */
function fitBoundsSafely(map: L.Map, bounds: L.LatLngBounds, options: L.FitBoundsOptions) {
    if (!bounds.isValid()) return;

    const size = map.getSize();
    if (size.x < 32 || size.y < 32) return;

    map.fitBounds(bounds, options);
}

function createStatusDivIcon(status: "reachable" | "not_reachable" | "draft", highlighted = false): L.DivIcon {
    return createPinDivIcon(status, highlighted, false);
}

function createPinDivIcon(
    status: "reachable" | "not_reachable" | "draft",
    highlighted = false,
    outsideBoundary = false
): L.DivIcon {
    // Pin draft di luar batas desa diberi warna amber agar peringatan validasi
    // terlihat langsung di peta, bukan hanya di panel form.
    const color =
        status === "draft" && outsideBoundary
            ? "#D97706"
            : status === "reachable"
              ? "#16A34A"
              : status === "not_reachable"
                ? "#DC2626"
                : "#2563EB";

    const ring = highlighted ? "0 0 0 4px rgba(37, 99, 235, 0.28)," : "";

    const iconSvg =
        status === "reachable"
            ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>`
            : status === "not_reachable"
              ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`
              : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><line x1="12" y1="2" x2="12" y2="6"></line><line x1="12" y1="18" x2="12" y2="22"></line><line x1="2" y1="12" x2="6" y2="12"></line><line x1="18" y1="12" x2="22" y2="12"></line></svg>`;

    const size = status === "draft" ? 34 : 30;
    const html = `
        <div style="
            width:${size}px;
            height:${size}px;
            border-radius:9999px;
            background:${color};
            border:2.5px solid #FFFFFF;
            box-shadow:${ring} 0 4px 12px rgba(11, 23, 48, 0.28);
            display:flex;
            align-items:center;
            justify-content:center;
            cursor:${status === "draft" ? "grab" : "pointer"};
        ">
            ${iconSvg}
        </div>
    `;

    return L.divIcon({
        html,
        className: "nds-hamlet-pin",
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        popupAnchor: [0, -(size / 2 + 4)],
    });
}

function buildPopupElement(hamlet: HamletItem, onSelect?: (hamlet: HamletItem) => void): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.style.minWidth = "170px";
    wrapper.style.fontFamily = "Inter, system-ui, sans-serif";

    const title = document.createElement("div");
    title.textContent = hamlet.name;
    title.style.fontWeight = "600";
    title.style.fontSize = "13px";
    title.style.lineHeight = "1.35";
    title.style.color = "#10264A";
    wrapper.appendChild(title);

    const badge = document.createElement("div");
    badge.style.display = "inline-flex";
    badge.style.alignItems = "center";
    badge.style.gap = "6px";
    badge.style.marginTop = "6px";
    badge.style.padding = "2px 8px";
    badge.style.borderRadius = "6px";
    badge.style.fontSize = "11px";
    badge.style.fontWeight = "600";
    badge.style.backgroundColor = hamlet.is_reachable ? "#ECFDF5" : "#FEF2F2";
    badge.style.color = hamlet.is_reachable ? "#047857" : "#991B1B";
    badge.style.border = hamlet.is_reachable ? "1px solid #A7F3D0" : "1px solid #FECACA";
    badge.textContent = hamlet.is_reachable ? "Terjangkau" : "Belum Terjangkau";
    wrapper.appendChild(badge);

    if (hamlet.notes) {
        const notes = document.createElement("p");
        notes.textContent = hamlet.notes;
        notes.style.margin = "8px 0 0";
        notes.style.fontSize = "12px";
        notes.style.lineHeight = "1.45";
        notes.style.color = "#475569";
        wrapper.appendChild(notes);
    }

    if (onSelect) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = "Edit / Pindah Marker";
        btn.style.marginTop = "8px";
        btn.style.display = "block";
        btn.style.width = "100%";
        btn.style.padding = "5px 8px";
        btn.style.borderRadius = "6px";
        btn.style.border = "1px solid #CBD5E1";
        btn.style.backgroundColor = "#F6F8FC";
        btn.style.color = "#10264A";
        btn.style.fontSize = "11px";
        btn.style.fontWeight = "600";
        btn.style.cursor = "pointer";
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            onSelect(hamlet);
        });
        wrapper.appendChild(btn);
    }

    return wrapper;
}

export function HamletCoverageMap({
    hamlets,
    mode = "view",
    draftCoordinate = null,
    editingHamletId = null,
    focusedHamletId = null,
    viewportTarget = null,
    boundary = null,
    draftOutsideBoundary = null,
    onMapClick,
    onMarkerSelect,
    region = null,
    onRegionChildSelect,
    resetViewKey = 0,
    zoomControlPosition = "topleft",
    chrome = true,
    className = "",
    heightClassName = "h-80 sm:h-96",
    ariaLabel = "Peta sebaran jangkauan dusun",
}: HamletCoverageMapProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const mapRef = useRef<L.Map | null>(null);
    const markersLayerRef = useRef<L.LayerGroup | null>(null);
    const draftLayerRef = useRef<L.LayerGroup | null>(null);
    const boundaryLayerRef = useRef<L.LayerGroup | null>(null);
    const regionLayerRef = useRef<L.LayerGroup | null>(null);
    const lastBoundaryKeyRef = useRef<string>("");
    const lastRegionKeyRef = useRef<string>("");
    const markerIndexRef = useRef<Map<number, L.Marker>>(new Map());
    const lastFitKeyRef = useRef<string>("");
    const lastResetKeyRef = useRef(resetViewKey);

    const onMapClickRef = useRef(onMapClick);
    const onMarkerSelectRef = useRef(onMarkerSelect);
    const onRegionChildSelectRef = useRef(onRegionChildSelect);
    onMapClickRef.current = onMapClick;
    onMarkerSelectRef.current = onMarkerSelect;
    onRegionChildSelectRef.current = onRegionChildSelect;

    // Inisialisasi peta Leaflet sekali saja saat mount.
    useEffect(() => {
        const el = containerRef.current;
        if (!el || mapRef.current) return;

        const initialView = resolveInitialView(el);

        const map = L.map(el, {
            center: initialView.center,
            zoom: initialView.zoom,
            zoomControl: true,
            // Peta publik juga bisa di-zoom dengan scroll dan pinch; batas zoom
            // menjaga peta tetap berada pada skala wilayah yang masuk akal.
            scrollWheelZoom: true,
            // zoomSnap 0.25 membuat framing wilayah pas tanpa selalu membulat
            // ke zoom integer, yang pada frame pendek sering terlalu jauh.
            zoomSnap: 0.25,
            minZoom: 4,
            maxZoom: 19,
        });

        // Citra satelit sebagai basemap default.
        L.tileLayer(SATELLITE_TILE_URL, {
            attribution: SATELLITE_ATTRIBUTION,
            maxNativeZoom: SATELLITE_MAX_NATIVE_ZOOM,
            maxZoom: 19,
            zIndex: 1,
        }).addTo(map);

        // Label nama wilayah dan nama jalan di atas citra.
        SATELLITE_LABEL_TILE_URLS.forEach((url, index) => {
            L.tileLayer(url, {
                maxNativeZoom: SATELLITE_MAX_NATIVE_ZOOM,
                maxZoom: 19,
                zIndex: 2 + index,
                opacity: 1,
            }).addTo(map);
        });

        const markersLayer = L.layerGroup().addTo(map);
        const boundaryLayer = L.layerGroup().addTo(map);
        const draftLayer = L.layerGroup().addTo(map);
        const regionLayer = L.layerGroup().addTo(map);

        map.on("click", (event: L.LeafletMouseEvent) => {
            if (mode !== "edit" || !onMapClickRef.current) return;
            const lat = Number(event.latlng.lat.toFixed(7));
            const lng = Number(event.latlng.lng.toFixed(7));
            onMapClickRef.current(lat, lng);
        });

        mapRef.current = map;
        markersLayerRef.current = markersLayer;
        boundaryLayerRef.current = boundaryLayer;
        draftLayerRef.current = draftLayer;
        regionLayerRef.current = regionLayer;

        const resizeObserver = new ResizeObserver(() => {
            map.invalidateSize();
        });
        resizeObserver.observe(el);

        return () => {
            resizeObserver.disconnect();
            map.remove();
            mapRef.current = null;
            markersLayerRef.current = null;
            boundaryLayerRef.current = null;
            draftLayerRef.current = null;
            regionLayerRef.current = null;
            lastBoundaryKeyRef.current = "";
            lastRegionKeyRef.current = "";
            markerIndexRef.current.clear();
        };
    }, [mode]);

    // Posisi kontrol zoom dapat berbeda antara peta admin dan peta publik yang
    // memakai overlay pencarian di sudut kiri atas.
    useEffect(() => {
        mapRef.current?.zoomControl?.setPosition(zoomControlPosition);
    }, [zoomControlPosition]);

    const draftCoordinateKey = draftCoordinate ? `${draftCoordinate.lat}:${draftCoordinate.lng}` : "";

    // Sinkronisasi marker dusun berkoordinat valid.
    useEffect(() => {
        const map = mapRef.current;
        const layer = markersLayerRef.current;
        if (!map || !layer) return;

        layer.clearLayers();
        markerIndexRef.current.clear();

        const validHamlets = hamlets.filter(
            (h) => h.has_coordinates && isValidCoordinatePair(h.latitude, h.longitude)
        );

        const boundsPoints: L.LatLngExpression[] = [];

        validHamlets.forEach((hamlet) => {
            const lat = hamlet.latitude as number;
            const lng = hamlet.longitude as number;
            boundsPoints.push([lat, lng]);

            // Saat dusun sedang diedit dan punya draftCoordinate, marker aslinya
            // ditampilkan oleh layer draft agar bisa digeser bebas tanpa tumpang tindih.
            if (mode === "edit" && editingHamletId === hamlet.id && draftCoordinateKey) {
                return;
            }

            const marker = L.marker([lat, lng], {
                icon: createStatusDivIcon(
                    hamlet.is_reachable ? "reachable" : "not_reachable",
                    false
                ),
                title: `${hamlet.name} (${hamlet.is_reachable ? "Terjangkau" : "Belum Terjangkau"})`,
            });

            marker.bindPopup(
                buildPopupElement(
                    hamlet,
                    mode === "edit" ? (selected) => onMarkerSelectRef.current?.(selected) : undefined
                )
            );

            marker.on("click", () => {
                if (mode === "view" && onMarkerSelectRef.current) {
                    onMarkerSelectRef.current(hamlet);
                }
            });

            marker.addTo(layer);
            markerIndexRef.current.set(hamlet.id, marker);
        });

        // Fit ulang hanya ketika kumpulan koordinat desa berubah agar interaksi
        // klik/edit admin tidak melompat-lompat.
        const fitKey = validHamlets
            .map((h) => `${h.id}:${h.latitude}:${h.longitude}`)
            .join("|");

        if (fitKey !== lastFitKeyRef.current) {
            lastFitKeyRef.current = fitKey;
            if (boundsPoints.length === 1) {
                map.setView(boundsPoints[0], 15, { animate: false });
            } else if (boundsPoints.length > 1) {
                fitBoundsSafely(map, L.latLngBounds(boundsPoints), {
                    padding: [40, 40],
                    maxZoom: 16,
                    animate: false,
                });
            }
        }
    }, [hamlets, mode, editingHamletId, draftCoordinateKey]);

    // Batas administratif desa: garis tepi hijau dengan fill hijau transparan.
    // Layer sebelumnya selalu dibuang agar batas desa lama tidak tertinggal saat
    // Admin berganti desa, dan peta di-fit ke batas desa yang baru.
    const boundaryKey = boundary?.key ?? "";

    useEffect(() => {
        const map = mapRef.current;
        const layer = boundaryLayerRef.current;
        if (!map || !layer) return;

        layer.clearLayers();

        if (!boundary) {
            lastBoundaryKeyRef.current = "";
            return;
        }

        const geoLayer = L.geoJSON(boundary.geometry as unknown as GeoJSON.GeoJsonObject, {
            style: () => ({
                color: "#15803D",
                weight: 2,
                opacity: 0.95,
                fillColor: "#22C55E",
                fillOpacity: 0.12,
                lineJoin: "round",
                lineCap: "round",
            }),
            interactive: false,
        });

        geoLayer.addTo(layer);

        if (lastBoundaryKeyRef.current === boundary.key) return;
        lastBoundaryKeyRef.current = boundary.key;

        fitBoundsSafely(map, geoLayer.getBounds(), {
            padding: [24, 24],
            maxZoom: 16,
            animate: false,
        });
    }, [boundary, boundaryKey]);

    // Perbarui highlight ring dan buka popup saat fokus dusun berubah tanpa rebuild layer.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;

        hamlets.forEach((hamlet) => {
            const marker = markerIndexRef.current.get(hamlet.id);
            if (!marker) return;
            marker.setIcon(
                createStatusDivIcon(
                    hamlet.is_reachable ? "reachable" : "not_reachable",
                    focusedHamletId === hamlet.id
                )
            );
        });

        if (!focusedHamletId) return;
        const target = markerIndexRef.current.get(focusedHamletId);
        if (!target) return;

        map.panTo(target.getLatLng(), { animate: true });
        target.openPopup();
    }, [focusedHamletId, hamlets]);

    // Marker draft / edit yang dapat digeser di Admin Panel.
    useEffect(() => {
        const layer = draftLayerRef.current;
        if (!layer) return;

        layer.clearLayers();
        if (mode !== "edit" || !draftCoordinate) return;
        if (!isValidCoordinatePair(draftCoordinate.lat, draftCoordinate.lng)) return;

        const outside = draftOutsideBoundary === true;

        const draftMarker = L.marker([draftCoordinate.lat, draftCoordinate.lng], {
            icon: createPinDivIcon("draft", true, outside),
            draggable: true,
            title: outside
                ? "Pin posisi dusun di luar batas desa (geser untuk menyesuaikan)"
                : "Pin posisi dusun (geser untuk menyesuaikan)",
            zIndexOffset: 500,
        });

        draftMarker.on("dragend", () => {
            const pos = draftMarker.getLatLng();
            const lat = Number(pos.lat.toFixed(7));
            const lng = Number(pos.lng.toFixed(7));
            onMapClickRef.current?.(lat, lng);
        });

        draftMarker.addTo(layer);
    }, [mode, draftCoordinate, draftOutsideBoundary]);

    // Pusatkan peta ke target wilayah (mis. hasil pencarian lokasi desa di Admin).
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !viewportTarget) return;
        if (!isValidCoordinatePair(viewportTarget.lat, viewportTarget.lng)) return;

        map.flyTo([viewportTarget.lat, viewportTarget.lng], viewportTarget.zoom ?? 14, {
            duration: 0.6,
        });
    }, [viewportTarget]);

    // Layer wilayah publik: polygon anak wilayah berwarna sesuai status, titik
    // dusun bila ada, dan tooltip status. Semua digambar pada peta yang sama.
    const regionKey = region ? `${region.level}:${region.code}` : "";

    useEffect(() => {
        const map = mapRef.current;
        const layer = regionLayerRef.current;
        if (!map || !layer) return;

        layer.clearLayers();

        if (!region) {
            lastRegionKeyRef.current = "";
            return;
        }

        const points: L.LatLngExpression[] = [];
        const features = region.geojson?.features ?? [];

        if (features.length > 0) {
            const geoLayer = L.geoJSON(region.geojson as unknown as GeoJSON.GeoJsonObject, {
                style: (feature) => {
                    const tone = (feature?.properties?.tone ?? "neutral") as CoverageTone;
                    const colors = REGION_TONES[tone] ?? REGION_TONES.neutral;

                    return {
                        color: colors.stroke,
                        weight: 1.5,
                        opacity: 0.9,
                        fillColor: colors.fill,
                        fillOpacity: 0.32,
                    };
                },
                onEachFeature: (feature, geo) => {
                    const props = feature.properties ?? {};
                    const name = String(props.name ?? "");
                    const statusLabel = String(props.status_label ?? "Belum diatur");

                    if (name) {
                        geo.bindTooltip(
                            `<strong>${escapeHtml(name)}</strong><br/><span style="font-size:11px">${escapeHtml(statusLabel)}</span>`,
                            { sticky: true, direction: "top", opacity: 0.95 }
                        );
                    }

                    const code = String(props.code ?? "");
                    const level = props.level as RegionChild["level"] | undefined;
                    if (!code || !level || code === region.code) return;

                    geo.on("click", () => {
                        onRegionChildSelectRef.current?.({
                            code,
                            level,
                            name,
                            status: (props.status as string | null) ?? null,
                            status_label: statusLabel,
                            tone: (props.tone as CoverageTone) ?? "neutral",
                            has_polygon: true,
                        });
                    });
                },
            });

            geoLayer.addTo(layer);
            const bounds = geoLayer.getBounds();
            if (bounds.isValid()) points.push(bounds.getSouthWest(), bounds.getNorthEast());
        }

        region.children.forEach((child) => {
            if (child.level !== "hamlet") return;
            if (typeof child.latitude !== "number" || typeof child.longitude !== "number") return;

            const colors = REGION_TONES[child.tone] ?? REGION_TONES.neutral;
            const marker = L.circleMarker([child.latitude, child.longitude], {
                radius: 6,
                color: "#FFFFFF",
                weight: 2,
                fillColor: colors.fill,
                fillOpacity: 1,
            });

            marker.bindTooltip(
                `<strong>${escapeHtml(child.name)}</strong><br/><span style="font-size:11px">${escapeHtml(child.status_label)}</span>`,
                { direction: "top", opacity: 0.95 }
            );
            marker.addTo(layer);
            points.push([child.latitude, child.longitude]);
        });

        if (lastRegionKeyRef.current === regionKey) return;
        lastRegionKeyRef.current = regionKey;

        if (points.length > 0) {
            const maxZoomByLevel: Record<RegionLevel, number> = {
                province: 9,
                regency: 12,
                district: 14,
                village: 16,
            };

            fitBoundsSafely(map, L.latLngBounds(points), {
                padding: [32, 32],
                maxZoom: maxZoomByLevel[region.level] ?? 12,
                animate: false,
            });
        }
    }, [region, regionKey]);

    // Kembalikan peta ke framing Indonesia saat pencarian dikosongkan, tanpa
    // mengubah posisi peta pada pencarian yang gagal.
    useEffect(() => {
        const map = mapRef.current;
        if (!map || resetViewKey === lastResetKeyRef.current) return;
        lastResetKeyRef.current = resetViewKey;

        const view = resolveInitialView(containerRef.current);
        map.setView(view.center, view.zoom, { animate: true });
    }, [resetViewKey]);

    const frameClass = chrome
        ? "rounded-xl border border-border-soft bg-[#F6F8FC]"
        : "bg-[#EEF3FA]";

    return (
        <div
            className={`relative isolate z-0 overflow-hidden ${frameClass} ${className}`}
        >
            <div
                ref={containerRef}
                role="region"
                aria-label={ariaLabel}
                className={`w-full ${heightClassName} ${mode === "edit" ? "cursor-crosshair" : ""}`}
            />
        </div>
    );
}
