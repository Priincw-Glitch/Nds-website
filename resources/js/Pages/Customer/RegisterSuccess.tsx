import { Head, Link } from '@inertiajs/react';
import { CheckCircle, ArrowRight } from 'lucide-react';
import { Button } from '@/Components/ui/button';

export default function RegisterSuccess() {
    return (
        <>
            <Head title="Registrasi Berhasil" />
            
            <div className="flex min-h-screen items-center justify-center bg-navy px-4 py-12">
                <div className="w-full max-w-lg">
                    {/* Card */}
                    <div className="rounded-xl bg-white p-8 text-center shadow-modal">
                        {/* Success Icon */}
                        <div className="inline-flex items-center justify-center w-20 h-20 bg-success-bg rounded-full mb-6">
                            <CheckCircle className="w-12 h-12 text-success-fg" />
                        </div>

                        {/* Title */}
                        <h1 className="mb-4 text-3xl font-semibold text-navy">
                            Registrasi Berhasil
                        </h1>

                        {/* Message */}
                        <div className="space-y-4 text-body-text mb-8">
                            <p className="text-lg">
                                Terima kasih telah mendaftar di <strong className="text-navy">Nusantara Digital Solution</strong>.
                            </p>
                            <p>
                                Pendaftaran Anda telah kami terima dan sedang dalam proses peninjauan oleh tim kami.
                            </p>
                        </div>

                        {/* Info Box */}
                        <div className="mb-8 rounded-lg border border-border-soft bg-light-gray p-6 text-left">
                            <h3 className="mb-3 flex items-center gap-2 font-semibold text-navy">
                                <span className="h-1.5 w-1.5 rounded-full bg-navy"></span>
                                Langkah selanjutnya
                            </h3>
                            <ol className="space-y-3 text-sm text-body-text">
                                <li className="flex gap-3">
                                    <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-navy text-xs font-semibold text-white">
                                        1
                                    </span>
                                    <span>
                                        Tim kami akan meninjau pendaftaran Anda dalam <strong>1-2 hari kerja</strong>
                                    </span>
                                </li>
                                <li className="flex gap-3">
                                    <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-navy text-xs font-semibold text-white">
                                        2
                                    </span>
                                    <span>
                                        Anda akan menerima <strong>email konfirmasi</strong> setelah akun Anda disetujui
                                    </span>
                                </li>
                                <li className="flex gap-3">
                                    <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-navy text-xs font-semibold text-white">
                                        3
                                    </span>
                                    <span>
                                        Setelah disetujui, Anda dapat <strong>login</strong> menggunakan email dan password yang dikirimkan
                                    </span>
                                </li>
                            </ol>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex flex-col sm:flex-row gap-3">
                            <Button asChild variant="secondary" size="lg" className="flex-1">
                                <Link href={route('home')}>
                                    Kembali ke Beranda
                                </Link>
                            </Button>
                            <Button asChild variant="primary" size="lg" className="flex-1">
                                <Link href={route('login')}>
                                    Halaman Login
                                    <ArrowRight className="w-4 h-4" />
                                </Link>
                            </Button>
                        </div>

                        {/* Contact Info */}
                        <div className="mt-8 pt-6 border-t border-border-soft">
                            <p className="text-sm text-body-text">
                                Jika Anda memiliki pertanyaan, silakan hubungi kami di{' '}
                                <Link href={route('contact')} className="font-semibold text-primary hover:text-primary-hover">
                                    halaman kontak
                                </Link>
                            </p>
                        </div>
                    </div>

                    {/* Footer */}
                    <p className="mt-6 text-center text-xs text-white/70">
                        © 2026 Nusantara Digital Solution. All rights reserved.
                    </p>
                </div>
            </div>
        </>
    );
}
