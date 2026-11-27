import { Head, router } from '@inertiajs/react';
import { route } from 'ziggy-js';
import { MonitorSmartphone, ShieldAlert } from 'lucide-react';
import CustomerLayout from '@/Layouts/CustomerLayout';

interface SessionRow {
    id: string;
    ip_address: string | null;
    browser: string;
    platform: string;
    device: string;
    login_at: string | null;
    last_activity_at: string;
    is_current: boolean;
}

interface Props {
    sessions: SessionRow[];
    sessionManagementAvailable: boolean;
}

const formatDateTime = (value: string | null) =>
    value
        ? new Date(value).toLocaleString('id-ID', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
          })
        : '—';

export default function CustomerSessions({ sessions, sessionManagementAvailable }: Props) {
    const endSession = (session: SessionRow) => {
        if (!window.confirm(`Akhiri sesi ${session.device}? Perangkat tersebut harus login kembali.`)) return;

        router.delete(route('customer.sessions.destroy', session.id), { preserveScroll: true });
    };

    return (
        <CustomerLayout title="Perangkat & Sesi">
            <Head title="Perangkat & Sesi | NDS Customer Portal" />

            <div className="mb-6">
                <h1 className="text-xl font-bold text-navy sm:text-2xl">Perangkat & Sesi</h1>
                <p className="mt-1 text-xs text-body-text">
                    Daftar perangkat yang sedang login ke akun Anda. Akhiri sesi yang tidak Anda kenali.
                </p>
            </div>

            {!sessionManagementAvailable && (
                <div className="mb-6 flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-bg p-4 text-sm text-warning-fg">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <p>Daftar sesi belum tersedia pada konfigurasi server ini. Hubungi admin NDS bila perlu mengakhiri sesi.</p>
                </div>
            )}

            <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                <h2 className="flex items-center gap-2 border-b border-border-soft pb-3 text-sm font-bold text-navy">
                    <MonitorSmartphone className="h-4 w-4 text-tech-blue" />
                    Sesi Aktif
                </h2>

                {sessions.length === 0 ? (
                    <p className="py-8 text-center text-xs text-body-text/70">
                        Tidak ada sesi web yang tercatat. Jika Anda baru saja login, muat ulang halaman ini.
                    </p>
                ) : (
                    <ul className="divide-y divide-border-soft">
                        {sessions.map((session) => (
                            <li key={session.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold text-navy">
                                        {session.device}
                                        {session.is_current && (
                                            <span className="ml-2 rounded-full bg-electric-light px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-tech-blue">
                                                Perangkat ini
                                            </span>
                                        )}
                                    </p>
                                    <p className="mt-0.5 text-xs text-body-text">
                                        Login {formatDateTime(session.login_at)} · IP {session.ip_address ?? '—'}
                                    </p>
                                    <p className="text-[11px] text-body-text/70">
                                        Aktivitas terakhir {formatDateTime(session.last_activity_at)}
                                    </p>
                                </div>

                                {session.is_current ? (
                                    <span className="text-[11px] text-body-text/70">Keluar dari perangkat ini lewat menu profil.</span>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => endSession(session)}
                                        className="rounded-lg border border-danger-border bg-white px-3 py-1.5 text-xs font-semibold text-danger-fg hover:bg-danger-bg"
                                    >
                                        Akhiri Sesi
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </CustomerLayout>
    );
}
