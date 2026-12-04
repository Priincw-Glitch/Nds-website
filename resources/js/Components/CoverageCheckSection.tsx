import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import axios from "axios";
import {
    MapPin,
    Search,
    ArrowRight,
    AlertCircle,
    Wifi,
    Server,
    Video,
    Cpu,
    Loader2,
    Send,
    X,
    ChevronRight,
} from "lucide-react";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/Components/ui/select";
import { HamletCoverageMap } from "@/Components/HamletCoverageMap";
import { waNumber } from "@/utils/waLink";
import { appBase } from "@/utils/assets";
import { geocodeVillage } from "@/utils/geocodeVillage";
import {
    fetchVillageBoundary,
    type VillageBoundary,
    type VillageBoundaryFailure,
} from "@/utils/villageBoundary";
import type { CompanySettings } from "@/types";
import {
    isValidCoordinatePair,
    type CoverageTone,
    type HamletItem,
    type HamletSummary,
    type PublicRegionData,
    type RegionChild,
    type RegionLevel,
    type VillageMeta,
} from "@/types/coverage";

interface CoverageCheckSectionProps {
    settings?: CompanySettings;
    coverageServices?: string[];
}

interface MatchingVillageOption {
    code: string;
    name: string;
    type?: string | null;
    district?: string | null;
    city?: string | null;
    province?: string | null;
    hamlet_summary?: HamletSummary | null;
}

interface CoverageResult {
    found: boolean;
    status: "available" | "development" | "unavailable" | "unverified" | "ambiguous";
    status_label?: string;
    title: string;
    area_name?: string;
    village_name?: string;
    city?: string;
    district?: string;
    province?: string;
    village_code?: string;
    hierarchy?: string;
    service_name?: string;
    notes?: string;
    message: string;
    is_verified: boolean;
    location?: string;
    village?: VillageMeta | null;
    hamlet_summary?: HamletSummary | null;
    hamlets?: HamletItem[];
    matching_villages?: MatchingVillageOption[];
}

interface LocationSuggestion {
    label: string;
    code?: string | null;
    level?: "province" | "regency" | "district" | "village" | "hamlet" | null;
    hamlet_id?: number | null;
    city?: string | null;
    district?: string | null;
    province?: string | null;
    covered?: "available" | "development" | "unavailable" | null;
    hamlet_summary?: HamletSummary | null;
}

interface DropdownPlacement {
    above: boolean;
    top: number;
    bottom: number;
    left: number;
    width: number;
    maxHeight: number;
}

interface DetailMetric {
    label: string;
    value: number;
}

interface DetailCrumb {
    label: string;
    onClick?: () => void;
}

interface DetailView {
    meta: string;
    title: string;
    crumbs: DetailCrumb[];
    tone: CoverageTone;
    statusLabel: string;
    metrics: DetailMetric[];
    message: string | null;
    showBoundaryCredit: boolean;
}

const DROPDOWN_EDGE_GAP = 8;
const DROPDOWN_MAX_HEIGHT = 288;

const TONE_BADGE: Record<CoverageTone, string> = {
    green: "bg-success-bg text-success-fg border-success-border",
    red: "bg-danger-bg text-danger-fg border-danger-border",
    yellow: "bg-warning-bg text-warning-fg border-warning-border",
    neutral: "bg-info-bg text-info-fg border-info-border",
};

const TONE_DOT: Record<CoverageTone, string> = {
    green: "bg-[#16A34A]",
    red: "bg-[#DC2626]",
    yellow: "bg-[#F59E0B]",
    neutral: "bg-[#94A3B8]",
};

function serviceIconFor(label: string) {
    const text = label.toLowerCase();
    if (text.includes("cctv") || text.includes("kamera")) return Video;
    if (text.includes("server")) return Server;
    if (text.includes("jaringan") || text.includes("network") || text.includes("internet") || text.includes("wifi")) return Wifi;
    return Cpu;
}

/**
 * Terjemahkan kegagalan request menjadi pesan sesuai penyebabnya. Sebelumnya
 * semua error (termasuk HTTP 500 dan rate limit) ditampilkan sebagai masalah
 * koneksi internet pengguna, sehingga penyebab sebenarnya tidak terlihat.
 */
function describeCoverageError(err: any, fallback: string): string {
    const response = err?.response;

    if (!response) {
        if (err?.code === "ECONNABORTED" || err?.code === "ETIMEDOUT") {
            return "Server NDS tidak merespons tepat waktu. Silakan coba lagi beberapa saat lagi.";
        }
        return "Tidak dapat menghubungi server NDS. Periksa koneksi internet Anda lalu coba lagi.";
    }

    const status: number = response.status;
    const serverMessage =
        typeof response.data?.message === "string" ? response.data.message : null;

    if (status === 419) {
        return "Sesi halaman sudah kedaluwarsa. Muat ulang halaman lalu coba lagi.";
    }
    if (status === 422) return serverMessage ?? fallback;
    if (status === 404) return serverMessage ?? "Wilayah tidak ditemukan pada data wilayah NDS.";
    if (status === 429) return "Terlalu banyak permintaan. Tunggu beberapa saat lalu coba lagi.";
    if (status === 503) {
        return serverMessage ?? "Layanan cek jangkauan sedang tidak tersedia. Coba beberapa saat lagi.";
    }
    if (status >= 500) {
        return "Server NDS mengalami kendala saat memproses permintaan. Silakan coba beberapa saat lagi.";
    }

    return serverMessage ?? fallback;
}

