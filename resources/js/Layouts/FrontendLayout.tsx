import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { usePage } from "@inertiajs/react";
import { Navbar } from "@/Components/Navbar";
import { ToastProvider, useToast } from "@/Components/ui/toast";
import { Footer } from "@/Components/Footer";
import { TawkWidget } from "@/Components/TawkWidget";
import { useLenis } from "@/hooks/useLenis";
import { useSettingsListener } from "@/hooks/useSettingsListener";

// Pesan flash dari backend tampil sebagai toast. Toast hanya muncul setelah
// server benar-benar menyimpan data dan mengirim flash pada respons redirect.
function FlashToasts() {
    const { flash } = usePage().props as {
        flash?: { success?: string | null; error?: string | null };
    };
    const { show } = useToast();
    const lastShown = useRef("");

    useEffect(() => {
        const success = flash?.success?.trim();
        const error = flash?.error?.trim();

        if (!success && !error) {
            lastShown.current = "";
            return;
        }

        const signature = `${success ?? ""}|${error ?? ""}`;
        if (signature === lastShown.current) return;
        lastShown.current = signature;

        if (success) {
            show({ variant: "success", title: "Permintaan terkirim", description: success });
        }
        if (error) {
            show({ variant: "error", title: "Terjadi kesalahan", description: error });
        }
    }, [flash?.success, flash?.error, show]);

    return null;
}

export default function FrontendLayout({ children }: { children: ReactNode }) {
    // Reveal dipasang per halaman, bukan di layout persisten: menjalankannya di
    // dua tempat membuat dua ScrollTrigger untuk elemen yang sama saat load.
    useLenis();
    useSettingsListener();

    return (
        <ToastProvider>
            <div className="flex min-h-screen flex-col bg-white text-body-text antialiased selection:bg-navy selection:text-white">
                <Navbar />
                <FlashToasts />
                {/* Navbar fixed overlay; konten hero mulai dari y=0 agar
                    navbar transparan selalu berada di atas background hero. */}
                <main className="flex-1">{children}</main>
                <Footer />
                <TawkWidget />
            </div>
        </ToastProvider>
    );
}
