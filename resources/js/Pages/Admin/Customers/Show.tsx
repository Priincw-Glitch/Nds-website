import { Head, Link, router, useForm } from '@inertiajs/react';
import { route } from 'ziggy-js';
import { useEffect, useState } from 'react';
import {
    ArrowLeft,
    Save,
    Wrench,
    Activity,
    User,
    UserPlus,
    KeyRound,
    Lock,
    MonitorSmartphone,
    ShieldCheck,
    History,
} from 'lucide-react';
import AdminLayout from '@/Layouts/AdminLayout';
import { DeleteButton } from '@/Components/admin/DeleteButton';
import { formatRupiah } from '@/Components/PromoCard';
import { useActivityRealtime, type RealtimeActivity } from '@/hooks/useActivityRealtime';
import { storageUrl } from '@/utils/assets';

interface CustomerProfileInfo {
    address: string | null;
    city: string | null;
    province: string | null;
    postal_code: string | null;
    notes: string | null;
}

interface PurchaseRow {
    id: number;
    promo: {
        id: number;
        title: string;
        image: string | null;
        description: string | null;
        category: { id: number; name: string } | null;
        discount_type: string;
        original_price: number | null;
        discount_percentage: number | null;
        discount_amount: number | null;
        final_price: number | null;
    } | null;
    purchase_date: string | null;
    status: 'pending' | 'paid' | 'cancelled';
    notes: string | null;
}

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

interface LockEvent {
    id: number;
    action: string;
    reason_code: string;
    reason: string;
    note: string | null;
    admin: string | null;
    created_at: string | null;
}

interface ActivityRow {
    id: number;
    action: string;
    action_label: string;
    description: string;
    actor: string | null;
    created_at: string | null;
}

interface Props {
    customer: {
        id: number;
        name: string;
        email: string;
        username: string | null;
        phone: string | null;
        role: string;
        status: string;
        locked_at: string | null;
        lock_reason_code: string | null;
        lock_reason: string | null;
        lock_note: string | null;
        created_at: string;
        customer_profile?: (CustomerProfileInfo & { customer_code?: string | null }) | null;
        customer_services?: Array<{
            id: number;
            service_name: string;
            package_type: string | null;
            status: string;
            status_label: string;
            status_color: string;
        }>;
    };
    activityLogs: ActivityRow[];
    purchases: PurchaseRow[];
    sessions: SessionRow[];
    lockEvents: LockEvent[];
    lockReasons: Record<string, string>;
    passwordChangeAvailableAt: string | null;
}

const statusBadge: Record<string, string> = {
    success: 'badge badge-success',
    warning: 'badge badge-warning',
    danger: 'badge badge-danger',
    info: 'badge badge-secondary',
    secondary: 'badge badge-neutral',
};

const accountStatusBadge: Record<string, string> = {
    active: 'badge badge-success',
    pending: 'badge badge-warning',
    suspended: 'badge badge-danger',
    locked: 'badge badge-danger',
    inactive: 'badge badge-neutral',
};

const formatDateTime = (value: string | null) =>
    value
        ? new Date(value).toLocaleString('id-ID', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
          })
        : '-';

const formatDateOnly = (value: string | null) => {
    if (!value) return '-';
    const [year, month, day] = value.slice(0, 10).split('-').map(Number);
    if (!year || !month || !day) return value;
    // Dibentuk dari komponen tanggal agar tidak bergeser oleh zona waktu.
    return new Date(year, month - 1, day).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
};

const paymentLabel: Record<PurchaseRow['status'], string> = {
    paid: 'Terbayar',
    pending: 'Menunggu Pembayaran',
    cancelled: 'Dibatalkan',
};

const paymentBadge: Record<PurchaseRow['status'], string> = {
    paid: 'badge badge-success',
    pending: 'badge badge-warning',
    cancelled: 'badge badge-neutral',
};

const lockActionLabel: Record<string, string> = {
    locked: 'Akun dikunci',
    reason_updated: 'Alasan diubah',
};