function villageTone(summary: HamletSummary | null, status?: CoverageResult["status"]): CoverageTone {
    if (summary && summary.total > 0) {
        if (summary.overall_status === "all_reachable") return "green";
        if (summary.overall_status === "partially_reachable") return "yellow";
        if (summary.overall_status === "none_reachable") return "red";
    }
    if (status === "available") return "green";
    if (status === "development") return "yellow";
    if (status === "unavailable") return "red";
    return "neutral";
}

export function CoverageCheckSection({ settings, coverageServices = [] }: CoverageCheckSectionProps) {
    const serviceOptions = [
        "Semua Layanan NDS",
        ...coverageServices.filter((name) => Boolean(name && name.trim())),
    ];

    const [location, setLocation] = useState("");
    const [selectedLocationCode, setSelectedLocationCode] = useState<string | null>(null);
    const [selectedService, setSelectedService] = useState(serviceOptions[0]);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<CoverageResult | null>(null);
    const [regionResult, setRegionResult] = useState<PublicRegionData | null>(null);
    const [selectedLevel, setSelectedLevel] = useState<LocationSuggestion["level"]>(null);
    const [error, setError] = useState<string | null>(null);
    const [detailsOpen, setDetailsOpen] = useState(false);
    // Dinaikkan saat pencarian dikosongkan agar peta kembali ke framing awal.
    const [mapResetKey, setMapResetKey] = useState(0);
    const [focusedHamletId, setFocusedHamletId] = useState<number | null>(null);
    const [villageViewport, setVillageViewport] = useState<{
        lat: number;
        lng: number;
        zoom?: number;
        key: number;
    } | null>(null);
    const [boundaryState, setBoundaryState] = useState<{
        status: "idle" | "loading" | "available" | "unavailable" | "error";
        data: VillageBoundary | VillageBoundaryFailure | null;
    }>({ status: "idle", data: null });

    const aliveRef = useRef(true);
    const checkRunningRef = useRef(false);
    useEffect(() => {
        aliveRef.current = true;
        return () => {
            aliveRef.current = false;
        };
    }, []);

    const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
    const [suggestOpen, setSuggestOpen] = useState(false);
    const [suggestLoading, setSuggestLoading] = useState(false);
    const [suggestError, setSuggestError] = useState<string | null>(null);
    const [activeIndex, setActiveIndex] = useState(-1);
    const suggestBoxRef = useRef<HTMLDivElement>(null);
    const suggestListRef = useRef<HTMLDivElement>(null);
    const suggestAbortRef = useRef<AbortController | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const inputFocusedRef = useRef(false);
    // Label yang diisi secara programatik (pilih saran / navigasi wilayah).
    // Sebelumnya penanda ini berupa boolean yang selalu dikonsumsi efek berikutnya;
    // bila label baru sama dengan nilai input saat ini, state tidak berubah, efek
    // tidak berjalan, dan penanda tertinggal sehingga ketikan pengguna berikutnya
    // ikut dilewati dan dropdown saran tidak pernah muncul.
    const programmaticLabelRef = useRef<string | null>(null);

    const [suggestMounted, setSuggestMounted] = useState(false);
    const [suggestPlacement, setSuggestPlacement] = useState<DropdownPlacement | null>(null);

    useEffect(() => {
        if (suggestOpen) {
            setSuggestMounted(true);
            return;
        }
        const timer = window.setTimeout(() => setSuggestMounted(false), 140);
        return () => window.clearTimeout(timer);
    }, [suggestOpen]);

    useEffect(() => {
        const query = location.trim();

        if (programmaticLabelRef.current !== null && programmaticLabelRef.current === query) {
            programmaticLabelRef.current = null;
            setSuggestions([]);
            setSuggestOpen(false);
            setSuggestLoading(false);
            return;
        }

        if (query.length < 1) {
            setSuggestions([]);
            setSuggestOpen(false);
            setSuggestLoading(false);
            setSuggestError(null);
            return;
        }

        setSuggestLoading(true);
        setSuggestError(null);
        if (inputFocusedRef.current) {
            setSuggestOpen(true);
        }

        const timer = window.setTimeout(() => {
            suggestAbortRef.current?.abort();
            const controller = new AbortController();
            suggestAbortRef.current = controller;

            axios
                .get(`${appBase()}/coverage/suggestions`, {
                    params: { q: query },
                    signal: controller.signal,
                    timeout: 10000,
                })
                .then((response) => {
                    if (controller.signal.aborted) return;
                    setSuggestions(response.data.suggestions ?? []);
                    setActiveIndex(-1);
                    setSuggestOpen(inputFocusedRef.current);
                    setSuggestLoading(false);
                })
                .catch((err) => {
                    if (controller.signal.aborted) return;
                    setSuggestions([]);
                    setSuggestError(describeCoverageError(err, "Saran wilayah gagal dimuat. Coba lagi."));
                    setSuggestOpen(inputFocusedRef.current);
                    setSuggestLoading(false);
                });
        }, 250);

        return () => window.clearTimeout(timer);
    }, [location]);

    useEffect(() => {
        return () => {
            suggestAbortRef.current?.abort();
        };
    }, []);

    useEffect(() => {
        const onMouseDown = (e: MouseEvent) => {
            const target = e.target as Node;
            const insideInput = suggestBoxRef.current?.contains(target);
            const insideDropdown = suggestListRef.current?.contains(target);
            if (!insideInput && !insideDropdown) setSuggestOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape" || !suggestOpen) return;
            setSuggestOpen(false);
            if (suggestListRef.current?.contains(document.activeElement)) {
                inputRef.current?.focus();
            }
        };
        document.addEventListener("mousedown", onMouseDown);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onMouseDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [suggestOpen]);

    const updateSuggestPlacement = useCallback(() => {
        const anchor = suggestBoxRef.current;
        if (!anchor) return;

        const rect = anchor.getBoundingClientRect();
        const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
        const viewportWidth = document.documentElement.clientWidth;
        const width = Math.min(rect.width, viewportWidth - DROPDOWN_EDGE_GAP * 2);
        const left = Math.min(
            Math.max(rect.left, DROPDOWN_EDGE_GAP),
            Math.max(viewportWidth - width - DROPDOWN_EDGE_GAP, DROPDOWN_EDGE_GAP)
        );
        const roomBelow = viewportHeight - rect.bottom - DROPDOWN_EDGE_GAP * 2;
        const roomAbove = rect.top - DROPDOWN_EDGE_GAP * 2;
        const above = roomBelow < 200 && roomAbove > roomBelow;
        const available = above ? roomAbove : roomBelow;

        setSuggestPlacement({
            above,
            top: rect.bottom + DROPDOWN_EDGE_GAP,
            bottom: window.innerHeight - rect.top + DROPDOWN_EDGE_GAP,
            left,
            width,
            maxHeight: Math.round(
                Math.max(48, Math.min(DROPDOWN_MAX_HEIGHT, available))
            ),
        });
    }, []);

    useLayoutEffect(() => {
        if (!suggestOpen) return;
        updateSuggestPlacement();
    }, [suggestOpen, suggestions, updateSuggestPlacement]);

    useEffect(() => {
        if (!suggestOpen) return;

        let frame = 0;
        const schedule = () => {
            if (frame) return;
            frame = window.requestAnimationFrame(() => {
                frame = 0;
                updateSuggestPlacement();
            });
        };

        window.addEventListener("scroll", schedule, true);
        window.addEventListener("resize", schedule);
        window.visualViewport?.addEventListener("resize", schedule);
        window.visualViewport?.addEventListener("scroll", schedule);

        return () => {
            if (frame) window.cancelAnimationFrame(frame);
            window.removeEventListener("scroll", schedule, true);
            window.removeEventListener("resize", schedule);
            window.visualViewport?.removeEventListener("resize", schedule);
            window.visualViewport?.removeEventListener("scroll", schedule);
        };
    }, [suggestOpen, updateSuggestPlacement]);

    useEffect(() => {
        if (!suggestOpen || activeIndex < 0) return;
        document
            .getElementById(`coverage-suggestion-${activeIndex}`)
            ?.scrollIntoView({ block: "nearest" });
    }, [activeIndex, suggestOpen]);

    const runCheck = async (
        rawLocation: string,
        service: string,
        locationCode?: string | null,
        focusHamletId?: number | null
    ) => {
        const trimmed = rawLocation.trim();
        if ((!trimmed || trimmed.length < 2) && !locationCode) {
            setError("Masukkan minimal 2 karakter nama desa, kecamatan, atau kota.");
            return;
        }

        if (checkRunningRef.current) return;
        checkRunningRef.current = true;

        setError(null);
        setResult(null);
        setRegionResult(null);
        setFocusedHamletId(null);
        setDetailsOpen(false);
        setLoading(true);

        try {
            const response = await axios.post(
                `${appBase()}/coverage/check`,
                {
                    location: trimmed,
                    location_code: locationCode || undefined,
                    service,
                },
                { timeout: 30000 }
            );
            if (aliveRef.current) {
                setResult(response.data);
                // Saran dusun langsung menyorot dusun yang dipilih pada peta desa.
                if (focusHamletId) setFocusedHamletId(focusHamletId);
                setDetailsOpen(true);
            }
        } catch (err: any) {
            if (!aliveRef.current) return;
            setError(describeCoverageError(err, "Pengecekan belum dapat diproses. Coba lagi."));
        } finally {
            checkRunningRef.current = false;
            if (aliveRef.current) setLoading(false);
        }
    };

    const runRegionCheck = async (
        level: RegionLevel,
        code: string,
        label: string
    ) => {
        setError(null);
        setResult(null);
        setRegionResult(null);
        setFocusedHamletId(null);
        setDetailsOpen(false);
        setLoading(true);

        try {
            const response = await axios.get(`${appBase()}/coverage/region`, {
                params: { level, code },
                // Batas BIG di server bisa memakan puluhan detik; timeout di sini
                // hanya mencegah spinner menggantung tanpa batas.
                timeout: 45000,
            });
            if (!aliveRef.current) return;

            if (response.data?.level === "village") {
                // Desa tetap memakai kartu jangkauan dusun yang lengkap.
                setSelectedLocationCode(code);
                await runCheck(label, selectedService, code);
                return;
            }

            setRegionResult(response.data as PublicRegionData);
            setDetailsOpen(true);
        } catch (err: any) {
            if (!aliveRef.current) return;
            setError(describeCoverageError(err, "Peta wilayah belum dapat dimuat. Coba lagi."));
        } finally {
            if (aliveRef.current) setLoading(false);
        }
    };

    const goToRegion = (level: RegionLevel, code: string, name: string) => {
        programmaticLabelRef.current = name.trim();
        setLocation(name);
        setSelectedLocationCode(code);
        setSelectedLevel(level);
        void runRegionCheck(level, code, name);
    };

    const handleCheck = async (e: React.FormEvent) => {
        e.preventDefault();
        setSuggestOpen(false);

        if (
            selectedLevel &&
            selectedLevel !== "village" &&
            selectedLevel !== "hamlet" &&
            selectedLocationCode
        ) {
            await runRegionCheck(selectedLevel, selectedLocationCode, location);
            return;
        }

        await runCheck(location, selectedService, selectedLocationCode);
    };

    const selectSuggestion = (item: LocationSuggestion) => {
        programmaticLabelRef.current = item.label.trim();
        setSuggestOpen(false);
        setLocation(item.label);
        setSelectedLocationCode(item.code || null);
        setSelectedLevel(item.level ?? null);
        setSuggestions([]);
        setActiveIndex(-1);

        if (item.level === "hamlet" && item.code) {
            setSelectedLevel("village");
            void runCheck(item.label, selectedService, item.code, item.hamlet_id ?? null);
            return;
        }

        if (item.code && item.level && item.level !== "village" && item.level !== "hamlet") {
            void runRegionCheck(item.level, item.code, item.label);
            return;
        }

        void runCheck(item.label, selectedService, item.code);
    };

    const selectAmbiguousVillage = (village: MatchingVillageOption) => {
        programmaticLabelRef.current = village.name.trim();
        setLocation(village.name);
        setSelectedLocationCode(village.code);
        void runCheck(village.name, selectedService, village.code);
    };

    const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (!suggestOpen || suggestions.length === 0) return;

        if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIndex((i) => Math.min(i + 1, suggestions.length - 1));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex((i) => Math.max(i - 1, -1));
        } else if (e.key === "Enter" && activeIndex >= 0) {
            e.preventDefault();
            selectSuggestion(suggestions[activeIndex]);
        }
    };

    const clearLocation = () => {
        suggestAbortRef.current?.abort();
        programmaticLabelRef.current = null;
        setLocation("");
        setSelectedLocationCode(null);
        setSelectedLevel(null);
        setResult(null);
        setRegionResult(null);
        setDetailsOpen(false);
        setFocusedHamletId(null);
        setSuggestions([]);
        setSuggestOpen(false);
        setSuggestLoading(false);
        setActiveIndex(-1);
        setError(null);
        setMapResetKey((key) => key + 1);
        inputRef.current?.focus();
    };

    const closeDetails = () => {
        setDetailsOpen(false);
        setFocusedHamletId(null);
    };

    const resultHierarchy = result
        ? Array.from(
              new Set(
                  [result.village_name, result.area_name, result.district, result.city, result.province].filter(
                      (part): part is string => Boolean(part)
                  )
              )
          )
        : [];

    const hamlets = result?.hamlets ?? [];
    const mappedHamlets = hamlets.filter(
        (h) => h.has_coordinates && isValidCoordinatePair(h.latitude, h.longitude)
    );
    const hamletSummary = result?.hamlet_summary ?? null;

    const mapVillage = result?.village ?? null;
    const mapVillageName = mapVillage?.name || (result?.village_code ? result.village_name : null);
    const mapVillageCode = mapVillage?.code || result?.village_code || "";
    const hasVillageMap = Boolean(
        result && result.status !== "ambiguous" && mapVillageCode && mapVillageName
    );

    // Batas administratif desa dimuat dari BIG setelah desa dipilih. Selama
    // menunggu, peta tetap tampil tanpa polygon; bila BIG belum memetakan desa
    // tersebut, peta memakai pusat desa hasil geocode sebagai gantinya.
    useEffect(() => {
        if (!hasVillageMap || !mapVillageCode) {
            setBoundaryState({ status: "idle", data: null });
            return;
        }

        let cancelled = false;
        const controller = new AbortController();
        setBoundaryState({ status: "loading", data: null });

        void fetchVillageBoundary(mapVillageCode, controller.signal, "public").then((response) => {
            if (cancelled) return;

            if (!response) {
                setBoundaryState({ status: "error", data: null });
                return;
            }

            if (response.throttled) {
                setBoundaryState({ status: "error", data: response });
                return;
            }

            setBoundaryState({
                status: response.available ? "available" : "unavailable",
                data: response,
            });
        });

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [hasVillageMap, mapVillageCode]);

    const boundaryGeometry =
        boundaryState.status === "available" &&
        boundaryState.data !== null &&
        "geojson" in boundaryState.data
            ? boundaryState.data.geojson
            : null;

    // Kunci memakai kode desa: berganti desa otomatis membuang polygon lama.
    const mapBoundary = boundaryGeometry && mapVillageCode
        ? { geometry: boundaryGeometry, key: mapVillageCode }
        : null;

    // Peta desa tetap ditampilkan walau belum ada marker dusun. Bila batas BIG
    // tersedia, peta sudah dipusatkan ke polygon desa sehingga geocode pusat
    // desa tidak perlu dijalankan.
    useEffect(() => {
        if (!hasVillageMap || !mapVillageName || boundaryGeometry) {
            setVillageViewport(null);
            return;
        }

        let cancelled = false;
        const controller = new AbortController();
        setVillageViewport(null);

        geocodeVillage(
            {
                name: mapVillageName,
                district: mapVillage?.district ?? result?.district,
                city: mapVillage?.city ?? result?.city,
                province: mapVillage?.province ?? result?.province,
            },
            controller.signal
        )
            .then((found) => {
                if (!cancelled && found) {
                    setVillageViewport({ ...found, key: Date.now() });
                }
            });

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [
        hasVillageMap,
        mapVillageName,
        boundaryGeometry,
        mapVillage?.district,
        mapVillage?.city,
        mapVillage?.province,
        result?.district,
        result?.city,
        result?.province,
    ]);

    const handleRegionChildSelect = (child: RegionChild) => {
        if (child.level === "hamlet") return;

        if (child.level === "village") {
            programmaticLabelRef.current = child.name.trim();
            setLocation(child.name);
            setSelectedLocationCode(child.code);
            setSelectedLevel("village");
            void runCheck(child.name, selectedService, child.code);
            return;
        }

        goToRegion(child.level, child.code, child.name);
    };

    const hasWhatsApp = waNumber(settings?.contact_whatsapp || settings?.contact_phone) !== "";

    const detailAreaLabel = regionResult
        ? regionResult.breadcrumb.map((crumb) => crumb.name).join(", ") || location.trim()
        : resultHierarchy.length > 0
          ? resultHierarchy.join(", ")
          : location.trim();

    const getWhatsAppUrl = () => {
        const phone = settings?.contact_whatsapp || settings?.contact_phone || "";
        const number = waNumber(phone);

        if (number) {
            const textMessage = encodeURIComponent(
                `Halo NDS, saya ingin konsultasi ketersediaan layanan di ${detailAreaLabel}. Mohon informasi jangkauan dan pemasangannya.`
            );
            return `https://wa.me/${number}?text=${textMessage}`;
        }
        return route("contact");
    };

    // Ringkas data terpilih menjadi satu panel detail kontekstual. Statistik dan
    // daftar lengkap tidak lagi ditampilkan sekaligus.
    let detailView: DetailView | null = null;

    if (regionResult) {
        const crumbs: DetailCrumb[] = regionResult.breadcrumb.map((crumb, index) => ({
            label: crumb.name,
            onClick:
                index === regionResult.breadcrumb.length - 1
                    ? undefined
                    : () => goToRegion(crumb.level, crumb.code, crumb.name),
        }));

        detailView = {
            meta: regionResult.region.label,
            title: regionResult.region.name,
            crumbs,
            tone: regionResult.status_meta.tone,
            statusLabel: regionResult.status_meta.label,
            metrics: [
                { label: "Terjangkau", value: regionResult.stats.reachable },
                { label: "Belum terjangkau", value: regionResult.stats.not_reachable },
            ],
            message: null,
            showBoundaryCredit: true,
        };
    } else if (result && result.status !== "ambiguous") {
        const summary = result.hamlet_summary ?? null;
        const title = result.village?.name || result.area_name || result.title;
        const villageCode = result.village?.code || result.village_code || "";

        const crumbs: DetailCrumb[] = [];
        const ancestors: Array<{ level: RegionLevel; digits: number; name?: string | null }> = [
            { level: "province", digits: 2, name: result.village?.province ?? result.province },
            { level: "regency", digits: 4, name: result.village?.city ?? result.city },
            { level: "district", digits: 6, name: result.village?.district ?? result.district },
        ];

        ancestors.forEach((ancestor) => {
            if (!ancestor.name || villageCode.length < ancestor.digits) return;
            const code = villageCode.slice(0, ancestor.digits);
            const name = ancestor.name;
            crumbs.push({ label: name, onClick: () => goToRegion(ancestor.level, code, name) });
        });
        crumbs.push({ label: title });

        detailView = {
            meta: result.service_name || selectedService,
            title,
            crumbs,
            tone: villageTone(summary, result.status),
            statusLabel:
                summary && summary.total > 0
                    ? summary.overall_label
                    : result.status_label || result.title,
            metrics:
                summary && summary.total > 0
                    ? [
                          { label: "Dusun terjangkau", value: summary.reachable },
                          { label: "Belum terjangkau", value: summary.not_reachable },
                      ]
                    : [],
            message: summary && summary.total > 0 ? null : result.message,
            showBoundaryCredit: Boolean(mapBoundary),
        };
    }

    // Peta sengaja tidak dirender sebelum ada wilayah yang dipilih. Target peta
    // berasal dari hasil cek desa atau data wilayah provinsi/kabupaten/kecamatan.
    const hasMapTarget = Boolean(
        regionResult ||
            (result &&
                result.status !== "ambiguous" &&
                (result.village_code || result.village?.code))
    );
    const selectedRegionLabel =
        regionResult?.region.name ??
        detailView?.title ??
        (selectedLocationCode ? location.trim() : "");
    const selectedRegionMeta = detailView?.meta ?? null;

    return (
        <section id="coverage" className="relative overflow-hidden bg-navy text-white">
            <div className="container-nds py-16 lg:py-20">
                <div className="grid gap-8 lg:grid-cols-12 lg:gap-10">
                    <div className="lg:col-span-5">
                        <div className="lg:sticky lg:top-24">
                            <h2 className="heading-2 text-balance text-white">
                                Cek Jangkauan Layanan
                            </h2>
                            <p className="mt-3 max-w-md text-sm leading-relaxed text-white/70 sm:text-base">
                                Ketik nama provinsi, kabupaten/kota, kecamatan, atau desa, lalu pilih
                                wilayah dari saran untuk melihat peta jangkauannya.
                            </p>

                            <form
                                onSubmit={handleCheck}
                                className="mt-6 rounded-2xl border border-white/15 bg-white/[0.06] p-4 sm:p-5"
                            >
                            <div
                                ref={suggestBoxRef}
                                className="flex h-12 items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 transition-colors focus-within:border-electric-light focus-within:bg-white/15 focus-within:ring-2 focus-within:ring-electric-light/30"
                            >
                                <Search className="h-5 w-5 shrink-0 text-electric-light" aria-hidden="true" />
                                <label htmlFor="coverage-location" className="sr-only">
                                    Cari nama provinsi, kabupaten/kota, kecamatan, atau desa
                                </label>
                                <input
                                    id="coverage-location"
                                    type="text"
                                    value={location}
                                    onChange={(e) => {
                                        // Ketikan pengguna membatalkan penanda programatik,
                                        // agar saran selalu dimuat saat nilai berubah.
                                        programmaticLabelRef.current = null;
                                        setLocation(e.target.value);
                                        setSelectedLocationCode(null);
                                        setSelectedLevel(null);
                                        // Ketikan baru berarti pilihan lama tidak berlaku lagi;
                                        // peta lama disembunyikan sampai wilayah baru dipilih.
                                        setResult(null);
                                        setRegionResult(null);
                                        setDetailsOpen(false);
                                        setFocusedHamletId(null);
                                        if (error) setError(null);
                                    }}
                                    onFocus={() => {
                                        inputFocusedRef.current = true;
                                        if (suggestions.length > 0) setSuggestOpen(true);
                                    }}
                                    onBlur={() => {
                                        inputFocusedRef.current = false;
                                        setSuggestOpen(false);
                                    }}
                                    onKeyDown={onInputKeyDown}
                                    ref={inputRef}
                                    role="combobox"
                                    aria-expanded={suggestOpen}
                                    aria-controls="coverage-suggestions"
                                    aria-autocomplete="list"
                                    aria-activedescendant={
                                        suggestOpen && activeIndex >= 0
                                            ? `coverage-suggestion-${activeIndex}`
                                            : undefined
                                    }
                                    autoComplete="off"
                                    enterKeyHint="search"
                                    placeholder="Cari provinsi, kota, kecamatan, atau desa"
                                    className="h-full w-full min-w-0 bg-transparent text-sm text-white placeholder:text-white/60 focus:outline-none"
                                    disabled={loading}
                                />
                                {suggestLoading && (
                                    <Loader2
                                        className="h-4 w-4 shrink-0 animate-spin text-electric-light"
                                        aria-hidden="true"
                                    />
                                )}
                                {location && !loading && (
                                    <button
                                        type="button"
                                        onClick={clearLocation}
                                        aria-label="Hapus lokasi"
                                        className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-light"
                                    >
                                        <X className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                )}
                            </div>

                            <div className="mt-3">
                                <label
                                    htmlFor="coverage-service"
                                    className="mb-1.5 block text-xs font-medium text-white/70"
                                >
                                    Jenis layanan
                                </label>
                                <Select
                                    value={selectedService}
                                    onValueChange={(val) => setSelectedService(val)}
                                >
                                    <SelectTrigger
                                        id="coverage-service"
                                        className="h-12 w-full border-white/20 bg-white/10 text-sm text-white hover:border-white/35 hover:bg-white/15 focus:ring-electric-light"
                                    >
                                        <SelectValue placeholder="Pilih jenis layanan" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {serviceOptions.map((label) => {
                                            const Icon = serviceIconFor(label);
                                            return (
                                                <SelectItem key={label} value={label}>
                                                    <div className="flex items-center gap-2">
                                                        <Icon className="h-4 w-4 shrink-0 text-tech-blue" />
                                                        <span>{label}</span>
                                                    </div>
                                                </SelectItem>
                                            );
                                        })}
                                    </SelectContent>
                                </Select>
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                className="mt-3 inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-white px-6 text-sm font-semibold text-navy transition-colors hover:bg-light-gray focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-light disabled:cursor-wait disabled:opacity-70"
                            >
                                {loading ? (
                                    <>
                                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                        <span>Memeriksa wilayah...</span>
                                    </>
                                ) : (
                                    <>
                                        <span>Cek Ketersediaan</span>
                                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                                    </>
                                )}
                            </button>

                            {error && (
                                <p
                                    role="alert"
                                    className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-red-200"
                                >
                                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    <span>{error}</span>
                                </p>
                            )}
                        </form>

                        {suggestMounted &&
                            suggestPlacement &&
                            createPortal(
                                <div
                                    id="coverage-suggestions"
                                    ref={suggestListRef}
                                    role="listbox"
                                    aria-label="Saran desa dan wilayah"
                                    style={{
                                        position: "fixed",
                                        ...(suggestPlacement.above
                                            ? { bottom: suggestPlacement.bottom }
                                            : { top: suggestPlacement.top }),
                                        left: suggestPlacement.left,
                                        width: suggestPlacement.width,
                                        zIndex: "var(--layer-dropdown, 60)",
                                    }}
                                    className={`overflow-hidden rounded-xl border border-border-soft bg-white text-navy shadow-modal ${
                                        suggestOpen ? "nds-dropdown" : "nds-dropdown-out"
                                    }`}
                                >
                                    <ul
                                        className="overflow-y-auto overscroll-contain p-1.5"
                                        style={{ maxHeight: suggestPlacement.maxHeight }}
                                    >
                                        {suggestions.length === 0 && suggestLoading && (
                                            <li
                                                className="flex items-center gap-2 px-3 py-3 text-sm text-body-text"
                                                aria-live="polite"
                                            >
                                                <Loader2
                                                    className="h-4 w-4 shrink-0 animate-spin text-tech-blue"
                                                    aria-hidden="true"
                                                />
                                                <span>Mencari desa dan wilayah</span>
                                            </li>
                                        )}
                                        {suggestions.length === 0 && !suggestLoading && suggestError && (
                                            <li
                                                className="flex items-start gap-2 px-3 py-3 text-sm text-danger-fg"
                                                aria-live="polite"
                                            >
                                                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                                <span>{suggestError}</span>
                                            </li>
                                        )}
                                        {suggestions.length === 0 && !suggestLoading && !suggestError && (
                                            <li className="px-3 py-3 text-sm text-body-text" aria-live="polite">
                                                Tidak ada wilayah yang cocok dengan &ldquo;{location.trim()}&rdquo;.
                                            </li>
                                        )}
                                        {suggestions.map((item, index) => {
                                            const isActive = index === activeIndex;
                                            const subLabel = [item.district, item.city, item.province]
                                                .filter(Boolean)
                                                .join(", ");
                                            const hamletCount = item.hamlet_summary?.total ?? 0;

                                            return (
                                                <li
                                                    key={`${item.code ?? item.label}-${item.district ?? ""}-${index}`}
                                                    id={`coverage-suggestion-${index}`}
                                                    role="option"
                                                    aria-selected={isActive}
                                                >
                                                    <button
                                                        type="button"
                                                        tabIndex={-1}
                                                        onMouseDown={(e) => e.preventDefault()}
                                                        onClick={() => selectSuggestion(item)}
                                                        onMouseEnter={() => setActiveIndex(index)}
                                                        className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                                                            isActive ? "bg-electric-light" : "hover:bg-[#F6F8FC]"
                                                        }`}
                                                    >
                                                        <span className="flex min-w-0 items-center gap-2.5">
                                                            <MapPin
                                                                className="h-4 w-4 shrink-0 text-tech-blue"
                                                                aria-hidden="true"
                                                            />
                                                            <span className="min-w-0">
                                                                <span className="block truncate text-sm font-medium text-navy">
                                                                    {item.label}
                                                                </span>
                                                                {subLabel && (
                                                                    <span className="block truncate text-xs text-body-text">
                                                                        {subLabel}
                                                                    </span>
                                                                )}
                                                            </span>
                                                        </span>
                                                        <span className="flex shrink-0 items-center gap-2">
                                                            {item.level === "hamlet" && (
                                                                <span className="rounded-md bg-info-bg px-2 py-0.5 text-[10px] font-semibold text-info-fg">
                                                                    Dusun
                                                                </span>
                                                            )}
                                                            {hamletCount > 0 && (
                                                                <span className="text-xs font-medium tabular-nums text-body-text">
                                                                    {item.hamlet_summary?.reachable}/{hamletCount} dusun
                                                                </span>
                                                            )}
                                                            {item.covered && (
                                                                <span
                                                                    className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                                                                        item.covered === "available"
                                                                            ? "bg-success-bg text-success-fg"
                                                                            : item.covered === "development"
                                                                              ? "bg-warning-bg text-warning-fg"
                                                                              : "bg-danger-bg text-danger-fg"
                                                                    }`}
                                                                >
                                                                    {item.covered === "available"
                                                                        ? "Terjangkau"
                                                                        : item.covered === "development"
                                                                          ? "Pengembangan"
                                                                          : "Belum terjangkau"}
                                                                </span>
                                                            )}
                                                        </span>
                                                    </button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </div>,
                                document.body
                            )}

                            {selectedRegionLabel && (
                                <div className="mt-4 rounded-xl border border-white/15 bg-white/[0.06] p-4">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="text-[11px] text-white/50">Wilayah dipilih</p>
                                            <p className="mt-1 truncate text-sm font-semibold text-white">
                                                {selectedRegionLabel}
                                            </p>
                                            {selectedRegionMeta && (
                                                <p className="mt-0.5 truncate text-xs text-white/60">
                                                    {selectedRegionMeta}
                                                </p>
                                            )}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={clearLocation}
                                            className="shrink-0 cursor-pointer rounded-md px-2 py-1 text-[11px] font-semibold text-electric-light transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-light"
                                        >
                                            Hapus pilihan
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="relative lg:col-span-7 lg:self-start">
                        {hasMapTarget && (
                            <div className="overflow-hidden rounded-2xl bg-[#EEF3FA] sm:h-[560px] lg:h-[600px]">
                                <HamletCoverageMap
                                    hamlets={mappedHamlets}
                                    region={regionResult}
                                    mode="view"
                                    focusedHamletId={focusedHamletId}
                                    viewportTarget={villageViewport}
                                    boundary={mapBoundary}
                                    resetViewKey={mapResetKey}
                                    onMarkerSelect={(hamlet) => setFocusedHamletId(hamlet.id)}
                                    onRegionChildSelect={handleRegionChildSelect}
                                    chrome={false}
                                    className="h-full"
                                    heightClassName="h-[52svh] min-h-[380px] sm:h-full"
                                    zoomControlPosition="bottomright"
                                    ariaLabel="Peta jangkauan layanan NDS"
                                />
                            </div>
                        )}

                        {!hasMapTarget && loading && (
                            <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] p-8 text-center">
                                <Loader2 className="h-6 w-6 animate-spin text-electric-light" aria-hidden="true" />
                                <p className="mt-3 text-sm font-semibold text-white">Memuat data wilayah...</p>
                                <p className="mt-1 text-xs text-white/60">Peta akan tampil setelah wilayah ditemukan.</p>
                            </div>
                        )}

                        {!hasMapTarget && !loading && !(detailsOpen && result?.status === "ambiguous") && (
                            <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] p-8 text-center lg:min-h-[560px]">
                                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10 text-electric-light">
                                    <MapPin className="h-6 w-6" aria-hidden="true" />
                                </div>
                                <p className="mt-4 text-base font-semibold text-white">Peta muncul setelah wilayah dipilih</p>
                                <p className="mt-1 max-w-sm text-sm leading-relaxed text-white/60">
                                    Gunakan kolom pencarian di sebelah kiri, lalu pilih salah satu wilayah
                                    dari daftar saran untuk melihat jangkauan layanan NDS.
                                </p>
                            </div>
                        )}

                    {/* Panel detail kontekstual: hanya muncul saat wilayah dipilih. */}
                    {detailsOpen && result?.status === "ambiguous" && result.matching_villages && (
                        <aside
                            aria-live="polite"
                            className="mt-4 rounded-2xl border border-border-soft bg-white p-4 text-navy shadow-[0_16px_40px_rgba(11,23,48,0.18)]"
                        >
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="text-[11px] text-body-text">Beberapa desa cocok</p>
                                    <h3 className="mt-0.5 text-base font-semibold text-navy">{result.title}</h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={closeDetails}
                                    aria-label="Tutup detail"
                                    className="-mr-1 -mt-1 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate transition-colors hover:bg-light-gray hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                    <X className="h-4 w-4" aria-hidden="true" />
                                </button>
                            </div>

                            <div className="mt-3 flex flex-col gap-1">
                                {result.matching_villages.map((village) => {
                                    const sub = [village.district, village.city, village.province]
                                        .filter(Boolean)
                                        .join(", ");
                                    const count = village.hamlet_summary?.total ?? 0;

                                    return (
                                        <button
                                            key={village.code}
                                            type="button"
                                            onClick={() => selectAmbiguousVillage(village)}
                                            className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-border-soft px-3 py-2 text-left transition-colors hover:border-tech-blue hover:bg-light-gray focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                        >
                                            <span className="min-w-0">
                                                <span className="block truncate text-sm font-medium text-navy">
                                                    {village.name}
                                                </span>
                                                {sub && (
                                                    <span className="block truncate text-[11px] text-body-text">
                                                        {sub}
                                                    </span>
                                                )}
                                            </span>
                                            {count > 0 && (
                                                <span className="shrink-0 text-xs font-medium tabular-nums text-body-text">
                                                    {village.hamlet_summary?.reachable}/{count} dusun
                                                </span>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        </aside>
                    )}

                    {detailsOpen && detailView && result?.status !== "ambiguous" && (
                        <aside
                            aria-live="polite"
                            className={`mt-3 rounded-2xl border border-border-soft bg-white p-4 text-navy shadow-[0_16px_40px_rgba(11,23,48,0.18)] ${
                                hasMapTarget
                                    ? "sm:absolute sm:bottom-4 sm:left-4 sm:mt-0 sm:z-[900] sm:w-[360px] sm:max-h-[calc(100%_-_2rem)] sm:overflow-y-auto"
                                    : ""
                            }`}
                        >
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="truncate text-[11px] text-body-text">{detailView.meta}</p>
                                    <h3 className="mt-0.5 truncate text-base font-semibold text-navy">
                                        {detailView.title}
                                    </h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={closeDetails}
                                    aria-label="Tutup detail"
                                    className="-mr-1 -mt-1 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate transition-colors hover:bg-light-gray hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                    <X className="h-4 w-4" aria-hidden="true" />
                                </button>
                            </div>

                            {detailView.crumbs.length > 1 && (
                                <nav
                                    aria-label="Hierarki wilayah"
                                    className="mt-1 flex flex-wrap items-center gap-x-1 text-[11px] text-body-text"
                                >
                                    {detailView.crumbs.map((crumb, index) => (
                                        <span key={`${crumb.label}-${index}`} className="inline-flex items-center gap-1">
                                            {index > 0 && (
                                                <ChevronRight className="h-3 w-3 text-slate" aria-hidden="true" />
                                            )}
                                            {crumb.onClick ? (
                                                <button
                                                    type="button"
                                                    onClick={crumb.onClick}
                                                    className="cursor-pointer rounded underline-offset-2 transition-colors hover:text-navy hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                                >
                                                    {crumb.label}
                                                </button>
                                            ) : (
                                                <span className="text-navy">{crumb.label}</span>
                                            )}
                                        </span>
                                    ))}
                                </nav>
                            )}

                            <div
                                className={`mt-3 inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-semibold ${TONE_BADGE[detailView.tone]}`}
                            >
                                <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[detailView.tone]}`} />
                                {detailView.statusLabel}
                            </div>

                            {detailView.metrics.length > 0 && (
                                <dl className="mt-3 flex gap-6 border-t border-border-soft pt-3">
                                    {detailView.metrics.map((metric) => (
                                        <div key={metric.label}>
                                            <dt className="text-[11px] text-body-text">{metric.label}</dt>
                                            <dd className="mt-0.5 text-lg font-semibold tabular-nums text-navy">
                                                {metric.value}
                                            </dd>
                                        </div>
                                    ))}
                                </dl>
                            )}

                            {detailView.message && (
                                <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-body-text">
                                    {detailView.message}
                                </p>
                            )}

                            <div className="mt-3 flex items-center justify-between gap-3 border-t border-border-soft pt-3">
                                {hasWhatsApp ? (
                                    <a
                                        href={getWhatsAppUrl()}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy transition-colors hover:text-tech-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                    >
                                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>Konsultasi via WhatsApp</span>
                                    </a>
                                ) : (
                                    <Link
                                        href={route("contact")}
                                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy transition-colors hover:text-tech-blue"
                                    >
                                        <span>Konsultasikan wilayah ini</span>
                                    </Link>
                                )}
                                {detailView.showBoundaryCredit && (
                                    <span className="text-[10px] text-slate">Batas: BIG</span>
                                )}
                            </div>
                        </aside>
                    )}
                    </div>
                </div>
            </div>
        </section>
    );
}
