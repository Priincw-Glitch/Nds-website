// SLA Kecepatan: satu jaminan utama sebagai fokus angka, tanpa rotasi konten,
// sapuan cahaya, atau latar dekoratif. Angka 59 tetap menjadi titik terkuat
// section ini; sisanya tenang dan terbaca.
export function ServiceTargetsSection() {
    return (
        <section aria-label="SLA Kecepatan" className="border-t border-border-soft bg-white py-14 lg:py-20">
            <div className="container-nds">
                <p className="text-sm font-medium text-slate">SLA Kecepatan</p>

                <div className="mt-6 flex flex-col gap-8 lg:mt-8 lg:flex-row lg:items-center lg:gap-12">
                    <div className="flex shrink-0 items-baseline gap-3">
                        <span className="text-[5.5rem] font-semibold leading-none tracking-tight text-navy tabular-nums sm:text-[7rem] lg:text-[8rem]">
                            59
                        </span>
                        <span className="text-base font-medium text-slate sm:text-lg lg:text-xl">menit</span>
                    </div>

                    <div aria-hidden="true" className="hidden h-24 w-px shrink-0 self-center bg-border-soft lg:block" />

                    <div className="min-w-0">
                        <h2 className="text-2xl font-semibold leading-snug text-navy sm:text-3xl">
                            Maksimal Ganti Hardware
                        </h2>
                        <p className="mt-2 max-w-xl text-base leading-relaxed text-body-text">
                            Penggantian perangkat jaringan jika terjadi kerusakan fatal.
                        </p>
                    </div>
                </div>
            </div>
        </section>
    );
}