export default function CustomerShow({
    customer,
    activityLogs = [],
    purchases = [],
    sessions = [],
    lockEvents = [],
    lockReasons,
    passwordChangeAvailableAt,
}: Props) {
    const initialStatus = ['active', 'inactive', 'locked'].includes(customer.status) ? customer.status : 'inactive';
    const assignedServices = customer.customer_services ?? [];
    const [activities, setActivities] = useState<ActivityRow[]>(activityLogs);

    // Prop dari server menjadi sumber kebenaran saat halaman atau sebagian
    // propnya dimuat ulang; siaran realtime hanya menambahkan baris baru.
    const activityKey = activityLogs.map((log) => log.id).join(',');
    useEffect(() => {
        setActivities(activityLogs);
        // activityLogs dibaca hanya ketika daftar id-nya berubah.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activityKey]);

    useActivityRealtime({
        customerId: customer.id,
        onActivity: (activity: RealtimeActivity) => {
            setActivities((previous) => {
                if (previous.some((log) => log.id === activity.id)) return previous;
                return [activity, ...previous].slice(0, 8);
            });
        },
        onReconnect: () => router.reload({ only: ['activityLogs'] }),
    });

    const { data, setData, put, processing, errors } = useForm({
        name: customer.name,
        phone: customer.phone ?? '',
        status: initialStatus,
        lock_reason_code: customer.lock_reason_code ?? '',
        lock_reason_other: customer.lock_reason_code === 'other' ? (customer.lock_reason ?? '') : '',
        lock_note: customer.lock_note ?? '',
        address: customer.customer_profile?.address ?? '',
        city: customer.customer_profile?.city ?? '',
        province: customer.customer_profile?.province ?? '',
        postal_code: customer.customer_profile?.postal_code ?? '',
    });

    const resetForm = useForm({
        password: '',
        password_confirmation: '',
    });

    const customerId = customer.customer_profile?.customer_code ?? `USER${String(customer.id).padStart(3, '0')}`;

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        put(route('admin.customers.update', customer.id), { preserveScroll: true });
    };

    const submitReset = (e: React.FormEvent) => {
        e.preventDefault();
        resetForm.post(route('admin.customers.reset-password', customer.id), {
            preserveScroll: true,
            onSuccess: () => resetForm.reset(),
        });
    };

    const endSession = (sessionId: string) => {
        if (!window.confirm('Akhiri sesi perangkat ini? Pengguna harus login kembali di perangkat tersebut.')) return;
        router.delete(route('admin.customers.sessions.destroy', [customer.id, sessionId]), { preserveScroll: true });
    };

    return (
        <AdminLayout title={`Pelanggan: ${customer.name}`}>
            <Head title={`Pelanggan ${customerId} | NDS Admin`} />

            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <Link
                    href={route('admin.customers.index')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-tech-blue hover:underline"
                >
                    <ArrowLeft className="h-4 w-4" />
                    Kembali ke Data Pelanggan
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => router.post(route('admin.customers.password-link', customer.id), {}, { preserveScroll: true })}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 py-1.5 text-xs font-semibold text-navy hover:bg-navy/5"
                    >
                        <KeyRound className="h-3.5 w-3.5" />
                        Kirim Tautan Kata Sandi
                    </button>
                    <Link
                        href={route('admin.customers.create')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 py-1.5 text-xs font-semibold text-navy hover:bg-navy/5"
                    >
                        <UserPlus className="h-3.5 w-3.5" />
                        Buat Customer Baru
                    </Link>
                </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
                {/* Identitas + edit */}
                <div className="space-y-6 lg:col-span-2">
                    <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle sm:p-8">
                        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border-soft pb-5">
                            <div className="flex items-center gap-3">
                                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-electric-light">
                                    <User className="h-5 w-5 text-tech-blue" />
                                </div>
                                <div>
                                    <p className="font-mono text-xs font-semibold text-navy">{customerId}</p>
                                    <h1 className="text-xl font-bold text-navy sm:text-2xl">{customer.name}</h1>
                                    <p className="text-xs text-body-text">{customer.email}</p>
                                    {customer.username && (
                                        <p className="text-xs text-body-text">
                                            Username: <span className="font-semibold text-navy">{customer.username}</span>
                                        </p>
                                    )}
                                </div>
                            </div>
                            <span className={accountStatusBadge[customer.status] || accountStatusBadge.inactive}>
                                {customer.status}
                            </span>
                        </div>

                        {customer.status === 'locked' && (
                            <div className="mt-5 rounded-lg border border-danger-border bg-danger-bg p-4 text-sm text-danger-fg">
                                <p className="flex items-center gap-2 font-semibold">
                                    <Lock className="h-4 w-4" />
                                    Akun terkunci sejak {formatDateTime(customer.locked_at)}
                                </p>
                                <p className="mt-1">{customer.lock_reason}</p>
                                {customer.lock_note && <p className="mt-1 text-xs">Catatan internal: {customer.lock_note}</p>}
                            </div>
                        )}

                        <form onSubmit={submit} className="mt-6">
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <label className="label">Nama Lengkap *</label>
                                    <input
                                        value={data.name}
                                        onChange={(e) => setData('name', e.target.value)}
                                        className="input"
                                        required
                                    />
                                    {errors.name && <p className="form-error">{errors.name}</p>}
                                </div>
                                <div>
                                    <label className="label">Nomor Telepon</label>
                                    <input value={data.phone} onChange={(e) => setData('phone', e.target.value)} className="input" />
                                    {errors.phone && <p className="form-error">{errors.phone}</p>}
                                </div>
                                <div>
                                    <label className="label">Status Akun *</label>
                                    <select
                                        value={data.status}
                                        onChange={(e) => setData('status', e.target.value)}
                                        className="input"
                                    >
                                        <option value="active">Aktif</option>
                                        <option value="inactive">Nonaktif</option>
                                        <option value="locked">Terkunci</option>
                                    </select>
                                    {errors.status && <p className="form-error">{errors.status}</p>}
                                    <p className="form-hint">
                                        Status Nonaktif dan Terkunci menolak login web maupun API mobile.
                                    </p>
                                </div>
                                <div>
                                    <label className="label">Email (terkelola)</label>
                                    <input value={customer.email} className="input bg-light-gray/60" disabled />
                                    <p className="form-hint">Email login tidak diubah dari panel ini.</p>
                                </div>
                            </div>

                            {data.status === 'locked' && (
                                <div className="mt-4 space-y-4 rounded-lg border border-border-soft bg-light-gray/40 p-4">
                                    <div>
                                        <label className="label">Alasan Penguncian *</label>
                                        <select
                                            value={data.lock_reason_code}
                                            onChange={(e) => setData('lock_reason_code', e.target.value)}
                                            className="input"
                                            required
                                        >
                                            <option value="">Pilih alasan</option>
                                            {Object.entries(lockReasons).map(([code, label]) => (
                                                <option key={code} value={code}>
                                                    {label}
                                                </option>
                                            ))}
                                        </select>
                                        {errors.lock_reason_code && <p className="form-error">{errors.lock_reason_code}</p>}
                                    </div>
                                    {data.lock_reason_code === 'other' && (
                                        <div>
                                            <label className="label">Alasan Lainnya *</label>
                                            <textarea
                                                value={data.lock_reason_other}
                                                onChange={(e) => setData('lock_reason_other', e.target.value)}
                                                className="input min-h-20"
                                                required
                                                placeholder="Tuliskan alasan penguncian"
                                            />
                                            {errors.lock_reason_other && <p className="form-error">{errors.lock_reason_other}</p>}
                                        </div>
                                    )}
                                    <div>
                                        <label className="label">Catatan Internal (hanya Admin)</label>
                                        <textarea
                                            value={data.lock_note}
                                            onChange={(e) => setData('lock_note', e.target.value)}
                                            className="input min-h-16"
                                            placeholder="Catatan tambahan untuk tim internal"
                                        />
                                    </div>
                                    <p className="text-[11px] text-body-text/80">
                                        Menyimpan status Terkunci akan mengakhiri seluruh sesi web dan mencabut seluruh token
                                        mobile pelanggan.
                                    </p>
                                </div>
                            )}

                            <div className="mt-4 grid gap-4 sm:grid-cols-3">
                                <div>
                                    <label className="label">Kota</label>
                                    <input value={data.city} onChange={(e) => setData('city', e.target.value)} className="input" />
                                </div>
                                <div>
                                    <label className="label">Provinsi</label>
                                    <input
                                        value={data.province}
                                        onChange={(e) => setData('province', e.target.value)}
                                        className="input"
                                    />
                                </div>
                                <div>
                                    <label className="label">Kode Pos</label>
                                    <input
                                        value={data.postal_code}
                                        onChange={(e) => setData('postal_code', e.target.value)}
                                        className="input"
                                    />
                                </div>
                            </div>
                            <div className="mt-4">
                                <label className="label">Alamat Lengkap</label>
                                <textarea
                                    value={data.address}
                                    onChange={(e) => setData('address', e.target.value)}
                                    className="input min-h-20"
                                />
                            </div>

                            <button type="submit" disabled={processing} className="btn-primary mt-5 text-xs">
                                <Save className="h-3.5 w-3.5" />
                                <span>{processing ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                            </button>
                        </form>
                    </div>

                    {/* Reset password manual oleh Admin */}
                    <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                        <h2 className="flex items-center gap-2 border-b border-border-soft pb-3 text-sm font-bold uppercase tracking-wide text-navy">
                            <ShieldCheck className="h-4 w-4 text-tech-blue" />
                            Reset Password oleh Admin
                        </h2>
                        <p className="mt-3 text-xs text-body-text">
                            Password baru ditentukan manual. Jatah perubahan password mandiri pelanggan tidak terpengaruh.
                            Setelah disimpan, seluruh sesi web dan token mobile pelanggan berakhir.
                        </p>
                        {passwordChangeAvailableAt && (
                            <p className="mt-2 text-xs text-body-text">
                                Perubahan password mandiri berikutnya tersedia pada{' '}
                                <span className="font-semibold text-navy">{formatDateTime(passwordChangeAvailableAt)}</span>.
                            </p>
                        )}
                        <form onSubmit={submitReset} className="mt-4 grid gap-4 sm:grid-cols-2">
                            <div>
                                <label className="label">Password Baru *</label>
                                <input
                                    type="password"
                                    value={resetForm.data.password}
                                    onChange={(e) => resetForm.setData('password', e.target.value)}
                                    className="input"
                                    autoComplete="new-password"
                                    required
                                />
                                {resetForm.errors.password && <p className="form-error">{resetForm.errors.password}</p>}
                            </div>
                            <div>
                                <label className="label">Ulangi Password Baru *</label>
                                <input
                                    type="password"
                                    value={resetForm.data.password_confirmation}
                                    onChange={(e) => resetForm.setData('password_confirmation', e.target.value)}
                                    className="input"
                                    autoComplete="new-password"
                                    required
                                />
                            </div>
                            <div className="sm:col-span-2">
                                <button type="submit" disabled={resetForm.processing} className="btn-primary text-xs">
                                    <KeyRound className="h-3.5 w-3.5" />
                                    <span>{resetForm.processing ? 'Menyimpan...' : 'Reset Password'}</span>
                                </button>
                            </div>
                        </form>
                    </div>

                    {/* Perangkat dan sesi aktif */}
                    <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                        <h2 className="flex items-center gap-2 border-b border-border-soft pb-3 text-sm font-bold uppercase tracking-wide text-navy">
                            <MonitorSmartphone className="h-4 w-4 text-tech-blue" />
                            Perangkat Aktif
                        </h2>
                        {sessions.length === 0 ? (
                            <p className="py-6 text-center text-xs text-body-text/70">
                                Tidak ada sesi web aktif untuk pelanggan ini.
                            </p>
                        ) : (
                            <ul className="mt-4 divide-y divide-border-soft">
                                {sessions.map((session) => (
                                    <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold text-navy">{session.device}</p>
                                            <p className="text-xs text-body-text">
                                                Login {formatDateTime(session.login_at)}, IP {session.ip_address ?? '-'}
                                            </p>
                                            <p className="text-[11px] text-body-text/70">
                                                Aktivitas terakhir {formatDateTime(session.last_activity_at)}
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => endSession(session.id)}
                                            className="rounded-lg border border-danger-border bg-white px-3 py-1.5 text-xs font-semibold text-danger-fg hover:bg-danger-bg"
                                        >
                                            Akhiri Sesi
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    {/* Riwayat alasan penguncian */}
                    <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                        <h2 className="flex items-center gap-2 border-b border-border-soft pb-3 text-sm font-bold uppercase tracking-wide text-navy">
                            <Lock className="h-4 w-4 text-tech-blue" />
                            Riwayat Penguncian
                        </h2>
                        {lockEvents.length === 0 ? (
                            <p className="py-6 text-center text-xs text-body-text/70">
                                Belum ada riwayat penguncian untuk akun ini.
                            </p>
                        ) : (
                            <ol className="mt-4 space-y-3">
                                {lockEvents.map((event) => (
                                    <li key={event.id} className="rounded-lg border border-border-soft p-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <p className="text-xs font-semibold text-navy">
                                                {lockActionLabel[event.action] ?? event.action}
                                            </p>
                                            <p className="text-[11px] text-body-text/70">{formatDateTime(event.created_at)}</p>
                                        </div>
                                        <p className="mt-1 text-xs text-body-text">
                                            {lockReasons[event.reason_code] ?? event.reason_code}
                                            {event.reason_code === 'other' ? `, ${event.reason}` : ''}
                                        </p>
                                        {event.note && <p className="mt-1 text-[11px] text-body-text/80">Catatan: {event.note}</p>}
                                        <p className="mt-1 text-[11px] text-body-text/70">Oleh: {event.admin ?? 'Admin'}</p>
                                    </li>
                                ))}
                            </ol>
                        )}
                    </div>

                    {/* Layanan pelanggan: pembelian dan penetapan layanan dalam satu section */}
                    <div className="rounded-2xl border border-border-soft bg-white p-5 shadow-subtle sm:p-6">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-soft pb-3">
                            <h2 className="flex items-center gap-2 text-sm font-bold text-navy uppercase tracking-wide">
                                <Wrench className="h-4 w-4 text-tech-blue" />
                                Layanan Pelanggan
                            </h2>
                            <Link
                                href={`${route('admin.customer-services.index')}?customer_id=${customer.id}`}
                                className="inline-flex items-center rounded-lg border border-border-soft bg-white px-2.5 py-1.5 text-[11px] font-semibold text-navy transition-colors hover:bg-navy/5"
                            >
                                Kelola Layanan
                            </Link>
                        </div>

                        {purchases.length === 0 && assignedServices.length === 0 ? (
                            <p className="py-4 text-xs text-body-text">
                                Belum ada layanan yang ditetapkan untuk pelanggan ini.
                            </p>
                        ) : (
                            <div className="mt-3 space-y-4">
                                {purchases.length > 0 && (
                                    <div>
                                        <p className="text-[11px] font-semibold text-body-text">Pembelian</p>
                                        <ul className="mt-1 divide-y divide-border-soft">
                                            {purchases.map((purchase) => (
                                                <li
                                                    key={purchase.id}
                                                    className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 py-2.5"
                                                >
                                                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                                        {purchase.promo?.image && (
                                                            <img
                                                                src={storageUrl(purchase.promo.image)}
                                                                alt=""
                                                                className="h-9 w-9 shrink-0 rounded-md border border-border-soft object-cover"
                                                                loading="lazy"
                                                            />
                                                        )}
                                                        <div className="min-w-0">
                                                            <p className="truncate text-sm font-semibold text-navy">
                                                                {purchase.promo?.title ?? 'Promo'}
                                                            </p>
                                                            <p className="mt-0.5 text-[11px] text-body-text">
                                                                {purchase.promo?.category?.name ?? 'Tanpa kategori'}
                                                                {purchase.promo?.final_price !== null &&
                                                                    purchase.promo?.final_price !== undefined &&
                                                                    `, ${formatRupiah(purchase.promo.final_price)}`}
                                                                {`, dibeli ${formatDateOnly(purchase.purchase_date)}`}
                                                            </p>
                                                            {purchase.notes && (
                                                                <p className="mt-1 text-[11px] text-body-text/80">
                                                                    {purchase.notes}
                                                                </p>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <span className={paymentBadge[purchase.status]}>
                                                        {paymentLabel[purchase.status]}
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                <div
                                    className={
                                        purchases.length > 0 ? 'border-t border-border-soft pt-3' : undefined
                                    }
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="text-[11px] font-semibold text-body-text">Penetapan layanan</p>
                                        {assignedServices.length > 0 && (
                                            <p className="text-[11px] text-body-text">{assignedServices.length} layanan</p>
                                        )}
                                    </div>
                                    {assignedServices.length > 0 ? (
                                        <ul className="mt-1 divide-y divide-border-soft">
                                            {assignedServices.map((cs) => (
                                                <li key={cs.id} className="flex items-center justify-between gap-3 py-2">
                                                    <div className="min-w-0">
                                                        <p className="truncate text-sm font-medium text-navy">
                                                            {cs.service_name}
                                                        </p>
                                                        {cs.package_type && (
                                                            <p className="text-[11px] text-body-text">{cs.package_type}</p>
                                                        )}
                                                    </div>
                                                    <span className={statusBadge[cs.status_color] || statusBadge.secondary}>
                                                        {cs.status_label}
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <p className="mt-1 text-xs text-body-text">
                                            Belum ada layanan yang ditetapkan untuk pelanggan ini.
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Log aktivitas + aksi berbahaya */}
                <aside className="space-y-6">
                    <div className="rounded-2xl border border-border-soft bg-white p-5 shadow-subtle">
                        <h3 className="flex items-center gap-2 border-b border-border-soft pb-3 text-sm font-bold text-navy">
                            <Activity className="h-4 w-4 text-tech-blue" />
                            Riwayat Aktivitas
                        </h3>
                        {activities.length > 0 ? (
                            <ol className="divide-y divide-border-soft">
                                {activities.map((log) => (
                                    <li key={log.id} className="py-2.5">
                                        <p className="text-xs font-semibold text-navy">{log.action_label}</p>
                                        <p className="mt-0.5 break-words text-xs text-body-text">{log.description}</p>
                                        <p className="mt-1 text-[11px] text-body-text">
                                            {formatDateTime(log.created_at)}
                                            {log.actor ? `, oleh ${log.actor}` : ''}
                                        </p>
                                    </li>
                                ))}
                            </ol>
                        ) : (
                            <p className="py-4 text-xs text-body-text">Belum ada aktivitas tercatat.</p>
                        )}
                        <Link
                            href={`${route('admin.activity-logs.index')}?customer_id=${customer.id}`}
                            className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-border-soft bg-white px-3 text-xs font-semibold text-navy transition-colors hover:bg-navy/5"
                        >
                            <History className="h-3.5 w-3.5 text-body-text" />
                            Lihat Semua Aktivitas
                        </Link>
                    </div>

                    <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                        <h3 className="border-b border-border-soft pb-3 text-sm font-bold text-navy">Zona Berbahaya</h3>
                        <p className="mt-3 text-xs text-body-text">
                            Menghapus pelanggan juga menghapus profil dan relasi layanannya dari sistem.
                        </p>
                        <div className="mt-4">
                            <DeleteButton action={route('admin.customers.destroy', customer.id)} label={`pelanggan ${customer.name}`} />
                        </div>
                    </div>
                </aside>
            </div>
        </AdminLayout>
    );
}
