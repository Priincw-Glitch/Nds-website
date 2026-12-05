import { Head, useForm } from "@inertiajs/react";
import axios from "axios";
import { route } from "ziggy-js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    AlertTriangle,
    Check,
    ChevronRight,
    Layers,
    Loader2,
    MapPin,
    Pencil,
    Plus,
    Search,
    ShieldCheck,
    Trash2,
    X,
} from "lucide-react";
import AdminLayout from "@/Layouts/AdminLayout";
import { DeleteButton } from "@/Components/admin/DeleteButton";
import {
    CoverageHierarchyMap,
    type CoverageLevel,
    type CoverageTarget,
    type HierarchyData,
} from "@/Components/admin/CoverageHierarchyMap";
import {
    geocodeVillage,
    reverseGeocodeCoordinate,
    type ReverseGeocodeResult,
} from "@/utils/geocodeVillage";
import { isPointInGeometry, type BoundaryGeometry } from "@/utils/villageBoundary";
import {
    isValidCoordinatePair,
    type CoverageTone,
    type HamletItem,
    type HamletStatus,
    type HamletSummary,
} from "@/types/coverage";

interface CoverageItem {
    id: number;
    area_name: string;
    city: string;
    district?: string | null;
    province?: string | null;
    province_code?: string | null;
    regency_code?: string | null;
    district_code?: string | null;
    village_code?: string | null;
    service_id?: number | null;
    service_name?: string | null;
    status: "available" | "development" | "unavailable";
    notes?: string | null;
    is_active: boolean;
    service?: { id: number; name: string } | null;
}

interface ServiceOption {
    id: number;
    name: string;
}

interface RegionSuggestion {
    label: string;
    code: string | null;
    level: CoverageLevel | "hamlet" | null;
    hamlet_id?: number;
    city?: string | null;
    district?: string | null;
    province?: string | null;
    parents?: Array<{ level: CoverageLevel | "hamlet" | null; name: string }>;
}

interface PageProps {
    services: ServiceOption[];
    initialVillageCode?: string | null;
}

interface HamletFormState {
    name: string;
    status: HamletStatus | "inherit";
    latitude: string;
    longitude: string;
    notes: string;
    is_active: boolean;
}

type PolicyStatus = "reachable" | "not_reachable" | null;

const EMPTY_HAMLET_FORM: HamletFormState = {
    name: "",
    status: "reachable",
    latitude: "",
    longitude: "",
    notes: "",
    is_active: true,
};

const LEVEL_LABEL: Record<CoverageLevel | "hamlet", string> = {
    province: "Provinsi",
    regency: "Kabupaten/Kota",
    district: "Kecamatan",
    village: "Desa/Kelurahan",
    hamlet: "Dusun",
};

const TONE_BADGE: Record<CoverageTone, string> = {
    green: "border-success-border bg-success-bg text-success-fg",
    red: "border-danger-border bg-danger-bg text-danger-fg",
    yellow: "border-warning-border bg-warning-bg text-warning-fg",
    neutral: "border-border-soft bg-[#F6F8FC] text-slate",
};

const COVERAGE_STATUS: Record<
    CoverageItem["status"],
    { label: string; badge: string }
> = {
    available: { label: "Tersedia", badge: "border-success-border bg-success-bg text-success-fg" },
    development: { label: "Pengembangan", badge: "border-warning-border bg-warning-bg text-warning-fg" },
    unavailable: { label: "Belum tersedia", badge: "border-danger-border bg-danger-bg text-danger-fg" },
};

const TARGET_STORAGE_KEY = "admin:coverage-target";

// Hierarki induk dari hasil pencarian: tingkat administratif ditulis sebagai
// teks sekunder, provinsi selalu menjadi konteks terakhir.
function suggestionHierarchy(suggestion: RegionSuggestion): string {
    const parents = suggestion.parents ?? [];

    if (parents.length > 0) {
        return parents
            .map((parent) => {
                if (!parent.name) return "";
                // Nama kabupaten/kota dan provinsi sudah memuat jenisnya
                // ("Kabupaten Deli Serdang"), jadi hanya kecamatan dan desa
                // yang perlu diberi label tingkat.
                if (parent.level !== "district" && parent.level !== "village") {
                    return parent.name;
                }
                return `${LEVEL_LABEL[parent.level]} ${parent.name}`;
            })
            .filter(Boolean)
            .join(" · ");
    }

    return [suggestion.district, suggestion.city, suggestion.province]
        .filter(Boolean)
        .join(" · ");
}

function isCoverageTarget(value: unknown): value is CoverageTarget {
    if (!value || typeof value !== "object") return false;
    const candidate = value as CoverageTarget;
    return (
        typeof candidate.code === "string" &&
        ["province", "regency", "district", "village"].includes(candidate.level)
    );
}

function initialTarget(initialVillageCode: string | null): CoverageTarget | null {
    if (initialVillageCode) return { level: "village", code: initialVillageCode };

    if (typeof window === "undefined") return null;

    const params = new URLSearchParams(window.location.search);
    const level = params.get("level") as CoverageLevel | null;
    const code = params.get("code");
    if (code && level && ["province", "regency", "district", "village"].includes(level)) {
        return { level, code };
    }

    // Simpan wilayah terakhir agar pilihan tidak hilang setelah Inertia
    // memuat ulang halaman ketika cakupan wilayah disimpan.
    try {
        const stored = window.sessionStorage.getItem(TARGET_STORAGE_KEY);
        if (stored) {
            const parsed = JSON.parse(stored);
            if (isCoverageTarget(parsed)) return parsed;
        }
    } catch {
        // sessionStorage tidak tersedia (mode privat): abaikan.
    }

    return null;
}

function overallBadgeClass(status?: HamletSummary["overall_status"]) {
    switch (status) {
        case "all_reachable":
            return "bg-success-bg text-success-fg border border-success-border";
        case "partially_reachable":
            return "bg-warning-bg text-warning-fg border border-warning-border";
        case "none_reachable":
            return "bg-danger-bg text-danger-fg border border-danger-border";
        default:
            return "bg-neutral-bg text-neutral-fg border border-neutral-border";
    }
}

function parseCoordPair(latRaw: string, lngRaw: string) {
    const latTrim = latRaw.trim();
    const lngTrim = lngRaw.trim();
    if (!latTrim || !lngTrim) return null;
    const lat = Number(latTrim);
    const lng = Number(lngTrim);
    if (!isValidCoordinatePair(lat, lng)) return null;
    return { lat, lng };
}

// Zoom proporsional per tingkat administratif, dipakai hanya saat peta harus
// memusatkan wilayah yang tidak memiliki polygon maupun bounding box BIG.
const LEVEL_ZOOM: Record<CoverageLevel, number> = {
    province: 7,
    regency: 10,
    district: 13,
    village: 15,
};

const STATUS_OPTIONS: Array<{
    value: PolicyStatus;
    label: string;
    activeClass: string;
}> = [
    { value: "reachable", label: "Terjangkau", activeClass: "border-success-border bg-success-bg text-success-fg" },
    { value: "not_reachable", label: "Belum", activeClass: "border-danger-border bg-danger-bg text-danger-fg" },
    { value: null, label: "Ikuti induk", activeClass: "border-[#CBD5E1] bg-[#F6F8FC] text-navy" },
];

