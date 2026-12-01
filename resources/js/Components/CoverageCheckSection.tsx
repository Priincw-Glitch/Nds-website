import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import axios from "axios";
import {
    MapPin,
    Search,
    Clock,
    AlertCircle,
    CheckCircle2,
    Wifi,
    Server,
    Video,
    Cpu,
    Loader2,
    RefreshCw,
    Send,
    X,
} from "lucide-react";import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/Components/ui/select";
import { Button } from "@/Components/ui/button";
import { waNumber } from "@/utils/waLink";
import { appBase } from "@/utils/assets";
import type { CompanySettings } from "@/types";

interface CoverageCheckSectionProps {
    settings?: CompanySettings;
    coverageServices?: string[];
}

interface CoverageResult {
    found: boolean;
    status: "available" | "development" | "unavailable" | "unverified";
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
}

// Satu baris saran lokasi dari /coverage/suggestions. `covered` berisi status
// cakupan terverifikasi bila lokasi ada di data Cakupan Wilayah Admin.
interface LocationSuggestion {
    label: string;
    code?: string | null;
    city?: string | null;
    district?: string | null;
    province?: string | null;
    covered?: "available" | "development" | "unavailable" | null;
}

// Posisi dropdown dihitung terhadap viewport, bukan terhadap search bar,
// karena dropdown dirender lewat portal di luar section.
interface DropdownPlacement {
    above: boolean;
    top: number;
    bottom: number;
    left: number;
    width: number;
    maxHeight: number;
}

const DROPDOWN_EDGE_GAP = 8;
const DROPDOWN_MAX_HEIGHT = 288;

// Ikon hanya penanda jenis layanan, dipilih dari kata kunci nama layanan yang
// dikelola Admin, supaya opsi tetap terbaca saat daftar layanan berubah.
function serviceIconFor(label: string) {
    const text = label.toLowerCase();
    if (text.includes("cctv") || text.includes("kamera")) return Video;
    if (text.includes("server")) return Server;
    if (text.includes("jaringan") || text.includes("network") || text.includes("internet") || text.includes("wifi")) return Wifi;
    return Cpu;
}

