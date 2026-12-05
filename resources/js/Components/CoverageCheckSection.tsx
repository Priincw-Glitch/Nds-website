import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "@inertiajs/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { route } from "ziggy-js";
import axios from "axios";
import {
    MapPin,
    Search,
    ArrowRight,
    AlertCircle,
    Loader2,
    X,
    ChevronRight,
    Maximize2,
    CheckCircle2,
    Info,
    MapPinOff,
    TriangleAlert,
} from "lucide-react";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/Components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/Components/ui/dialog";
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

interface DetailCrumb {
    label: string;
    onClick?: () => void;
}

// Satu hasil pengecekan diterjemahkan menjadi satu notification ringkas:
// judul, deskripsi, dan tone semantik. Peta tidak ikut ditentukan di sini.
interface CoverageNotice {
    key: string;
    tone: "success" | "danger" | "warning" | "neutral";
    title: string;
    description: string;
}

const DROPDOWN_EDGE_GAP = 8;
const DROPDOWN_MAX_HEIGHT = 288;

// Easing yang sama dengan transisi konten premium di section lain NDS.
const MAP_REVEAL_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

// Notification hasil memakai border tipis dan background subtle, bukan card.
const NOTICE_STYLE: Record<CoverageNotice["tone"], string> = {
    success: "border-success-border bg-success-bg",
    danger: "border-danger-border bg-danger-bg",
    warning: "border-warning-border bg-warning-bg",
    neutral: "border-border-soft bg-light-gray",
};

const NOTICE_TITLE: Record<CoverageNotice["tone"], string> = {
    success: "text-success-fg",
    danger: "text-danger-fg",
    warning: "text-warning-fg",
    neutral: "text-navy",
};

