import { useState } from "react";
import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import { ChevronRight } from "lucide-react";
import { storageUrl } from "@/utils/assets";
import { PLACEHOLDER_IMAGES, getPlaceholderKey } from "./ServiceCard";
import type { ServiceItem } from "@/types";

interface ServicesSectionProps {
    services: ServiceItem[];
}

// Satu baris katalog: nama dan ringkasan layanan, gambar dari Admin, lalu
// penanda tujuan. Baris dipisah garis tipis, bukan kartu, supaya daftar
// terbaca sebagai katalog kemampuan perusahaan.
function ServiceRow({ service }: { service: ServiceItem }) {
    const [useFallback, setUseFallback] = useState(false);

    const uploadedUrl = (() => {
        const image = service.image?.trim();
        if (!image) return null;
        if (/^https?:\/\//i.test(image) || image.startsWith("/")) return image;
        return storageUrl(image);
    })();
    const src = useFallback
        ? PLACEHOLDER_IMAGES.default
        : (uploadedUrl ?? PLACEHOLDER_IMAGES[getPlaceholderKey(service)]);

    const description = (service.short_description || "").trim();

    return (
        <Link
            href={route("services.show", service.slug)}
            aria-label={`Lihat detail layanan ${service.name}`}
            className="group grid grid-cols-[1fr_5.5rem] items-center gap-5 border-t border-border-soft py-6 transition-colors duration-200 hover:bg-light-gray focus-visible:bg-light-gray focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset sm:grid-cols-12 sm:gap-8 sm:py-7"
        >
            <div className="min-w-0 sm:col-span-6">
                <h3 className="text-lg font-semibold tracking-tight text-navy transition-colors duration-200 group-hover:text-primary sm:text-xl">
                    {service.name}
                </h3>
                {description !== "" && (
                    <p className="mt-1.5 max-w-md text-sm leading-relaxed text-body-text">
                        {description}
                    </p>
                )}
            </div>

            <div className="relative overflow-hidden rounded-md border border-border-soft sm:col-span-4 sm:w-52 sm:justify-self-end">
                <img
                    src={src}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    decoding="async"
                    onError={() => setUseFallback(true)}
                    className="aspect-[16/10] w-full object-cover object-center"
                />
                {/* Selubung navy tipis menyatukan tone foto fallback dan foto
                    unggahan Admin tanpa mengubah warna aslinya. */}
                <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-navy/15" />
            </div>

            <span className="hidden items-center justify-end gap-1.5 text-sm font-medium text-primary sm:col-span-2 sm:flex">
                <span>Detail</span>
                <ChevronRight
                    aria-hidden="true"
                    className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                />
            </span>
        </Link>
    );
}

export function ServicesSection({ services }: ServicesSectionProps) {
    // Enam layanan pertama mengikuti sort_order dari Admin Panel. Gambar,
    // nama, dan deskripsi tetap berasal dari data layanan yang sama.
    const displayServices = services.slice(0, 6);

    return (
        <section id="services" className="bg-white pt-14 lg:pt-20">
            <div className="container-nds">
                <div className="gsap-reveal max-w-2xl">
                    <h2 className="heading-2 text-balance">Layanan untuk Operasional Bisnis</h2>
                    <p className="mt-4 text-base leading-relaxed text-body-text sm:text-lg">
                        Aplikasi, jaringan, server, dan keamanan dalam satu tim.
                    </p>
                </div>

                {displayServices.length > 0 ? (
                    <div className="mt-12 border-b border-border-soft">
                        {displayServices.map((service) => (
                            <ServiceRow key={service.id} service={service} />
                        ))}
                    </div>
                ) : (
                    <p className="mt-12 text-sm text-body-text">Belum ada layanan yang ditayangkan.</p>
                )}
            </div>
        </section>
    );
}