export default function CoveragesIndex({ services, initialVillageCode = null }: PageProps) {
    const [target, setTarget] = useState<CoverageTarget | null>(() =>
        initialTarget(initialVillageCode)
    );
    const [resetViewKey, setResetViewKey] = useState(0);
    const [refreshToken, setRefreshToken] = useState(0);
    const [hierarchy, setHierarchy] = useState<HierarchyData | null>(null);
    const [hierarchyLoading, setHierarchyLoading] = useState(false);
    const [hierarchyError, setHierarchyError] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

    useEffect(() => {
        try {
            if (target) {
                window.sessionStorage.setItem(TARGET_STORAGE_KEY, JSON.stringify(target));
            } else {
                window.sessionStorage.removeItem(TARGET_STORAGE_KEY);
            }
        } catch {
            // sessionStorage tidak tersedia: pilihan tetap berjalan di memori.
        }
    }, [target?.level, target?.code]);

    /* ---------------------------------------------------------------- */
    /* Pencarian wilayah tunggal                                        */
    /* ---------------------------------------------------------------- */

    const [query, setQuery] = useState("");
    const [suggestions, setSuggestions] = useState<RegionSuggestion[]>([]);
    const [searching, setSearching] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const [pendingHamletId, setPendingHamletId] = useState<number | null>(null);

    useEffect(() => {
        const term = query.trim();
        if (term.length < 2) {
            setSuggestions([]);
            setSearching(false);
            return;
        }

        const controller = new AbortController();
        setSearching(true);
        const timer = window.setTimeout(() => {
            fetch(`${route("coverage.suggestions")}?q=${encodeURIComponent(term)}`, {
                headers: { Accept: "application/json" },
                signal: controller.signal,
            })
                .then((res) => (res.ok ? res.json() : Promise.reject(new Error("gagal"))))
                .then((payload) => setSuggestions(payload?.suggestions ?? []))
                .catch(() => {
                    if (!controller.signal.aborted) setSuggestions([]);
                })
                .finally(() => {
                    if (!controller.signal.aborted) setSearching(false);
                });
        }, 300);

        return () => {
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [query]);

    const chooseSuggestion = (suggestion: RegionSuggestion) => {
        setSearchOpen(false);
        setQuery("");

        if (suggestion.level === "hamlet" && suggestion.code) {
            setPendingHamletId(suggestion.hamlet_id ?? null);
            setTarget({ level: "village", code: suggestion.code });
            return;
        }

        if (suggestion.code && suggestion.level && suggestion.level !== "hamlet") {
            setPendingHamletId(null);
            setTarget({ level: suggestion.level, code: suggestion.code });
        }
    };

    /* ---------------------------------------------------------------- */
    /* Data peta wilayah terpilih                                       */
    /* ---------------------------------------------------------------- */

    useEffect(() => {
        if (!target) {
            setHierarchy(null);
            setHierarchyLoading(false);
            setHierarchyError(null);
            return;
        }

        let alive = true;
        setHierarchyLoading(true);
        setHierarchyError(null);

        axios
            .get(route("admin.coverages.hierarchy.show"), {
                params: { level: target.level, code: target.code },
                headers: { Accept: "application/json" },
            })
            .then((response) => {
                if (!alive) return;
                setHierarchy(response.data as HierarchyData);
            })
            .catch((err: any) => {
                if (!alive) return;
                setHierarchy(null);
                setHierarchyError(err?.response?.data?.message ?? "Gagal memuat peta jangkauan wilayah.");
            })
            .finally(() => {
                if (alive) setHierarchyLoading(false);
            });

        return () => {
            alive = false;
        };
    }, [target?.level, target?.code, refreshToken]);

    /* ---------------------------------------------------------------- */
    /* Pusat pengganti saat polygon & bounds BIG tidak tersedia         */
    /* ---------------------------------------------------------------- */

    const [mapFallbackCenter, setMapFallbackCenter] = useState<{
        lat: number;
        lng: number;
        zoom: number;
        key: string;
    } | null>(null);

    // Pusat wilayah sebelumnya tidak boleh dipakai untuk wilayah baru.
    useEffect(() => {
        setMapFallbackCenter(null);
    }, [target?.level, target?.code]);

    useEffect(() => {
        if (!hierarchy) return;

        const hasGeometry = (hierarchy.geojson?.features?.length ?? 0) > 0;
        const hasBounds = Boolean(hierarchy.boundary?.bounds);
        const hasChildCoordinates = hierarchy.children.some(
            (child) =>
                typeof child.latitude === "number" && typeof child.longitude === "number"
        );

        // Peta sudah punya sumber framing yang sah; tidak perlu geocoder.
        if (hasGeometry || hasBounds || hasChildCoordinates) return;

        const crumbName = (level: CoverageLevel) =>
            hierarchy.breadcrumb.find((crumb) => crumb.level === level)?.name ?? null;

        const controller = new AbortController();
        const key = `${hierarchy.level}:${hierarchy.code}`;
        const isVillage = hierarchy.level === "village";
        const isDistrict = hierarchy.level === "district";

        void geocodeVillage(
            {
                name: hierarchy.region.name,
                district: isVillage ? crumbName("district") : null,
                city: isVillage || isDistrict ? crumbName("regency") : null,
                province: crumbName("province"),
            },
            controller.signal
        ).then((found) => {
            if (controller.signal.aborted || !found) return;

            setMapFallbackCenter({
                lat: found.lat,
                lng: found.lng,
                zoom: LEVEL_ZOOM[hierarchy.level] ?? 13,
                key,
            });
        });

        return () => controller.abort();
    }, [hierarchy]);

    /* ---------------------------------------------------------------- */
    /* Data dusun & cakupan layanan desa terpilih                       */
    /* ---------------------------------------------------------------- */

    const [hamlets, setHamlets] = useState<HamletItem[]>([]);
    const [hamletSummary, setHamletSummary] = useState<HamletSummary | null>(null);
    const [loadingHamlets, setLoadingHamlets] = useState(false);
    const [editingHamlet, setEditingHamlet] = useState<HamletItem | null>(null);
    const [hamletFormOpen, setHamletFormOpen] = useState(false);
    const [form, setForm] = useState<HamletFormState>(EMPTY_HAMLET_FORM);
    const [formErrors, setFormErrors] = useState<Record<string, string>>({});
    const [savingHamlet, setSavingHamlet] = useState(false);
    const [busyHamletId, setBusyHamletId] = useState<number | null>(null);
    const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
    const [selectedHamletId, setSelectedHamletId] = useState<number | null>(null);
    const [focusedHamletId, setFocusedHamletId] = useState<number | null>(null);

    const [villageCoverages, setVillageCoverages] = useState<CoverageItem[]>([]);
    const [loadingCoverages, setLoadingCoverages] = useState(false);
    const [coverageFormOpen, setCoverageFormOpen] = useState(false);
    const [editingCoverage, setEditingCoverage] = useState<CoverageItem | null>(null);

    const loadHamlets = useCallback(async (villageCode: string) => {
        setLoadingHamlets(true);
        try {
            const response = await fetch(
                `${route("admin.coverages.hamlets.index")}?village_code=${villageCode}`,
                { headers: { Accept: "application/json" } }
            );
            if (!response.ok) throw new Error("gagal");
            const payload = await response.json();
            setHamlets(payload.hamlets ?? []);
            setHamletSummary(payload.summary ?? null);
        } catch {
            setHamlets([]);
            setHamletSummary(null);
            setFeedback({ type: "error", text: "Gagal memuat daftar dusun untuk desa terpilih." });
        } finally {
            setLoadingHamlets(false);
        }
    }, []);

    const loadCoverages = useCallback(async (villageCode: string) => {
        setLoadingCoverages(true);
        try {
            const response = await axios.get(route("admin.coverages.index"), {
                params: { village_code: villageCode },
                headers: { Accept: "application/json" },
            });
            setVillageCoverages(response.data?.coverages ?? []);
        } catch {
            setVillageCoverages([]);
            setFeedback({ type: "error", text: "Gagal memuat cakupan layanan desa terpilih." });
        } finally {
            setLoadingCoverages(false);
        }
    }, []);

    /* ---------------------------------------------------------------- */
    /* Reverse geocoding untuk saran nama dusun                         */
    /* ---------------------------------------------------------------- */

    const [reverseLookup, setReverseLookup] = useState<{
        status: "idle" | "loading" | "detected" | "suggestion" | "empty" | "error" | "throttled";
        result: ReverseGeocodeResult | null;
    }>({ status: "idle", result: null });
    const [lookupCoordinate, setLookupCoordinate] = useState<{ lat: number; lng: number } | null>(null);
    const autoFilledNameRef = useRef<string | null>(null);

    useEffect(() => {
        if (!lookupCoordinate) return;

        const controller = new AbortController();
        let cancelled = false;
        setReverseLookup({ status: "loading", result: null });

        const timer = window.setTimeout(async () => {
            const result = await reverseGeocodeCoordinate(
                lookupCoordinate.lat,
                lookupCoordinate.lng,
                controller.signal
            );
            if (cancelled) return;

            if (!result) {
                setReverseLookup({ status: "error", result: null });
                return;
            }
            if (result.throttled) {
                setReverseLookup({ status: "throttled", result });
                return;
            }
            if (!result.found || result.confidence === "none") {
                setReverseLookup({ status: "empty", result });
                return;
            }
            if (result.confidence === "suggestion") {
                setReverseLookup({ status: "suggestion", result });
                return;
            }

            setReverseLookup({ status: "detected", result });

            if (result.name) {
                const detectedName = result.name;
                setForm((prev) => {
                    const currentName = prev.name.trim();
                    const canAutoFill = currentName === "" || currentName === autoFilledNameRef.current;
                    if (!canAutoFill) return prev;
                    autoFilledNameRef.current = detectedName;
                    return { ...prev, name: detectedName };
                });
            }
        }, 900);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [lookupCoordinate]);

    const resetReverseLookup = () => {
        setLookupCoordinate(null);
        setReverseLookup({ status: "idle", result: null });
        autoFilledNameRef.current = null;
    };

    /* ---------------------------------------------------------------- */
    /* Reset konteks saat wilayah berganti                              */
    /* ---------------------------------------------------------------- */

    const { data, setData, post, put, processing, errors, reset } = useForm({
        area_name: "",
        province_code: "",
        regency_code: "",
        district_code: "",
        village_code: "",
        service_id: "" as number | string,
        service_name: "",
        status: "available" as CoverageItem["status"],
        notes: "",
        is_active: true,
    });

    useEffect(() => {
        setHierarchy(null);
        setHierarchyError(null);
        setHamlets([]);
        setHamletSummary(null);
        setEditingHamlet(null);
        setHamletFormOpen(false);
        setForm(EMPTY_HAMLET_FORM);
        setFormErrors({});
        setSelectedHamletId(null);
        setFocusedHamletId(null);
        setConfirmDeleteId(null);
        setVillageCoverages([]);
        setCoverageFormOpen(false);
        setEditingCoverage(null);
        setPolicyMessage(null);
        setFeedback(null);
        resetReverseLookup();
        reset();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [target?.level, target?.code]);

    useEffect(() => {
        if (hierarchy?.level !== "village") return;
        void loadHamlets(hierarchy.code);
        void loadCoverages(hierarchy.code);
    }, [hierarchy?.level, hierarchy?.code, loadHamlets, loadCoverages]);

    /* ---------------------------------------------------------------- */
    /* Pengaturan status hierarki                                       */
    /* ---------------------------------------------------------------- */

    const [draftStatus, setDraftStatus] = useState<PolicyStatus>(null);
    const [draftNotes, setDraftNotes] = useState("");
    const [savingPolicy, setSavingPolicy] = useState(false);
    const [policyMessage, setPolicyMessage] = useState<string | null>(null);

    useEffect(() => {
        setDraftStatus((hierarchy?.policy.status as PolicyStatus) ?? null);
        setDraftNotes(hierarchy?.policy.notes ?? "");
    }, [hierarchy?.code, hierarchy?.level, hierarchy?.policy.status, hierarchy?.policy.notes]);

    const savePolicy = async () => {
        if (!hierarchy) return;
        setSavingPolicy(true);
        setPolicyMessage(null);
        setFeedback(null);

        try {
            await axios.put(
                route("admin.coverages.hierarchy.policy"),
                {
                    level: hierarchy.level,
                    code: hierarchy.code,
                    status: draftStatus,
                    notes: draftNotes,
                },
                { headers: { Accept: "application/json" } }
            );

            setPolicyMessage(
                draftStatus === null
                    ? "Pengaturan langsung dihapus, wilayah mengikuti status induk."
                    : "Status jangkauan disimpan."
            );
            setRefreshToken((token) => token + 1);
        } catch (err: any) {
            setFeedback({
                type: "error",
                text: err?.response?.data?.message ?? "Gagal menyimpan status jangkauan.",
            });
        } finally {
            setSavingPolicy(false);
        }
    };

    /* ---------------------------------------------------------------- */
    /* Dusun: tambah, ubah, status, hapus                               */
    /* ---------------------------------------------------------------- */

    const startEditHamlet = (hamlet: HamletItem) => {
        setEditingHamlet(hamlet);
        setSelectedHamletId(hamlet.id);
        setFocusedHamletId(hamlet.id);
        setHamletFormOpen(true);
        setFormErrors({});
        setFeedback(null);
        resetReverseLookup();
        setForm({
            name: hamlet.name,
            status: hamlet.direct_status ?? "inherit",
            latitude: hamlet.has_coordinates && hamlet.latitude !== null ? String(hamlet.latitude) : "",
            longitude: hamlet.has_coordinates && hamlet.longitude !== null ? String(hamlet.longitude) : "",
            notes: hamlet.notes || "",
            is_active: hamlet.is_active,
        });
    };

    const startAddHamlet = () => {
        if (hamletFormOpen && !editingHamlet) {
            setHamletFormOpen(false);
            return;
        }
        setEditingHamlet(null);
        setSelectedHamletId(null);
        setForm(EMPTY_HAMLET_FORM);
        setFormErrors({});
        setHamletFormOpen(true);
        resetReverseLookup();
    };

    const cancelEditHamlet = () => {
        setEditingHamlet(null);
        setSelectedHamletId(null);
        setHamletFormOpen(false);
        setForm(EMPTY_HAMLET_FORM);
        setFormErrors({});
        resetReverseLookup();
    };

    useEffect(() => {
        if (!pendingHamletId || hamlets.length === 0) return;
        const found = hamlets.find((hamlet) => hamlet.id === pendingHamletId);
        if (found) startEditHamlet(found);
        setPendingHamletId(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hamlets, pendingHamletId]);

    const handleMapClick = (lat: number, lng: number) => {
        setHamletFormOpen(true);
        setForm((prev) => ({ ...prev, latitude: lat.toFixed(7), longitude: lng.toFixed(7) }));
        setFormErrors((prev) => {
            if (!prev.latitude && !prev.longitude) return prev;
            const next = { ...prev };
            delete next.latitude;
            delete next.longitude;
            return next;
        });
        setLookupCoordinate({ lat, lng });
    };

    const handleCoordinateInput = (field: "latitude" | "longitude", value: string) => {
        setForm((prev) => ({ ...prev, [field]: value }));
        setLookupCoordinate(null);
        setReverseLookup({ status: "idle", result: null });
    };

    const draftCoordinate = parseCoordPair(form.latitude, form.longitude);

    const boundaryGeometry = useMemo<BoundaryGeometry | null>(() => {
        if (!hierarchy || hierarchy.level !== "village") return null;
        const geometry = hierarchy.geojson?.features?.[0]?.geometry;
        return (geometry as BoundaryGeometry | undefined) ?? null;
    }, [hierarchy]);

    const draftOutsideBoundary = useMemo(() => {
        if (!boundaryGeometry || !draftCoordinate) return null;
        return !isPointInGeometry(draftCoordinate.lat, draftCoordinate.lng, boundaryGeometry);
    }, [boundaryGeometry, draftCoordinate?.lat, draftCoordinate?.lng]);

    const submitHamlet = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!hierarchy || hierarchy.level !== "village") return;

        setSavingHamlet(true);
        setFormErrors({});
        setFeedback(null);

        const hasLat = form.latitude.trim() !== "";
        const hasLng = form.longitude.trim() !== "";
        if (hasLat !== hasLng) {
            setFormErrors({
                latitude: "Isi pasangan latitude dan longitude, atau kosongkan keduanya.",
            });
            setSavingHamlet(false);
            return;
        }
        if (hasLat && hasLng && draftOutsideBoundary === true) {
            setFormErrors({
                latitude:
                    "Titik marker berada di luar batas administratif desa menurut BIG. Geser pin ke dalam area pada peta.",
            });
            setSavingHamlet(false);
            return;
        }

        const byLevel = Object.fromEntries(hierarchy.breadcrumb.map((crumb) => [crumb.level, crumb.code]));

        const payload = {
            province_code: byLevel.province || undefined,
            regency_code: byLevel.regency || undefined,
            district_code: byLevel.district || undefined,
            village_code: hierarchy.code,
            name: form.name.trim(),
            status: form.status === "inherit" ? null : form.status,
            latitude: hasLat ? Number(form.latitude) : null,
            longitude: hasLng ? Number(form.longitude) : null,
            notes: form.notes.trim() || null,
            is_active: form.is_active,
        };

        try {
            const response = editingHamlet
                ? (
                      await axios.put(route("admin.coverages.hamlets.update", editingHamlet.id), payload, {
                          headers: { Accept: "application/json" },
                      })
                  ).data
                : (
                      await axios.post(route("admin.coverages.hamlets.store"), payload, {
                          headers: { Accept: "application/json" },
                      })
                  ).data;

            setHamlets(response.hamlets ?? []);
            setHamletSummary(response.summary ?? null);
            setFeedback({
                type: "success",
                text: response.message || "Data dusun berhasil disimpan.",
            });
            const savedId = response.hamlet?.id ?? null;
            setEditingHamlet(null);
            setHamletFormOpen(false);
            setForm(EMPTY_HAMLET_FORM);
            setSelectedHamletId(savedId);
            setFocusedHamletId(savedId);
            resetReverseLookup();
            setRefreshToken((token) => token + 1);
        } catch (err: any) {
            const rawErrors = err?.response?.data?.errors;
            if (err?.response?.status === 422 && rawErrors) {
                const mapped: Record<string, string> = {};
                Object.entries(rawErrors as Record<string, string[]>).forEach(([key, messages]) => {
                    if (Array.isArray(messages) && messages[0]) mapped[key] = messages[0];
                });
                setFormErrors(mapped);
            } else {
                setFeedback({
                    type: "error",
                    text: err?.response?.data?.message || "Gagal menyimpan data dusun. Silakan coba lagi.",
                });
            }
        } finally {
            setSavingHamlet(false);
        }
    };

    const toggleHamletStatus = async (hamlet: HamletItem) => {
        if (!hierarchy || hierarchy.level !== "village") return;
        setBusyHamletId(hamlet.id);
        setFeedback(null);

        try {
            const nextStatus: HamletStatus = hamlet.is_reachable ? "not_reachable" : "reachable";
            const response = (
                await axios.patch(
                    route("admin.coverages.hamlets.toggle-status", hamlet.id),
                    { village_code: hierarchy.code, status: nextStatus },
                    { headers: { Accept: "application/json" } }
                )
            ).data;
            setHamlets(response.hamlets ?? []);
            setHamletSummary(response.summary ?? null);
            if (editingHamlet?.id === hamlet.id) {
                setEditingHamlet(response.hamlet ?? null);
                setForm((prev) => ({ ...prev, status: nextStatus }));
            }
            setFeedback({ type: "success", text: `Status "${hamlet.name}" diperbarui.` });
            setRefreshToken((token) => token + 1);
        } catch {
            setFeedback({ type: "error", text: "Gagal mengubah status jangkauan dusun." });
        } finally {
            setBusyHamletId(null);
        }
    };

    const deleteHamlet = async (hamlet: HamletItem) => {
        if (!hierarchy || hierarchy.level !== "village") return;
        setBusyHamletId(hamlet.id);
        setFeedback(null);

        try {
            const response = (
                await axios.delete(route("admin.coverages.hamlets.destroy", hamlet.id), {
                    data: { village_code: hierarchy.code },
                    headers: { Accept: "application/json" },
                })
            ).data;
            setHamlets(response.hamlets ?? []);
            setHamletSummary(response.summary ?? null);
            if (editingHamlet?.id === hamlet.id) cancelEditHamlet();
            if (selectedHamletId === hamlet.id) setSelectedHamletId(null);
            setConfirmDeleteId(null);
            setFeedback({ type: "success", text: response.message || "Dusun berhasil dihapus." });
            setRefreshToken((token) => token + 1);
        } catch {
            setFeedback({ type: "error", text: "Gagal menghapus data dusun." });
        } finally {
            setBusyHamletId(null);
        }
    };

    /* ---------------------------------------------------------------- */
    /* Cakupan layanan desa terpilih                                    */
    /* ---------------------------------------------------------------- */

    const villageContext = useMemo(() => {
        if (!hierarchy || hierarchy.level !== "village") return null;
        const byLevel = Object.fromEntries(hierarchy.breadcrumb.map((crumb) => [crumb.level, crumb.code]));
        return {
            province_code: byLevel.province ?? "",
            regency_code: byLevel.regency ?? "",
            district_code: byLevel.district ?? "",
            village_code: hierarchy.code,
            name: hierarchy.region.name,
        };
    }, [hierarchy]);

    useEffect(() => {
        if (editingCoverage || !villageContext) return;
        setData("province_code", villageContext.province_code);
        setData("regency_code", villageContext.regency_code);
        setData("district_code", villageContext.district_code);
        setData("village_code", villageContext.village_code);
        setData("area_name", villageContext.name);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [villageContext?.village_code]);

    const openCoverageForm = () => {
        if (coverageFormOpen && !editingCoverage) {
            setCoverageFormOpen(false);
            return;
        }
        setEditingCoverage(null);
        reset();
        if (villageContext) {
            setData("province_code", villageContext.province_code);
            setData("regency_code", villageContext.regency_code);
            setData("district_code", villageContext.district_code);
            setData("village_code", villageContext.village_code);
            setData("area_name", villageContext.name);
        }
        setCoverageFormOpen(true);
    };

    const openEditCoverage = (item: CoverageItem) => {
        setEditingCoverage(item);
        setCoverageFormOpen(true);
        setData({
            area_name: item.area_name,
            province_code: item.province_code || "",
            regency_code: item.regency_code || "",
            district_code: item.district_code || "",
            village_code: item.village_code || "",
            service_id: item.service_id || "",
            service_name: item.service_name || "",
            status: item.status,
            notes: item.notes || "",
            is_active: item.is_active,
        });
    };

    const cancelEditCoverage = () => {
        setEditingCoverage(null);
        setCoverageFormOpen(false);
        reset();
        if (villageContext) {
            setData("province_code", villageContext.province_code);
            setData("regency_code", villageContext.regency_code);
            setData("district_code", villageContext.district_code);
            setData("village_code", villageContext.village_code);
            setData("area_name", villageContext.name);
        }
    };

    const submitCoverage = (event: React.FormEvent) => {
        event.preventDefault();
        if (editingCoverage) {
            put(route("admin.coverages.update", editingCoverage.id), {
                preserveScroll: true,
                onSuccess: () => {
                    setEditingCoverage(null);
                    setCoverageFormOpen(false);
                    reset();
                },
            });
        } else {
            post(route("admin.coverages.store"), {
                preserveScroll: true,
                onSuccess: () => {
                    setCoverageFormOpen(false);
                    reset();
                },
            });
        }
    };

    const selectHamlet = (hamlet: HamletItem) => {
        setSelectedHamletId(hamlet.id);
        if (hamlet.has_coordinates) setFocusedHamletId(hamlet.id);
    };

    const clearTarget = () => {
        setTarget(null);
        setQuery("");
        setResetViewKey((key) => key + 1);
    };

    const targetLabel = target ? LEVEL_LABEL[target.level] : "Wilayah";

    return (
        <AdminLayout title="Cakupan Wilayah">
            <Head title="Cakupan Wilayah | NDS Admin" />

            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-xl font-semibold text-navy sm:text-2xl">Cakupan Wilayah Layanan</h1>
                    <p className="mt-1 max-w-2xl text-xs leading-relaxed text-body-text sm:text-sm">
                        Pilih wilayah lewat pencarian atau klik area pada peta. Status jangkauan, dusun, dan
                        cakupan layanan muncul untuk wilayah yang sedang dibuka.
                    </p>
                </div>

                {target && (
                    <button
                        type="button"
                        onClick={clearTarget}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 py-2 text-xs font-semibold text-body-text transition-colors hover:bg-[#F6F8FC] hover:text-navy"
                    >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        Kosongkan pilihan
                    </button>
                )}
            </div>

            {feedback && (
                <div
                    role="status"
                    className={`mb-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
                        feedback.type === "success"
                            ? "border-success-border bg-success-bg text-success-fg"
                            : "border-danger-border bg-danger-bg text-danger-fg"
                    }`}
                >
                    <span>{feedback.text}</span>
                    <button
                        type="button"
                        onClick={() => setFeedback(null)}
                        aria-label="Tutup pesan"
                        className="cursor-pointer rounded p-1 hover:bg-black/5"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            )}

            <div
                className={
                    target
                        ? "grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start"
                        : "grid gap-4"
                }
            >
                {/* Peta: fokus utama halaman */}
                <div className="relative isolate z-0 h-[62svh] min-h-[420px] overflow-hidden rounded-xl border border-border-soft bg-[#F6F8FC] xl:h-[calc(100vh-13rem)] xl:min-h-[560px]">
                    <CoverageHierarchyMap
                        data={hierarchy}
                        className="h-full w-full"
                        pendingCoordinate={hamletFormOpen && hierarchy?.level === "village" ? draftCoordinate : null}
                        pendingOutsideBoundary={draftOutsideBoundary}
                        onMapClick={handleMapClick}
                        onDrillDown={(next) => setTarget(next)}
                        onSelectHamlet={(hamletId) => {
                            const found = hamlets.find((hamlet) => hamlet.id === hamletId);
                            if (found) startEditHamlet(found);
                        }}
                        focusedHamletId={focusedHamletId}
                        selectedHamletId={selectedHamletId}
                        fallbackCenter={mapFallbackCenter}
                        resetViewKey={resetViewKey}
                    />

                    {/* Pencarian wilayah tunggal di atas peta */}
                    <div className="absolute inset-x-3 top-3 right-3 z-[900] sm:right-auto sm:w-[360px]">
                        <div className="relative">
                            <label htmlFor="region-search" className="sr-only">
                                Cari wilayah
                            </label>
                            <Search
                                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate"
                                aria-hidden="true"
                            />
                            <input
                                id="region-search"
                                type="search"
                                autoComplete="off"
                                placeholder="Cari provinsi, kecamatan, desa, atau dusun"
                                value={query}
                                onChange={(event) => {
                                    setQuery(event.target.value);
                                    setSearchOpen(true);
                                }}
                                onFocus={() => setSearchOpen(true)}
                                onBlur={() => window.setTimeout(() => setSearchOpen(false), 150)}
                                aria-expanded={searchOpen}
                                aria-controls="region-search-results"
                                className="input h-11 bg-white pl-9 pr-9 text-sm shadow-subtle"
                            />
                            {searching && (
                                <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate" />
                            )}

                            {searchOpen && query.trim().length >= 2 && (
                                <div
                                    id="region-search-results"
                                    className="absolute z-[950] mt-1 max-h-80 w-full overflow-y-auto rounded-lg border border-border-soft bg-white py-1 shadow-lg"
                                >
                                    {suggestions.length === 0 ? (
                                        <p className="px-3 py-2 text-xs text-body-text">
                                            {searching ? "Mencari wilayah..." : "Wilayah tidak ditemukan."}
                                        </p>
                                    ) : (
                                        suggestions.map((suggestion, index) => {
                                            const hierarchy = suggestionHierarchy(suggestion);

                                            return (
                                                <button
                                                    key={`${suggestion.level}:${suggestion.code}:${suggestion.hamlet_id ?? index}`}
                                                    type="button"
                                                    title={
                                                        hierarchy
                                                            ? `${suggestion.label} · ${hierarchy}`
                                                            : suggestion.label
                                                    }
                                                    onMouseDown={(event) => event.preventDefault()}
                                                    onClick={() => chooseSuggestion(suggestion)}
                                                    className="flex w-full cursor-pointer flex-col items-start gap-0.5 px-3 py-2 text-left transition-colors hover:bg-[#F6F8FC]"
                                                >
                                                    <span className="flex w-full min-w-0 items-baseline gap-2">
                                                        <span className="truncate text-xs font-semibold text-navy">
                                                            {suggestion.label}
                                                        </span>
                                                        <span className="shrink-0 text-[10px] font-medium text-slate">
                                                            {suggestion.level
                                                                ? LEVEL_LABEL[suggestion.level]
                                                                : "Area"}
                                                        </span>
                                                    </span>
                                                    <span className="block w-full truncate text-[11px] leading-snug text-body-text">
                                                        {hierarchy || "Indonesia"}
                                                    </span>
                                                </button>
                                            );
                                        })
                                    )}
                                </div>
                            )}
                        </div>

                        {target && (
                            <p className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-border-soft bg-white/95 px-2 py-1 text-[11px] font-medium text-body-text shadow-subtle">
                                <MapPin className="h-3 w-3 text-slate" aria-hidden="true" />
                                <span className="text-navy">{targetLabel}</span>
                                <span className="tabular-nums text-slate">{target.code}</span>
                            </p>
                        )}
                    </div>

                    {/* Legenda status */}
                    {hierarchy && (
                        <div className="pointer-events-none absolute right-3 top-3 z-[500] hidden rounded-lg border border-border-soft bg-white/95 px-3 py-2 text-[10px] text-body-text shadow-subtle sm:block">
                            <div className="flex flex-wrap gap-x-3 gap-y-1">
                                <span className="inline-flex items-center gap-1">
                                    <i className="h-2 w-2 rounded-full bg-[#22C55E]" /> Terjangkau
                                </span>
                                <span className="inline-flex items-center gap-1">
                                    <i className="h-2 w-2 rounded-full bg-[#EF4444]" /> Belum
                                </span>
                                <span className="inline-flex items-center gap-1">
                                    <i className="h-2 w-2 rounded-full bg-[#F59E0B]" /> Sebagian
                                </span>
                                <span className="inline-flex items-center gap-1">
                                    <i className="h-2 w-2 rounded-full bg-[#94A3B8]" /> Belum diatur
                                </span>
                            </div>
                            <p className="mt-1 text-[9px] text-slate">Batas: BIG · © OpenStreetMap</p>
                        </div>
                    )}

                    {/* Breadcrumb wilayah */}
                    {hierarchy && (
                        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[500] flex justify-start">
                            <nav
                                aria-label="Breadcrumb wilayah"
                                className="pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-border-soft bg-white/95 px-2 py-1.5 text-[11px] text-body-text shadow-subtle"
                            >
                                {hierarchy.breadcrumb.map((crumb, index) => (
                                    <span
                                        key={`${crumb.level}:${crumb.code}`}
                                        className="inline-flex shrink-0 items-center gap-0.5"
                                    >
                                        {index > 0 && (
                                            <ChevronRight className="h-3 w-3 text-slate" aria-hidden="true" />
                                        )}
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setTarget({ level: crumb.level, code: crumb.code })
                                            }
                                            className={`cursor-pointer rounded px-1 py-0.5 transition-colors hover:bg-[#F6F8FC] ${
                                                index === hierarchy.breadcrumb.length - 1
                                                    ? "font-semibold text-navy"
                                                    : ""
                                            }`}
                                        >
                                            {crumb.name}
                                        </button>
                                    </span>
                                ))}
                            </nav>
                        </div>
                    )}

                    {hierarchyLoading && (
                        <div className="pointer-events-none absolute left-1/2 top-16 z-[500] -translate-x-1/2 rounded-full border border-border-soft bg-white/95 px-3 py-1 text-[11px] font-medium text-body-text shadow-subtle">
                            Memuat wilayah...
                        </div>
                    )}

                    {/* Keadaan awal sebelum wilayah dipilih */}
                    {!target && (
                        <div className="pointer-events-none absolute inset-0 z-[400] flex items-center justify-center p-6">
                            <div className="pointer-events-auto max-w-sm rounded-xl border border-border-soft bg-white/95 p-5 text-center shadow-subtle">
                                <MapPin className="mx-auto h-5 w-5 text-slate" aria-hidden="true" />
                                <p className="mt-2 text-sm font-semibold text-navy">Pilih wilayah</p>
                                <p className="mt-1 text-xs leading-relaxed text-body-text">
                                    Cari wilayah di atas atau klik area pada peta. Pengaturan muncul setelah
                                    wilayah dibuka.
                                </p>
                            </div>
                        </div>
                    )}

                    {hierarchyError && (
                        <div className="absolute inset-x-3 bottom-14 z-[500] rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg shadow-subtle">
                            {hierarchyError}
                            <button
                                type="button"
                                onClick={() => setRefreshToken((token) => token + 1)}
                                className="ml-2 cursor-pointer font-semibold underline underline-offset-2"
                            >
                                Coba lagi
                            </button>
                        </div>
                    )}
                </div>

                {/* Panel kontekstual wilayah terpilih */}
                {target && (
                    <aside className="xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto">
                        <div className="rounded-xl border border-border-soft bg-white shadow-subtle">
                            {!hierarchy ? (
                                <div className="flex items-center gap-2 px-4 py-5 text-xs text-body-text">
                                    <Loader2 className="h-4 w-4 animate-spin text-tech-blue" aria-hidden="true" />
                                    Memuat pengaturan wilayah...
                                </div>
                            ) : (
                                <>
                                    <header className="px-4 py-4">
                                        <p className="text-[11px] font-medium text-slate">
                                            {LEVEL_LABEL[hierarchy.level]}
                                            <span className="ml-1.5 tabular-nums">{hierarchy.code}</span>
                                        </p>
                                        <div className="mt-0.5 flex items-start justify-between gap-2">
                                            <h2 className="text-base font-semibold leading-snug text-navy">
                                                {hierarchy.region.name}
                                            </h2>
                                            <span
                                                className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${TONE_BADGE[hierarchy.status_meta.tone]}`}
                                            >
                                                {hierarchy.status_meta.label}
                                            </span>
                                        </div>
                                    </header>

                                    {/* Status jangkauan wilayah */}
                                    <section className="border-t border-border-soft px-4 py-4">
                                        <div className="flex items-center justify-between gap-2">
                                            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-navy">
                                                <ShieldCheck className="h-3.5 w-3.5 text-slate" aria-hidden="true" />
                                                Status jangkauan
                                            </h3>
                                            <span className="text-[10px] text-slate">
                                                {hierarchy.policy.inherited ? "Diwarisi dari induk" : "Pengaturan langsung"}
                                            </span>
                                        </div>

                                        <div
                                            className="mt-2 grid grid-cols-3 gap-1.5"
                                            role="group"
                                            aria-label="Pilih status jangkauan"
                                        >
                                            {STATUS_OPTIONS.map((option) => {
                                                const active = draftStatus === option.value;
                                                return (
                                                    <button
                                                        key={option.label}
                                                        type="button"
                                                        disabled={savingPolicy}
                                                        aria-pressed={active}
                                                        onClick={() => {
                                                            setDraftStatus(option.value);
                                                            setPolicyMessage(null);
                                                        }}
                                                        className={`cursor-pointer rounded-lg border px-2 py-2 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                                                            active
                                                                ? option.activeClass
                                                                : "border-border-soft bg-white text-body-text hover:bg-[#F6F8FC]"
                                                        }`}
                                                    >
                                                        {option.label}
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        <textarea
                                            value={draftNotes}
                                            onChange={(event) => setDraftNotes(event.target.value)}
                                            rows={2}
                                            maxLength={500}
                                            placeholder="Catatan status (opsional)"
                                            className="input mt-2 resize-none text-xs"
                                        />

                                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                            <button
                                                type="button"
                                                disabled={savingPolicy}
                                                onClick={() => void savePolicy()}
                                                className="btn-primary min-h-9 px-3 py-1.5 text-xs"
                                            >
                                                {savingPolicy ? (
                                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                                ) : (
                                                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                                )}
                                                Simpan status
                                            </button>
                                            {policyMessage && (
                                                <span className="text-[11px] text-success-fg">{policyMessage}</span>
                                            )}
                                        </div>

                                        {!hierarchy.boundary.available && (
                                            <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-warning-border bg-warning-bg px-2.5 py-2 text-[10px] leading-relaxed text-warning-fg">
                                                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                                                <span>{hierarchy.boundary.message}</span>
                                            </p>
                                        )}
                                    </section>

                                    {/* Pengelolaan dusun: hanya untuk desa */}
                                    {hierarchy.level === "village" && (
                                        <section className="border-t border-border-soft px-4 py-4">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <h3 className="text-xs font-semibold text-navy">Dusun</h3>
                                                    <span className="text-[10px] tabular-nums text-slate">
                                                        {loadingHamlets ? "..." : hamlets.length}
                                                    </span>
                                                    {hamletSummary && (
                                                        <span
                                                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${overallBadgeClass(hamletSummary.overall_status)}`}
                                                        >
                                                            {hamletSummary.overall_label}
                                                        </span>
                                                    )}
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={startAddHamlet}
                                                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border-soft bg-white px-2.5 py-1.5 text-[11px] font-semibold text-navy transition-colors hover:bg-[#F6F8FC]"
                                                >
                                                    <Plus className="h-3 w-3" aria-hidden="true" />
                                                    {hamletFormOpen && !editingHamlet ? "Tutup" : "Tambah"}
                                                </button>
                                            </div>

                                            {loadingHamlets ? (
                                                <p className="mt-2 flex items-center gap-1.5 text-[11px] text-body-text">
                                                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                                    Memuat dusun...
                                                </p>
                                            ) : hamlets.length === 0 ? (
                                                <p className="mt-2 text-[11px] leading-relaxed text-body-text">
                                                    Belum ada dusun. Klik peta untuk menaruh titik, lalu isi namanya.
                                                </p>
                                            ) : (
                                                <ul className="mt-2 max-h-64 divide-y divide-border-soft overflow-y-auto rounded-lg border border-border-soft">
                                                    {hamlets.map((hamlet) => {
                                                        const active = selectedHamletId === hamlet.id;
                                                        const busy = busyHamletId === hamlet.id;
                                                        return (
                                                            <li
                                                                key={hamlet.id}
                                                                className={`flex items-center gap-1.5 px-2 py-1.5 ${
                                                                    active ? "bg-[#F6F8FC]" : ""
                                                                }`}
                                                            >
                                                                <button
                                                                    type="button"
                                                                    onClick={() => selectHamlet(hamlet)}
                                                                    className={`min-w-0 flex-1 text-left ${
                                                                        hamlet.has_coordinates
                                                                            ? "cursor-pointer"
                                                                            : "cursor-default"
                                                                    }`}
                                                                >
                                                                    <span className="block truncate text-xs font-semibold text-navy">
                                                                        {hamlet.name}
                                                                    </span>
                                                                    <span className="block truncate text-[10px] tabular-nums text-slate">
                                                                        {hamlet.has_coordinates &&
                                                                        hamlet.latitude !== null &&
                                                                        hamlet.longitude !== null
                                                                            ? `${hamlet.latitude.toFixed(5)}, ${hamlet.longitude.toFixed(5)}`
                                                                            : "Tanpa koordinat"}
                                                                        {!hamlet.is_active ? " · nonaktif" : ""}
                                                                    </span>
                                                                </button>

                                                                <button
                                                                    type="button"
                                                                    disabled={busy}
                                                                    onClick={() => void toggleHamletStatus(hamlet)}
                                                                    title="Ubah status jangkauan dusun"
                                                                    className={`shrink-0 cursor-pointer rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors disabled:opacity-60 ${
                                                                        hamlet.is_reachable
                                                                            ? "border-success-border bg-success-bg text-success-fg"
                                                                            : "border-danger-border bg-danger-bg text-danger-fg"
                                                                    }`}
                                                                >
                                                                    {hamlet.is_reachable ? "Terjangkau" : "Belum"}
                                                                </button>

                                                                <button
                                                                    type="button"
                                                                    onClick={() => startEditHamlet(hamlet)}
                                                                    aria-label={`Edit dusun ${hamlet.name}`}
                                                                    className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border-soft text-body-text transition-colors hover:bg-white hover:text-navy"
                                                                >
                                                                    <Pencil className="h-3 w-3" aria-hidden="true" />
                                                                </button>

                                                                {confirmDeleteId === hamlet.id ? (
                                                                    <span className="flex shrink-0 items-center gap-1">
                                                                        <button
                                                                            type="button"
                                                                            disabled={busy}
                                                                            onClick={() => void deleteHamlet(hamlet)}
                                                                            className="cursor-pointer rounded-md bg-crimson px-1.5 py-0.5 text-[10px] font-semibold text-white disabled:opacity-60"
                                                                        >
                                                                            Hapus
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setConfirmDeleteId(null)}
                                                                            aria-label="Batal hapus dusun"
                                                                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-body-text hover:text-navy"
                                                                        >
                                                                            <X className="h-3 w-3" aria-hidden="true" />
                                                                        </button>
                                                                    </span>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setConfirmDeleteId(hamlet.id)}
                                                                        aria-label={`Hapus dusun ${hamlet.name}`}
                                                                        className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border-soft text-body-text transition-colors hover:border-danger-border hover:text-danger-fg"
                                                                    >
                                                                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                                                                    </button>
                                                                )}
                                                            </li>
                                                        );
                                                    })}
                                                </ul>
                                            )}

                                            {hamletFormOpen && (
                                                <form
                                                    onSubmit={submitHamlet}
                                                    className="mt-3 space-y-3 rounded-lg border border-border-soft bg-[#F9FBFE] p-3"
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <h4 className="text-xs font-semibold text-navy">
                                                            {editingHamlet
                                                                ? `Edit dusun: ${editingHamlet.name}`
                                                                : "Dusun baru"}
                                                        </h4>
                                                        <button
                                                            type="button"
                                                            onClick={cancelEditHamlet}
                                                            className="cursor-pointer text-[11px] font-medium text-body-text hover:text-navy"
                                                        >
                                                            Batal
                                                        </button>
                                                    </div>

                                                    <div>
                                                        <label htmlFor="hamlet-name" className="label text-xs">
                                                            Nama dusun
                                                        </label>
                                                        <input
                                                            id="hamlet-name"
                                                            type="text"
                                                            required
                                                            placeholder="Contoh: Dusun I"
                                                            value={form.name}
                                                            onChange={(event) =>
                                                                setForm((prev) => ({ ...prev, name: event.target.value }))
                                                            }
                                                            className="input text-xs"
                                                        />
                                                        {formErrors.name && <p className="form-error">{formErrors.name}</p>}

                                                        {reverseLookup.status === "detected" && reverseLookup.result?.name && (
                                                            <p className="mt-1 text-[10px] leading-relaxed text-body-text">
                                                                Nama dari OpenStreetMap
                                                                {reverseLookup.result.matchLabel
                                                                    ? ` (${reverseLookup.result.matchLabel})`
                                                                    : ""}
                                                                . Periksa kembali.
                                                            </p>
                                                        )}
                                                        {reverseLookup.status === "suggestion" &&
                                                            reverseLookup.result?.suggestion && (
                                                                <p className="mt-1 text-[10px] leading-relaxed text-body-text">
                                                                    Saran area:{" "}
                                                                    {reverseLookup.result.suggestionContext ??
                                                                        reverseLookup.result.suggestion}
                                                                    {" · "}
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            autoFilledNameRef.current = null;
                                                                            setForm((prev) => ({
                                                                                ...prev,
                                                                                name: reverseLookup.result?.suggestion ?? "",
                                                                            }));
                                                                        }}
                                                                        className="cursor-pointer font-semibold text-tech-blue underline underline-offset-2"
                                                                    >
                                                                        pakai nama ini
                                                                    </button>
                                                                </p>
                                                            )}
                                                        {reverseLookup.status === "empty" && (
                                                            <p className="mt-1 text-[10px] text-body-text">
                                                                {reverseLookup.result?.message ||
                                                                    "Nama wilayah tidak ditemukan. Isi manual."}
                                                            </p>
                                                        )}
                                                        {reverseLookup.status === "loading" && (
                                                            <p className="mt-1 flex items-center gap-1 text-[10px] text-body-text">
                                                                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                                                Mencari nama wilayah...
                                                            </p>
                                                        )}
                                                        {(reverseLookup.status === "error" ||
                                                            reverseLookup.status === "throttled") && (
                                                            <p className="mt-1 text-[10px] text-crimson">
                                                                {reverseLookup.status === "throttled"
                                                                    ? reverseLookup.result?.message ||
                                                                      "Pencarian nama dibatasi sementara."
                                                                    : "Pencarian nama gagal. Isi nama manual."}
                                                            </p>
                                                        )}
                                                    </div>

                                                    <div>
                                                        <label htmlFor="hamlet-status" className="label text-xs">
                                                            Status jangkauan
                                                        </label>
                                                        <select
                                                            id="hamlet-status"
                                                            value={form.status}
                                                            onChange={(event) =>
                                                                setForm((prev) => ({
                                                                    ...prev,
                                                                    status: event.target.value as HamletFormState["status"],
                                                                }))
                                                            }
                                                            className="input text-xs"
                                                        >
                                                            <option value="reachable">Terjangkau</option>
                                                            <option value="not_reachable">Belum terjangkau</option>
                                                            <option value="inherit">Ikuti status desa</option>
                                                        </select>
                                                        {formErrors.status && (
                                                            <p className="form-error">{formErrors.status}</p>
                                                        )}
                                                    </div>

                                                    <div>
                                                        <div className="mb-1 flex items-center justify-between gap-2">
                                                            <span className="text-xs font-semibold text-navy">
                                                                Koordinat marker
                                                            </span>
                                                            {(form.latitude || form.longitude) && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setForm((prev) => ({
                                                                            ...prev,
                                                                            latitude: "",
                                                                            longitude: "",
                                                                        }));
                                                                        resetReverseLookup();
                                                                    }}
                                                                    className="cursor-pointer text-[10px] font-medium text-body-text hover:text-danger-fg"
                                                                >
                                                                    Kosongkan
                                                                </button>
                                                            )}
                                                        </div>
                                                        <div className="grid grid-cols-2 gap-2">
                                                            <div>
                                                                <label htmlFor="hamlet-lat" className="sr-only">
                                                                    Latitude
                                                                </label>
                                                                <input
                                                                    id="hamlet-lat"
                                                                    type="text"
                                                                    inputMode="decimal"
                                                                    placeholder="Latitude"
                                                                    value={form.latitude}
                                                                    onChange={(event) =>
                                                                        handleCoordinateInput("latitude", event.target.value)
                                                                    }
                                                                    className="input text-xs tabular-nums"
                                                                />
                                                            </div>
                                                            <div>
                                                                <label htmlFor="hamlet-lng" className="sr-only">
                                                                    Longitude
                                                                </label>
                                                                <input
                                                                    id="hamlet-lng"
                                                                    type="text"
                                                                    inputMode="decimal"
                                                                    placeholder="Longitude"
                                                                    value={form.longitude}
                                                                    onChange={(event) =>
                                                                        handleCoordinateInput("longitude", event.target.value)
                                                                    }
                                                                    className="input text-xs tabular-nums"
                                                                />
                                                            </div>
                                                        </div>
                                                        {(formErrors.latitude || formErrors.longitude) && (
                                                            <p className="form-error">
                                                                {formErrors.latitude || formErrors.longitude}
                                                            </p>
                                                        )}
                                                        {draftOutsideBoundary === true && (
                                                            <p className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-warning-border bg-warning-bg px-2.5 py-1.5 text-[10px] leading-relaxed text-warning-fg">
                                                                <AlertTriangle
                                                                    className="mt-0.5 h-3 w-3 shrink-0"
                                                                    aria-hidden="true"
                                                                />
                                                                <span>
                                                                    Titik berada di luar batas desa menurut BIG. Geser pin
                                                                    ke dalam area.
                                                                </span>
                                                            </p>
                                                        )}
                                                        <p className="mt-1 text-[10px] text-body-text">
                                                            {hierarchy.boundary.available
                                                                ? "Klik peta untuk menaruh pin di dalam batas desa."
                                                                : "Batas desa belum tersedia. Isi koordinat manual bila perlu."}
                                                        </p>
                                                    </div>

                                                    <div>
                                                        <label htmlFor="hamlet-notes" className="label text-xs">
                                                            Catatan (opsional)
                                                        </label>
                                                        <textarea
                                                            id="hamlet-notes"
                                                            rows={2}
                                                            placeholder="Patokan lokasi atau catatan jaringan"
                                                            value={form.notes}
                                                            onChange={(event) =>
                                                                setForm((prev) => ({ ...prev, notes: event.target.value }))
                                                            }
                                                            className="input resize-none text-xs"
                                                        />
                                                    </div>

                                                    <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-navy">
                                                        <input
                                                            type="checkbox"
                                                            checked={form.is_active}
                                                            onChange={(event) =>
                                                                setForm((prev) => ({
                                                                    ...prev,
                                                                    is_active: event.target.checked,
                                                                }))
                                                            }
                                                            className="h-3.5 w-3.5 rounded text-tech-blue"
                                                        />
                                                        Tampil di Cek Jangkauan publik
                                                    </label>

                                                    <button
                                                        type="submit"
                                                        disabled={savingHamlet || !form.name.trim()}
                                                        className="btn-primary min-h-9 w-full justify-center py-1.5 text-xs"
                                                    >
                                                        {savingHamlet ? (
                                                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                                        ) : editingHamlet ? (
                                                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                                        ) : (
                                                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                                        )}
                                                        {editingHamlet ? "Simpan dusun" : "Tambah dusun"}
                                                    </button>
                                                </form>
                                            )}
                                        </section>
                                    )}

                                    {/* Cakupan layanan: hanya untuk desa */}
                                    {hierarchy.level === "village" && (
                                        <section className="border-t border-border-soft px-4 py-4">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-navy">
                                                        <Layers className="h-3.5 w-3.5 text-slate" aria-hidden="true" />
                                                        Cakupan layanan
                                                    </h3>
                                                    <span className="text-[10px] tabular-nums text-slate">
                                                        {loadingCoverages ? "..." : villageCoverages.length}
                                                    </span>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={openCoverageForm}
                                                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border-soft bg-white px-2.5 py-1.5 text-[11px] font-semibold text-navy transition-colors hover:bg-[#F6F8FC]"
                                                >
                                                    <Plus className="h-3 w-3" aria-hidden="true" />
                                                    {coverageFormOpen && !editingCoverage ? "Tutup" : "Tambah"}
                                                </button>
                                            </div>

                                            {loadingCoverages ? (
                                                <p className="mt-2 flex items-center gap-1.5 text-[11px] text-body-text">
                                                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                                    Memuat cakupan layanan...
                                                </p>
                                            ) : villageCoverages.length === 0 ? (
                                                <p className="mt-2 text-[11px] leading-relaxed text-body-text">
                                                    Belum ada cakupan layanan untuk desa ini.
                                                </p>
                                            ) : (
                                                <ul className="mt-2 divide-y divide-border-soft rounded-lg border border-border-soft">
                                                    {villageCoverages.map((item) => {
                                                        const meta = COVERAGE_STATUS[item.status];
                                                        return (
                                                            <li key={item.id} className="px-2.5 py-2">
                                                                <div className="flex items-start justify-between gap-2">
                                                                    <div className="min-w-0">
                                                                        <p className="truncate text-xs font-semibold text-navy">
                                                                            {item.area_name}
                                                                        </p>
                                                                        <p className="truncate text-[10px] text-slate">
                                                                            {item.service?.name ||
                                                                                item.service_name ||
                                                                                "Semua layanan"}
                                                                            {!item.is_active ? " · nonaktif" : ""}
                                                                        </p>
                                                                    </div>
                                                                    <span
                                                                        className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badge}`}
                                                                    >
                                                                        {meta.label}
                                                                    </span>
                                                                </div>
                                                                <div className="mt-1.5 flex items-center justify-end gap-1.5">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => openEditCoverage(item)}
                                                                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border-soft bg-white px-2 py-1 text-[11px] font-semibold text-navy transition-colors hover:bg-[#F6F8FC]"
                                                                    >
                                                                        <Pencil className="h-3 w-3" aria-hidden="true" />
                                                                        Edit
                                                                    </button>
                                                                    <DeleteButton
                                                                        action={route(
                                                                            "admin.coverages.destroy",
                                                                            item.id
                                                                        )}
                                                                        label={`cakupan wilayah "${item.area_name}"`}
                                                                    />
                                                                </div>
                                                            </li>
                                                        );
                                                    })}
                                                </ul>
                                            )}

                                            {coverageFormOpen && (
                                                <form
                                                    onSubmit={submitCoverage}
                                                    className="mt-3 space-y-3 rounded-lg border border-border-soft bg-[#F9FBFE] p-3"
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <h4 className="text-xs font-semibold text-navy">
                                                            {editingCoverage ? "Edit cakupan" : "Cakupan baru"}
                                                        </h4>
                                                        <button
                                                            type="button"
                                                            onClick={cancelEditCoverage}
                                                            className="cursor-pointer text-[11px] font-medium text-body-text hover:text-navy"
                                                        >
                                                            Batal
                                                        </button>
                                                    </div>

                                                    <div>
                                                        <label className="label text-xs">Nama area / kawasan</label>
                                                        <input
                                                            type="text"
                                                            required
                                                            value={data.area_name}
                                                            onChange={(event) =>
                                                                setData("area_name", event.target.value)
                                                            }
                                                            className="input text-xs"
                                                        />
                                                        {errors.area_name && (
                                                            <p className="form-error">{errors.area_name}</p>
                                                        )}
                                                    </div>

                                                    <div>
                                                        <label className="label text-xs">Layanan terkait</label>
                                                        <select
                                                            value={data.service_id}
                                                            onChange={(event) => {
                                                                const selectedId = event.target.value;
                                                                setData("service_id", selectedId);
                                                                const found = services.find(
                                                                    (service) => String(service.id) === selectedId
                                                                );
                                                                if (found) setData("service_name", found.name);
                                                            }}
                                                            className="input text-xs"
                                                        >
                                                            <option value="">Semua layanan NDS</option>
                                                            {services.map((service) => (
                                                                <option key={service.id} value={service.id}>
                                                                    {service.name}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </div>

                                                    <div>
                                                        <label className="label text-xs">Status ketersediaan</label>
                                                        <select
                                                            value={data.status}
                                                            onChange={(event) =>
                                                                setData(
                                                                    "status",
                                                                    event.target.value as CoverageItem["status"]
                                                                )
                                                            }
                                                            className="input text-xs font-medium"
                                                        >
                                                            <option value="available">Tersedia</option>
                                                            <option value="development">Dalam pengembangan</option>
                                                            <option value="unavailable">Belum tersedia</option>
                                                        </select>
                                                        {errors.status && <p className="form-error">{errors.status}</p>}
                                                    </div>

                                                    <div>
                                                        <label className="label text-xs">Catatan teknis</label>
                                                        <textarea
                                                            rows={2}
                                                            placeholder="Catatan jaringan atau info cakupan"
                                                            value={data.notes}
                                                            onChange={(event) => setData("notes", event.target.value)}
                                                            className="input resize-none text-xs"
                                                        />
                                                    </div>

                                                    <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-navy">
                                                        <input
                                                            type="checkbox"
                                                            checked={data.is_active}
                                                            onChange={(event) =>
                                                                setData("is_active", event.target.checked)
                                                            }
                                                            className="h-3.5 w-3.5 rounded text-tech-blue"
                                                        />
                                                        Aktif di Cek Jangkauan beranda
                                                    </label>

                                                    <button
                                                        type="submit"
                                                        disabled={processing || !data.village_code}
                                                        className="btn-primary min-h-9 w-full justify-center py-1.5 text-xs"
                                                    >
                                                        {processing ? (
                                                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                                        ) : editingCoverage ? (
                                                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                                        ) : (
                                                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                                        )}
                                                        {editingCoverage ? "Simpan perubahan" : "Tambah cakupan"}
                                                    </button>
                                                </form>
                                            )}
                                        </section>
                                    )}

                                    {hierarchy.level !== "village" && (
                                        <section className="border-t border-border-soft px-4 py-4">
                                            <p className="text-[11px] leading-relaxed text-body-text">
                                                Klik wilayah pada peta untuk membuka tingkat berikutnya. Dusun dan
                                                cakupan layanan dikelola pada tingkat desa.
                                            </p>
                                        </section>
                                    )}
                                </>
                            )}
                        </div>
                    </aside>
                )}
            </div>
        </AdminLayout>
    );
}