const NOTICE_ICON: Record<CoverageNotice["tone"], string> = {
    success: "text-success",
    danger: "text-danger",
    warning: "text-warning",
    neutral: "text-slate",
};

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
    const [mapExpanded, setMapExpanded] = useState(false);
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
        // Hasil lama dibuang sebelum request berjalan. Peta wilayah sebelumnya
        // tidak boleh tertinggal saat lokasi baru sedang diperiksa.
        setResult(null);
        setRegionResult(null);
        setFocusedHamletId(null);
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
                setRegionResult(null);
                setResult(response.data);
                // Saran dusun langsung menyorot dusun yang dipilih pada peta desa.
                if (focusHamletId) setFocusedHamletId(focusHamletId);
            }
        } catch (err: any) {
            if (!aliveRef.current) return;
            // Cek gagal: buang data peta lama supaya hasil wilayah sebelumnya
            // tidak tampil seolah-olah masih berlaku.
            setResult(null);
            setRegionResult(null);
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
        // Sama seperti runCheck: hasil lama langsung dibuang agar peta wilayah
        // sebelumnya tidak tampil selama wilayah baru dimuat.
        setResult(null);
        setRegionResult(null);
        setFocusedHamletId(null);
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

            setResult(null);
            setRegionResult(response.data as PublicRegionData);
        } catch (err: any) {
            if (!aliveRef.current) return;
            setResult(null);
            setRegionResult(null);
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
        setFocusedHamletId(null);
        setSuggestions([]);
        setSuggestOpen(false);
        setSuggestLoading(false);
        setActiveIndex(-1);
        setError(null);
        inputRef.current?.focus();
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

    // Satu notification per hasil aktif. Hanya status yang benar-benar
    // terjangkau yang memakai aksen hijau dan boleh menampilkan peta.
    let coverageNotice: CoverageNotice | null = null;

    if (regionResult) {
        const { tone, label } = regionResult.status_meta;
        const {
            total,
            reachable: reachableChildren,
            partial: partialChildren,
            unset: unsetChildren,
        } = regionResult.stats;
        const name = regionResult.region.name;
        // Jumlah pada deskripsi menghitung wilayah anak, jadi labelnya harus
        // mengikuti tingkat anak (mis. kecamatan), bukan tingkat wilayah induk.
        const totalLabel =
            regionResult.child_level === "province"
                ? "provinsi"
                : regionResult.child_level === "regency"
                  ? "kabupaten/kota"
                  : regionResult.child_level === "district"
                    ? "kecamatan"
                    : regionResult.child_level === "village"
                      ? "desa/kelurahan"
                      : "wilayah";
        const key = `region-${regionResult.level}-${regionResult.code}`;

        if (tone === "green") {
            coverageNotice = {
                key,
                tone: "success",
                title: "Seluruh Wilayah Terjangkau",
                description:
                    total > 0
                        ? `${reachableChildren} dari ${total} ${totalLabel} di ${name} sudah masuk dalam jangkauan layanan NDS.`
                        : `Wilayah ${name} sudah masuk dalam jangkauan layanan NDS.`,
            };
        } else if (tone === "yellow") {
            // Wilayah anak yang sebagian terjangkau tetap dihitung memiliki
            // jangkauan, sehingga angkanya tidak tampil sebagai nol.
            const coveredChildren = reachableChildren + partialChildren;
            coverageNotice = {
                key,
                tone: "warning",
                title: "Sebagian Wilayah Terjangkau",
                description:
                    total > 0
                        ? `${coveredChildren} dari ${total} ${totalLabel} di ${name} sudah memiliki jangkauan NDS; sisanya belum atau baru sebagian.`
                        : `Sebagian wilayah ${name} sudah terjangkau layanan NDS.`,
            };
        } else if (tone === "red" && unsetChildren === 0) {
            // Merah hanya untuk wilayah yang seluruh anaknya benar-benar sudah
            // dievaluasi dan tidak satu pun terjangkau.
            coverageNotice = {
                key,
                tone: "danger",
                title: "Wilayah Belum Terjangkau",
                description: "Saat ini layanan NDS belum tersedia di wilayah ini.",
            };
        } else {
            // Data kosong/tidak lengkap bukan berarti tidak terjangkau.
            coverageNotice = {
                key,
                tone: "neutral",
                title: "Data Jangkauan Belum Lengkap",
                description: `${label || "Status jangkauan wilayah ini belum ditetapkan"}. Wilayah yang datanya belum tersedia tidak dihitung sebagai wilayah belum terjangkau.`,
            };
        }
    } else if (result && result.status !== "ambiguous") {
        const area =
            result.village?.name || result.village_name || result.area_name || result.title;

        if (result.status === "available") {
            coverageNotice = {
                key: `village-${result.village_code ?? area}`,
                tone: "success",
                title: "Jaringan NDS Tersedia",
                description:
                    result.message || `Layanan NDS sudah menjangkau ${area}.`,
            };
        } else if (result.status === "development") {
            coverageNotice = {
                key: `village-${result.village_code ?? area}`,
                tone: "warning",
                title: "Jaringan NDS Segera Hadir",
                description:
                    result.message || `Pembangunan jaringan di ${area} sedang berjalan.`,
            };
        } else if (result.status === "unavailable") {
            coverageNotice = {
                key: `village-${result.village_code ?? area}`,
                tone: "danger",
                title: "Lokasi Belum Terjangkau",
                description: "Saat ini layanan NDS belum tersedia di wilayah ini.",
            };
        } else {
            coverageNotice = {
                key: `village-${result.village_code ?? area}`,
                tone: "neutral",
                title: result.title || "Perlu Konfirmasi Teknis",
                description:
                    result.message ||
                    "Status jangkauan wilayah ini belum dapat dipastikan.",
            };
        }
    }

    // Peta dirender selama ada minimal satu wilayah anak yang terjangkau.
    // Status agregat "sebagian" tetap menampilkan peta; peta hanya disembunyikan
    // bila seluruh wilayah yang dievaluasi memang tidak terjangkau atau data
    // geometrinya tidak tersedia (agar tidak menyisakan container kosong).
    const regionHasReachableChild = Boolean(
        regionResult &&
            (regionResult.stats.reachable > 0 || regionResult.stats.partial > 0)
    );
    const hasRegionMapData = Boolean(
        regionResult && (regionResult.geojson?.features?.length ?? 0) > 0
    );
    const showMap =
        !loading &&
        (regionResult
            ? regionHasReachableChild && hasRegionMapData
            : coverageNotice?.tone === "success" && hasVillageMap);

    const reduceMotion = useReducedMotion();

    useEffect(() => {
        if (!showMap) setMapExpanded(false);
    }, [showMap]);

    const activeAreaLabel = regionResult
        ? regionResult.breadcrumb.map((crumb) => crumb.name).join(", ")
        : detailAreaLabel;

    const activeServiceLabel = regionResult
        ? regionResult.region.label
        : result?.service_name || selectedService;

    let activeCrumbs: DetailCrumb[] = [];
    if (regionResult) {
        activeCrumbs = regionResult.breadcrumb.map((crumb, index) => ({
            label: crumb.name,
            onClick:
                index === regionResult.breadcrumb.length - 1
                    ? undefined
                    : () => goToRegion(crumb.level, crumb.code, crumb.name),
        }));
    } else if (result && result.status !== "ambiguous") {
        const title = result.village?.name || result.area_name || result.title;
        const villageCode = result.village?.code || result.village_code || "";

        const ancestors: Array<{ level: RegionLevel; digits: number; name?: string | null }> = [
            { level: "province", digits: 2, name: result.village?.province ?? result.province },
            { level: "regency", digits: 4, name: result.village?.city ?? result.city },
            { level: "district", digits: 6, name: result.village?.district ?? result.district },
        ];

        ancestors.forEach((ancestor) => {
            if (!ancestor.name || villageCode.length < ancestor.digits) return;
            const code = villageCode.slice(0, ancestor.digits);
            const name = ancestor.name;
            activeCrumbs.push({
                label: name,
                onClick: () => goToRegion(ancestor.level, code, name),
            });
        });
        activeCrumbs.push({ label: title });
    }

    const NoticeIcon =
        coverageNotice?.tone === "success"
            ? CheckCircle2
            : coverageNotice?.tone === "danger"
              ? MapPinOff
              : coverageNotice?.tone === "warning"
                ? TriangleAlert
                : Info;

    return (
        <section id="coverage" className="bg-transparent py-16 sm:py-20 lg:py-24">
            <div className="container-nds">
                <div className="mx-auto max-w-2xl text-center">
                    <h2 className="text-balance text-3xl font-bold leading-[1.15] tracking-[-0.02em] text-navy sm:text-4xl lg:text-[2.75rem]">
                        Apakah Layanan NDS Tersedia di Wilayah Anda?
                    </h2>
                    <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-body-text sm:text-base">
                        Ketik nama provinsi, kabupaten/kota, kecamatan, atau desa, lalu pilih
                        wilayah dari saran untuk memeriksa jangkauan jaringan NDS.
                    </p>
                </div>

                <form
                    onSubmit={handleCheck}
                    className="mx-auto mt-10 flex w-full max-w-3xl flex-col gap-2.5 sm:flex-row sm:items-center"
                >
                    <div
                        ref={suggestBoxRef}
                        className="flex h-12 w-full min-w-0 items-center gap-2.5 rounded-lg border border-border-strong bg-white px-3.5 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/10 sm:w-auto sm:flex-1"
                    >
                        <Search className="h-4 w-4 shrink-0 text-slate" aria-hidden="true" />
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
                                // Ketikan baru berarti hasil lama tidak berlaku lagi.
                                setResult(null);
                                setRegionResult(null);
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
                            className="h-full w-full min-w-0 bg-transparent text-sm text-navy placeholder:text-slate focus:outline-none"
                            disabled={loading}
                        />
                        {suggestLoading && (
                            <Loader2
                                className="h-4 w-4 shrink-0 animate-spin text-slate"
                                aria-hidden="true"
                            />
                        )}
                        {location && !loading && (
                            <button
                                type="button"
                                onClick={clearLocation}
                                aria-label="Hapus lokasi"
                                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate transition-colors hover:bg-light-gray hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                        )}
                    </div>

                    <div className="min-w-0 sm:w-[200px] sm:shrink-0">
                        <label htmlFor="coverage-service" className="sr-only">
                            Jenis layanan
                        </label>
                        <Select
                            value={selectedService}
                            onValueChange={(val) => setSelectedService(val)}
                        >
                            <SelectTrigger
                                id="coverage-service"
                                className="h-12 min-h-12 w-full rounded-lg border border-border-strong bg-white px-3.5 text-sm text-navy shadow-none hover:bg-light-gray focus:border-primary focus:ring-2 focus:ring-primary/10 [&>svg]:text-slate"
                            >
                                <SelectValue placeholder="Pilih layanan" />
                            </SelectTrigger>
                            <SelectContent>
                                {serviceOptions.map((label) => (
                                    <SelectItem key={label} value={label}>
                                        {label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <button
                        type="submit"
                        disabled={loading}
                        className="inline-flex h-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-primary px-6 text-sm font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70"
                    >
                        {loading ? (
                            <>
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                <span>Memeriksa...</span>
                            </>
                        ) : (
                            <>
                                <span>Cek Jangkauan</span>
                                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                            </>
                        )}
                    </button>
                </form>

                {error && (
                    <p
                        role="alert"
                        className="mx-auto mt-3 flex w-full max-w-3xl items-start gap-1.5 text-xs leading-relaxed text-danger-fg"
                    >
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{error}</span>
                    </p>
                )}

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
                            className={`overflow-hidden rounded-lg border border-border-soft bg-white text-navy shadow-modal ${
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
                                            className="h-4 w-4 shrink-0 animate-spin text-slate"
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
                                        <AlertCircle
                                            className="mt-0.5 h-4 w-4 shrink-0"
                                            aria-hidden="true"
                                        />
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
                                                className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-left transition-colors ${
                                                    isActive ? "bg-light-gray" : "hover:bg-light-gray"
                                                }`}
                                            >
                                                <span className="flex min-w-0 items-center gap-2.5">
                                                    <MapPin
                                                        className="h-4 w-4 shrink-0 text-slate"
                                                        aria-hidden="true"
                                                    />
                                                    <span className="min-w-0">
                                                        <span className="block truncate text-sm font-medium text-navy">
                                                            {item.label}
                                                        </span>
                                                        {subLabel && (
                                                            <span className="block truncate text-xs text-slate">
                                                                {subLabel}
                                                            </span>
                                                        )}
                                                    </span>
                                                </span>
                                                <span className="flex shrink-0 items-center gap-2 text-xs text-slate">
                                                    {hamletCount > 0 && (
                                                        <span className="tabular-nums">
                                                            {item.hamlet_summary?.reachable}/{hamletCount} dusun
                                                        </span>
                                                    )}
                                                    {item.covered && (
                                                        <span
                                                            aria-hidden="true"
                                                            className={`h-1.5 w-1.5 rounded-full ${
                                                                item.covered === "available"
                                                                    ? "bg-success"
                                                                    : item.covered === "development"
                                                                      ? "bg-warning"
                                                                      : "bg-danger"
                                                            }`}
                                                        />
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

                <div aria-live="polite" className="mx-auto mt-8 w-full max-w-3xl">
                    {loading && (
                        <p className="flex items-center justify-center gap-2.5 text-sm text-body-text">
                            <Loader2
                                className="h-4 w-4 shrink-0 animate-spin text-tech-blue"
                                aria-hidden="true"
                            />
                            Memeriksa ketersediaan jaringan...
                        </p>
                    )}

                    {!loading && result?.status === "ambiguous" && result.matching_villages && (
                        <div className="rounded-lg border border-border-soft px-4 py-4 sm:px-5">
                            <p className="text-sm font-semibold text-navy">{result.title}</p>
                            <p className="mt-1 text-sm leading-relaxed text-body-text">
                                {result.message}
                            </p>
                            <div className="mt-3 border-t border-border-soft">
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
                                            className="flex w-full cursor-pointer items-center justify-between gap-3 border-b border-border-soft px-1 py-2.5 text-left transition-colors last:border-b-0 hover:bg-light-gray focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
                                        >
                                            <span className="min-w-0">
                                                <span className="block truncate text-sm font-medium text-navy">
                                                    {village.name}
                                                </span>
                                                {sub && (
                                                    <span className="block truncate text-xs text-slate">
                                                        {sub}
                                                    </span>
                                                )}
                                            </span>
                                            {count > 0 && (
                                                <span className="shrink-0 text-xs tabular-nums text-slate">
                                                    {village.hamlet_summary?.reachable}/{count} dusun
                                                </span>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <AnimatePresence initial={false} mode="wait">
                        {!loading && coverageNotice && (
                            <motion.div
                                key={coverageNotice.key}
                                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                                animate={{
                                    opacity: 1,
                                    y: 0,
                                    transition: {
                                        duration: reduceMotion ? 0 : 0.38,
                                        ease: MAP_REVEAL_EASE,
                                    },
                                }}
                                exit={{
                                    opacity: 0,
                                    y: -4,
                                    transition: {
                                        duration: reduceMotion ? 0 : 0.18,
                                        ease: MAP_REVEAL_EASE,
                                    },
                                }}
                            >
                                <div
                                    className={`flex items-start gap-3 rounded-lg border px-4 py-3.5 sm:px-5 ${NOTICE_STYLE[coverageNotice.tone]}`}
                                >
                                    <NoticeIcon
                                        className={`mt-0.5 h-5 w-5 shrink-0 ${NOTICE_ICON[coverageNotice.tone]}`}
                                        aria-hidden="true"
                                    />
                                    <div className="min-w-0">
                                        <p
                                            className={`text-sm font-semibold ${NOTICE_TITLE[coverageNotice.tone]}`}
                                        >
                                            {coverageNotice.title}
                                        </p>
                                        <p className="mt-1 text-sm leading-relaxed text-body-text">
                                            {coverageNotice.description}
                                        </p>
                                    </div>
                                </div>

                                {activeAreaLabel && (
                                    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
                                        <p className="min-w-0 break-words text-slate">
                                            <span className="font-medium text-navy">
                                                {activeAreaLabel}
                                            </span>
                                            {activeServiceLabel && (
                                                <>
                                                    <span
                                                        aria-hidden="true"
                                                        className="mx-1.5 text-border-strong"
                                                    >
                                                        ·
                                                    </span>
                                                    {activeServiceLabel}
                                                </>
                                            )}
                                        </p>
                                        {hasWhatsApp ? (
                                            <a
                                                href={getWhatsAppUrl()}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="shrink-0 font-medium text-tech-blue underline-offset-2 transition-colors hover:text-tech-blue-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tech-blue/40"
                                            >
                                                Konsultasi via WhatsApp
                                            </a>
                                        ) : (
                                            <Link
                                                href={route("contact")}
                                                className="shrink-0 font-medium text-tech-blue underline-offset-2 transition-colors hover:text-tech-blue-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tech-blue/40"
                                            >
                                                Konsultasikan wilayah ini
                                            </Link>
                                        )}
                                    </div>
                                )}

                                {showMap && (
                                    <motion.div
                                        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                                        animate={{
                                            opacity: 1,
                                            y: 0,
                                            transition: {
                                                duration: reduceMotion ? 0 : 0.42,
                                                ease: MAP_REVEAL_EASE,
                                            },
                                        }}
                                        className="mt-4 overflow-hidden rounded-lg border border-border-soft"
                                    >
                                        {/* isolate + z-0 menahan kontrol peta di bawah
                                            overlay/dialog Radix, sehingga tidak tembus ke modal. */}
                                        <div className="relative isolate z-0 bg-[#EEF3FA]">
                                            <HamletCoverageMap
                                                hamlets={mappedHamlets}
                                                region={regionResult}
                                                mode="view"
                                                focusedHamletId={focusedHamletId}
                                                viewportTarget={villageViewport}
                                                boundary={mapBoundary}
                                                onMarkerSelect={(hamlet) =>
                                                    setFocusedHamletId(hamlet.id)
                                                }
                                                onRegionChildSelect={handleRegionChildSelect}
                                                chrome={false}
                                                heightClassName="h-[260px] sm:h-[300px]"
                                                zoomControlPosition="bottomright"
                                                ariaLabel="Peta jangkauan layanan NDS"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setMapExpanded(true)}
                                                aria-label="Lihat peta lebih besar"
                                                title="Lihat peta lebih besar"
                                                className="absolute right-3 top-3 z-20 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-border-soft bg-white/95 text-navy transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                            >
                                                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                                            </button>
                                        </div>
                                    </motion.div>
                                )}

                                {showMap && activeCrumbs.length > 1 && (
                                    <nav
                                        aria-label="Hierarki wilayah"
                                        className="mt-2.5 flex flex-wrap items-center gap-x-1 text-[11px] text-slate"
                                    >
                                        {activeCrumbs.map((crumb, index) => (
                                            <span
                                                key={`${crumb.label}-${index}`}
                                                className="inline-flex items-center gap-1"
                                            >
                                                {index > 0 && (
                                                    <ChevronRight
                                                        className="h-3 w-3 text-border-strong"
                                                        aria-hidden="true"
                                                    />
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
                                        {mapBoundary && (
                                            <span className="ml-auto text-[10px] text-slate">
                                                Batas: BIG
                                            </span>
                                        )}
                                    </nav>
                                )}
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>

                <Dialog open={mapExpanded} onOpenChange={setMapExpanded}>
                    <DialogContent className="grid h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-none grid-rows-[auto_1fr] gap-0 overflow-hidden rounded-lg p-0 sm:h-[85vh] sm:max-h-[820px] sm:w-[85vw] sm:max-w-[1440px]">
                        <div className="flex items-center gap-3 border-b border-border-soft bg-white px-4 py-3 pr-14 sm:px-5">
                            <div className="min-w-0">
                                <DialogTitle className="truncate text-sm font-semibold text-navy sm:text-base">
                                    {activeAreaLabel || "Peta Jangkauan Layanan"}
                                </DialogTitle>
                                <DialogDescription className="mt-0.5 truncate text-xs text-body-text">
                                    {activeServiceLabel || "Peta jangkauan layanan NDS"}
                                </DialogDescription>
                            </div>
                        </div>
                        <div className="relative min-h-0 overflow-hidden bg-[#EEF3FA]">
                            <HamletCoverageMap
                                hamlets={mappedHamlets}
                                region={regionResult}
                                mode="view"
                                focusedHamletId={focusedHamletId}
                                viewportTarget={villageViewport}
                                boundary={mapBoundary}
                                onMarkerSelect={(hamlet) => setFocusedHamletId(hamlet.id)}
                                onRegionChildSelect={handleRegionChildSelect}
                                chrome={false}
                                className="h-full"
                                heightClassName="h-full"
                                zoomControlPosition="bottomright"
                                ariaLabel="Peta jangkauan layanan NDS diperbesar"
                            />
                        </div>
                    </DialogContent>
                </Dialog>
            </div>
        </section>
    );
}