export function CoverageCheckSection({ settings, coverageServices = [] }: CoverageCheckSectionProps) {
    const serviceOptions = useMemo(() => {
        const managed = coverageServices.filter((name) => Boolean(name && name.trim()));
        return ["Semua Layanan NDS", ...managed];
    }, [coverageServices]);

    const [location, setLocation] = useState("");
    // Kode desa dari saran yang dipilih. Dikirim ke backend agar wilayah tidak
    // diidentifikasi hanya dari nama yang bisa sama di banyak kecamatan.
    const [selectedLocationCode, setSelectedLocationCode] = useState<string | null>(null);
    const [selectedService, setSelectedService] = useState(serviceOptions[0]);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<CoverageResult | null>(null);
    const [error, setError] = useState<string | null>(null);
    // Respons axios bisa datang setelah pengunjung pindah halaman; jangan
    // sentuh state komponen yang sudah lepas.
    const aliveRef = useRef(true);
    const checkRunningRef = useRef(false);
    useEffect(() => {
        aliveRef.current = true;
        return () => {
            aliveRef.current = false;
        };
    }, []);

    // Autocomplete lokasi: debounce 250ms, request lama dibatalkan lewat
    // AbortController supaya tidak menimpa hasil ketikan yang lebih baru.
    const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
    const [suggestOpen, setSuggestOpen] = useState(false);
    const [suggestLoading, setSuggestLoading] = useState(false);
    const [suggestError, setSuggestError] = useState<string | null>(null);
    const [activeIndex, setActiveIndex] = useState(-1);
    const suggestBoxRef = useRef<HTMLDivElement>(null);
    const suggestListRef = useRef<HTMLDivElement>(null);
    const suggestAbortRef = useRef<AbortController | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    // Respons yang datang setelah input kehilangan fokus tidak boleh membuka
    // dropdown lagi, misalnya saat pengunjung sudah mengklik elemen lain.
    const inputFocusedRef = useRef(false);
    // Setelah kota dipilih, `location` berubah dan effect pencarian saran akan
    // berjalan lagi. Tanpa penanda ini, dropdown terbuka kembali menutupi
    // kartu hasil yang baru saja dimuat.
    const skipSuggestFetchRef = useRef(false);

    // Dropdown tetap ter-mount sebentar setelah ditutup supaya animasi keluar
    // sempat berjalan, lalu dilepas dari DOM.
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

        if (skipSuggestFetchRef.current) {
            skipSuggestFetchRef.current = false;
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
        // Panel dibuka sejak karakter pertama supaya status memuat terlihat
        // sebagai bagian dari daftar, bukan hanya spinner di dalam input.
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
                })
                .then((response) => {
                    if (controller.signal.aborted) return;
                    setSuggestions(response.data.suggestions ?? []);
                    setActiveIndex(-1);
                    setSuggestOpen(inputFocusedRef.current);
                    setSuggestLoading(false);
                })
                .catch(() => {
                    if (controller.signal.aborted) return;
                    // Gagal mengambil saran bukan alasan menutup pencarian manual;
                    // tampilkan error di panel agar pengunjung tahu alasannya.
                    setSuggestions([]);
                    setSuggestError("Saran wilayah gagal dimuat. Periksa koneksi lalu coba lagi.");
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

    // Dropdown menutup saat klik di luar kotak pencarian, di luar dropdown, atau
    // saat menekan Escape. Dropdown berada di portal, jadi pemeriksaannya
    // mencakup dua node, bukan hanya pembungkus input.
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

    // Posisi dropdown dihitung dari kotak input: selebar search bar dan
    // tingginya dibatasi ruang yang masih terlihat. Bila ruang di bawah input
    // tidak cukup (input dekat tepi bawah, atau keyboard mobile terbuka),
    // panel dibalik ke atas input supaya tetap utuh dan bisa diklik.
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

    // Ikuti scroll halaman dan perubahan ukuran viewport/keyboard selama
    // dropdown terbuka, dengan rAF agar pengukuran tidak menumpuk.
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

    // Opsi yang digerakkan dengan panah keyboard ikut digulir ke area terlihat.
    useEffect(() => {
        if (!suggestOpen || activeIndex < 0) return;
        document
            .getElementById(`coverage-suggestion-${activeIndex}`)
            ?.scrollIntoView({ block: "nearest" });
    }, [activeIndex, suggestOpen]);

    const runCheck = async (rawLocation: string, service: string, locationCode?: string | null) => {
        const trimmed = rawLocation.trim();
        if ((!trimmed || trimmed.length < 2) && !locationCode) {
            setError("Silakan masukkan nama kota, kecamatan, desa, atau area lokasi Anda.");
            return;
        }

        if (checkRunningRef.current) return;
        checkRunningRef.current = true;

        setError(null);
        setResult(null);
        setLoading(true);

        try {
            const response = await axios.post(`${appBase()}/coverage/check`, {
                location: trimmed,
                location_code: locationCode || undefined,
                service,
            });
            if (aliveRef.current) setResult(response.data);
        } catch (err: any) {
            if (!aliveRef.current) return;
            // Gagal jaringan atau server bukan berarti lokasi tidak terverifikasi.
            // Tampilkan sebagai error supaya status cakupan tidak dikarang.
            const validationMessage =
                err?.response?.status === 422 ? err?.response?.data?.message : null;
            setError(
                validationMessage ||
                    "Pengecekan belum dapat diproses. Periksa koneksi internet Anda lalu coba lagi."
            );
        } finally {
            checkRunningRef.current = false;
            if (aliveRef.current) setLoading(false);
        }
    };

    const handleCheck = async (e: React.FormEvent) => {
        e.preventDefault();
        await runCheck(location, selectedService, selectedLocationCode);
    };

    // Memilih saran mengisi input dengan nama kota dan langsung menjalankan
    // pengecekan jangkauan untuk kota tersebut.
    const selectSuggestion = (item: LocationSuggestion) => {
        skipSuggestFetchRef.current = true;
        setSuggestOpen(false);
        setLocation(item.label);
        setSelectedLocationCode(item.code || null);
        setSuggestions([]);
        setActiveIndex(-1);
        void runCheck(item.label, selectedService, item.code);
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

    const handleReset = () => {
        setResult(null);
        setError(null);
        setLocation("");
        setSelectedLocationCode(null);
    };

    const clearLocation = () => {
        suggestAbortRef.current?.abort();
        skipSuggestFetchRef.current = true;
        setLocation("");
        setSelectedLocationCode(null);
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

    const hasWhatsApp = waNumber(settings?.contact_whatsapp || settings?.contact_phone) !== "";

    const getWhatsAppUrl = () => {
        const phone = settings?.contact_whatsapp || settings?.contact_phone || "";
        const number = waNumber(phone);

        if (number) {
            const textMessage = encodeURIComponent(
                `Halo NDS, saya ingin konsultasi ketersediaan ${selectedService} di ${location.trim()}. Mohon informasi jangkauan dan spesifikasinya.`
            );
            return `https://wa.me/${number}?text=${textMessage}`;
        }
        return route("contact");
    };

    return (
        <section id="coverage" className="relative overflow-hidden bg-navy text-white">
            <div className="container-nds py-20 lg:py-28">
                <div className="grid gap-10 lg:grid-cols-12 lg:gap-12">
                    <div className="lg:col-span-5">
                        <h2 className="gsap-reveal heading-2 text-balance text-white">
                            Cek Jangkauan Layanan
                        </h2>
                        <p className="gsap-reveal mt-4 max-w-md text-sm leading-relaxed text-white/75 sm:text-base">
                            Masukkan lokasi dan jenis layanan untuk melihat ketersediaan wilayah.
                        </p>
                    </div>

                    <div className="lg:col-span-7">
                        <form onSubmit={handleCheck} className="gsap-reveal flex flex-col gap-3">
                            {/* Search Input Lokasi + Autocomplete */}
                            <div
                                ref={suggestBoxRef}
                                className="relative flex h-12 w-full min-w-0 items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3.5 transition-colors focus-within:border-electric-light focus-within:bg-white/15 focus-within:ring-2 focus-within:ring-electric-light/30 hover:border-white/35 sm:gap-2.5 sm:px-4"
                            >
                        <Search className="h-5 w-5 shrink-0 text-electric-light" aria-hidden="true" />
                        <label htmlFor="coverage-location" className="sr-only">
                            Masukkan alamat atau nama wilayah
                        </label>
                        <input
                            id="coverage-location"
                            type="text"
                            value={location}
                            onChange={(e) => {
                                setLocation(e.target.value);
                                setSelectedLocationCode(null);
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
                            aria-activedescendant={suggestOpen && activeIndex >= 0 ? `coverage-suggestion-${activeIndex}` : undefined}
                            autoComplete="off"
                            enterKeyHint="search"
                            placeholder="Contoh: SCBD Jakarta"
                            className="w-full min-w-0 bg-transparent text-base leading-6 text-white placeholder:text-white/60 focus:outline-none sm:text-sm"
                            disabled={loading}
                        />
                        {suggestLoading && (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-electric-light" aria-hidden="true" />
                        )}
                        {location && !loading && (
                            <button
                                type="button"
                                onClick={clearLocation}
                                aria-label="Hapus lokasi"
                                className="-mr-1.5 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-light"
                            >
                                <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                        )}
                    </div>

                    {/* Dropdown saran kota dirender lewat portal ke <body>.
                        Section pembungkus memakai `overflow-hidden` dan form
                        mendapat `transform` dari animasi GSAP; keduanya membuat
                        dropdown ber-z-index tinggi tetap terpotong atau kalah
                        dari kartu hasil di bawahnya bila dirender di tempat.
                        Portal melepaskannya dari stacking context tersebut,
                        lalu posisinya dihitung dari kotak input. */}
                    {suggestMounted &&
                        suggestPlacement &&
                        createPortal(
                            <div
                                id="coverage-suggestions"
                                ref={suggestListRef}
                                role="listbox"
                                aria-label="Saran lokasi"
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
                                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-tech-blue" aria-hidden="true" />
                                            <span>Mencari wilayah...</span>
                                        </li>
                                    )}
                                    {suggestions.length === 0 && !suggestLoading && suggestError && (
                                        <li className="flex items-start gap-2 px-3 py-3 text-sm text-danger-fg" aria-live="polite">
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
                                        const subLabel = [item.city, item.district, item.province]
                                            .filter(Boolean)
                                            .join(", ");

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
                                                    className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${
                                                        isActive ? "bg-electric-light" : "hover:bg-light-gray"
                                                    }`}
                                                >
                                                    <span className="flex min-w-0 items-center gap-2.5">
                                                        <MapPin className="h-4 w-4 shrink-0 text-tech-blue" aria-hidden="true" />
                                                        <span className="min-w-0">
                                                            <span className="block truncate text-sm font-semibold text-navy">
                                                                {item.label}
                                                            </span>
                                                            {subLabel && (
                                                                <span className="block truncate text-xs text-body-text">
                                                                    {subLabel}
                                                                </span>
                                                            )}
                                                        </span>
                                                    </span>
                                                    {item.covered && (
                                                        <span
                                                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                                                                item.covered === "available"
                                                                    ? "bg-success-bg text-success-fg"
                                                                    : item.covered === "development"
                                                                      ? "bg-warning-bg text-warning-fg"
                                                                      : "bg-neutral-bg text-neutral-fg"
                                                            }`}
                                                        >
                                                            {item.covered === "available"
                                                                ? "Tersedia"
                                                                : item.covered === "development"
                                                                  ? "Pengembangan"
                                                                  : "Belum"}
                                                        </span>
                                                    )}
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>,
                            document.body
                        )}

                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                                {/* shadcn/ui Select for Services */}
                                <div className="w-full sm:w-64">
                                    <Select value={selectedService} onValueChange={(val) => setSelectedService(val)}>
                                        <SelectTrigger className="h-12 w-full select-none border-white/20 bg-white/10 text-white hover:border-white/35 hover:bg-white/15 focus:ring-electric-light">
                                            <SelectValue placeholder="Pilih Jenis Layanan" />
                                        </SelectTrigger>
                                        {/* Panel mengikuti lebar konten, perilaku kini berasal
                                            dari ui/select.tsx secara global. */}
                                        <SelectContent>
                                            {serviceOptions.map((label) => {
                                                const Icon = serviceIconFor(label);
                                                return (
                                                    <SelectItem key={label} value={label}>
                                                        <div className="flex items-center gap-2">
                                                            <Icon className="h-4 w-4 text-tech-blue shrink-0" />
                                                            <span>{label}</span>
                                                        </div>
                                                    </SelectItem>
                                                );
                                            })}
                                        </SelectContent>
                                    </Select>
                                </div>

                                {/* Tombol Aksi Utama */}
                                <Button
                                    type="submit"
                                    variant="primaryOnDark"
                                    size="lg"
                                    disabled={loading}
                                    className="h-12 w-full flex-none border-white bg-white px-7 font-semibold text-navy hover:border-light-gray hover:bg-light-gray active:bg-white sm:w-auto"
                                >
                                    {loading ? (
                                        <>
                                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                            <span>Memeriksa...</span>
                                        </>
                                    ) : (
                                        <span>Cek Ketersediaan</span>
                                    )}
                                </Button>
                            </div>
                        </form>

                {error && (
                    <p role="alert" className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-danger-border">
                        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{error}</span>
                    </p>
                )}

                {/* Area Hasil Pengecekan */}
                {result && (
                    <div className="mt-8" aria-live="polite">
                        <div className="mb-3 flex items-center justify-between gap-4">
                            <p className="text-sm font-semibold text-white/90">Hasil pengecekan</p>
                            <button
                                type="button"
                                onClick={handleReset}
                                className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-electric-light hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-light"
                            >
                                <RefreshCw className="h-3.5 w-3.5" />
                                <span>Periksa Wilayah Lain</span>
                            </button>
                        </div>

                        <div className="rounded-xl border border-white/20 bg-white p-6 text-navy shadow-default sm:p-8">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-border-soft">
                                <div className="flex items-center gap-3.5">
                                    <div
                                        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                                            result.status === "available"
                                                ? "bg-success-bg text-success-fg"
                                                : result.status === "development"
                                                  ? "bg-warning-bg text-warning-fg"
                                                  : result.status === "unavailable"
                                                    ? "bg-danger-bg text-danger-fg"
                                                    : "bg-info-bg text-info-fg"
                                        }`}
                                    >
                                        {result.status === "available" ? (
                                            <CheckCircle2 className="h-6 w-6" />
                                        ) : result.status === "development" ? (
                                            <Clock className="h-6 w-6" />
                                        ) : (
                                            <MapPin className="h-6 w-6" />
                                        )}
                                    </div>
                                    <div>
                                        <span className="text-xs font-semibold text-primary">
                                            {result.service_name || selectedService}
                                        </span>
                                        <h3 className="text-lg font-bold text-navy sm:text-xl">
                                            {result.title}
                                        </h3>
                                    </div>
                                </div>

                                <span
                                    className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
                                        result.status === "available"
                                            ? "badge-success"
                                            : result.status === "development"
                                              ? "badge-warning"
                                              : result.status === "unavailable"
                                                ? "badge-danger"
                                                : "badge-secondary"
                                    }`}
                                >
                                    {result.status_label ||
                                        (result.status === "available"
                                            ? "Tersedia"
                                            : result.status === "development"
                                              ? "Dalam Pengembangan"
                                              : result.status === "unavailable"
                                                ? "Belum Tersedia"
                                                : "Perlu Konfirmasi")}
                                </span>
                            </div>

                            <p className="mt-5 text-sm sm:text-base leading-relaxed text-body-text">
                                {result.message}
                            </p>

                            {resultHierarchy.length > 0 && (
                                <dl className="mt-5 grid gap-4 border-t border-border-soft pt-4 text-sm sm:grid-cols-2">
                                    <div className="min-w-0">
                                        <dt className="text-xs font-semibold text-body-text">Wilayah</dt>
                                        <dd className="mt-0.5 font-semibold text-navy">
                                            {resultHierarchy.join(", ")}
                                        </dd>
                                    </div>
                                    <div className="min-w-0">
                                        <dt className="text-xs font-semibold text-body-text">Layanan</dt>
                                        <dd className="mt-0.5 font-semibold text-navy">
                                            {result.service_name || selectedService}
                                        </dd>
                                    </div>
                                </dl>
                            )}

                            {result.notes && (
                                <p className="mt-4 rounded-lg bg-light-gray px-4 py-3 text-sm leading-relaxed text-body-text">
                                    {result.notes}
                                </p>
                            )}

                            {/* Satu tindak lanjut saja. Bila nomor WhatsApp tersedia,
                                tombol membuka chat; bila tidak, tombol menuju formulir. */}
                            <div className="mt-6 border-t border-border-soft pt-4">
                                {hasWhatsApp ? (
                                    <a
                                        href={getWhatsAppUrl()}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="btn-primary inline-flex min-h-11 items-center gap-2 px-6 py-2.5 text-sm font-semibold"
                                    >
                                        <Send className="h-4 w-4" />
                                        <span>Konsultasikan via WhatsApp</span>
                                    </a>
                                ) : (
                                    <Link
                                        href={route("contact")}
                                        className="btn-primary inline-flex min-h-11 items-center gap-2 px-6 py-2.5 text-sm font-semibold"
                                    >
                                        <span>Konsultasikan Wilayah Ini</span>
                                    </Link>
                                )}
                            </div>
                        </div>
                    </div>
                )}
                    </div>
                </div>
            </div>
        </section>
    );
}
