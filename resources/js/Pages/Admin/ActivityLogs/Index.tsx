import { Head, router } from '@inertiajs/react';
import { route } from 'ziggy-js';
import { Activity, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import AdminLayout from '@/Layouts/AdminLayout';
import { Pagination } from '@/Components/admin/Pagination';

interface LogRow {
    id: number;
    action: string;
    action_label: string;
    description: string;
    customer: { id: number; name: string; email: string } | null;
    actor: string | null;
    ip_address: string | null;
    user_agent: string | null;
    properties: Record<string, unknown> | null;
    created_at: string | null;
}

interface FilterValues {
    search?: string;
    action?: string;
    customer_id?: string;
    from?: string;
    to?: string;
}

interface Props {
    logs: {
        data: LogRow[];
        current_page: number;
        last_page: number;
        total: number;
        from: number | null;
        to: number | null;
        links: Array<{ url: string | null; label: string; active: boolean }>;
    };
    filters: FilterValues;
    actionOptions: Array<{ value: string; label: string }>;
    customers: Array<{ id: number; name: string; email: string }>;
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
        : '-';

const formatDate = (value: string) => {
    const [year, month, day] = value.slice(0, 10).split('-').map(Number);
    if (!year || !month || !day) return value;
    return new Date(year, month - 1, day).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
};

export default function ActivityLogsIndex({ logs, filters, actionOptions, customers }: Props) {
    const [search, setSearch] = useState(filters.search ?? '');
    const [action, setAction] = useState(filters.action ?? '');
    const [customerId, setCustomerId] = useState(filters.customer_id ?? '');
    const [from, setFrom] = useState(filters.from ?? '');
    const [to, setTo] = useState(filters.to ?? '');
    const [loading, setLoading] = useState(false);

    // Filter yang tersimpan di URL (termasuk dari tombol kembali browser)
    // disalin ke field agar tampilan selalu sama dengan hasil yang diminta.
    const filtersKey = JSON.stringify(filters);
    useEffect(() => {
        setSearch(filters.search ?? '');
        setAction(filters.action ?? '');
        setCustomerId(filters.customer_id ?? '');
        setFrom(filters.from ?? '');
        setTo(filters.to ?? '');
        // Objek filters dibaca hanya ketika isinya berubah.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filtersKey]);

    const visit = (next: FilterValues) => {
        const params = new URLSearchParams();
        (Object.keys(next) as Array<keyof FilterValues>).forEach((key) => {
            const value = next[key];
            if (value) params.set(key, value);
        });

        router.get(
            `${route('admin.activity-logs.index')}${params.toString() ? `?${params.toString()}` : ''}`,
            {},
            {
                preserveState: true,
                preserveScroll: true,
                onStart: () => setLoading(true),
                onFinish: () => setLoading(false),
            },
        );
    };

    const applyFilters = (event: React.FormEvent) => {
        event.preventDefault();
        visit({ search, action, customer_id: customerId, from, to });
    };

    const resetFilters = () => {
        setSearch('');
        setAction('');
        setCustomerId('');
        setFrom('');
        setTo('');
        visit({});
    };

    const removeFilter = (key: keyof FilterValues) => {
        // Dihapus dari filter yang sedang berlaku, bukan dari isian yang
        // belum diterapkan, agar perubahan lain tetap menunggu tombol Terapkan.
        const next: FilterValues = { ...filters };
        next[key] = '';

        if (key === 'search') setSearch('');
        if (key === 'action') setAction('');
        if (key === 'customer_id') setCustomerId('');
        if (key === 'from') setFrom('');
        if (key === 'to') setTo('');

        visit(next);
    };

    const customerName = customers.find((customer) => String(customer.id) === filters.customer_id)?.name;
    const actionName = actionOptions.find((option) => option.value === filters.action)?.label;
    const hasFilters = Object.values(filters).some(Boolean);

    const activeFilters: Array<{ key: keyof FilterValues; label: string }> = [];
    if (filters.search) activeFilters.push({ key: 'search', label: `Pencarian: ${filters.search}` });
    if (filters.action) activeFilters.push({ key: 'action', label: actionName ?? filters.action });
    if (filters.customer_id)
        activeFilters.push({
            key: 'customer_id',
            label: customerName ?? `Pelanggan #${filters.customer_id}`,
        });
    if (filters.from) activeFilters.push({ key: 'from', label: `Dari ${formatDate(filters.from)}` });
    if (filters.to) activeFilters.push({ key: 'to', label: `Sampai ${formatDate(filters.to)}` });

    return (
        <AdminLayout title="Riwayat Aktivitas">
            <Head title="Riwayat Aktivitas | NDS Admin" />

            <div className="mb-6">
                <h1 className="text-xl font-bold text-navy sm:text-2xl">Riwayat Aktivitas</h1>
                <p className="mt-1 text-xs text-body-text">
                    Login, perubahan password, penguncian akun, dan pemutusan sesi. Hanya dapat diakses Admin.
                </p>
            </div>

            <form
                onSubmit={applyFilters}
                role="search"
                aria-label="Filter riwayat aktivitas"
                className="mb-4 rounded-2xl border border-border-soft bg-white p-4 shadow-subtle sm:p-5"
            >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-12 xl:items-end">
                    <div className="sm:col-span-2 xl:col-span-4">
                        <label htmlFor="activity-search" className="label">
                            Cari
                        </label>
                        <div className="relative">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-body-text" />
                            <input
                                id="activity-search"
                                type="search"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="Deskripsi, nama, email, atau username"
                                className="input py-2 pl-9 text-xs"
                            />
                        </div>
                    </div>

                    <div className="xl:col-span-3">
                        <label htmlFor="activity-action" className="label">
                            Jenis aktivitas
                        </label>
                        <select
                            id="activity-action"
                            value={action}
                            onChange={(event) => setAction(event.target.value)}
                            className="input py-2 text-xs"
                        >
                            <option value="">Semua jenis aktivitas</option>
                            {actionOptions.map((option) => (
                                <option key={option.value} value={option.value}>
                                    {option.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="xl:col-span-3">
                        <label htmlFor="activity-customer" className="label">
                            Pelanggan
                        </label>
                        <select
                            id="activity-customer"
                            value={customerId}
                            onChange={(event) => setCustomerId(event.target.value)}
                            className="input py-2 text-xs"
                        >
                            <option value="">Semua pelanggan</option>
                            {customers.map((customer) => (
                                <option key={customer.id} value={customer.id}>
                                    {customer.name}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="sm:col-span-2 xl:col-span-2">
                        <button type="submit" className="btn-primary min-h-11 w-full text-xs">
                            Terapkan Filter
                        </button>
                    </div>

                    <div className="xl:col-span-3">
                        <label htmlFor="activity-from" className="label">
                            Dari tanggal
                        </label>
                        <input
                            id="activity-from"
                            type="date"
                            value={from}
                            onChange={(event) => setFrom(event.target.value)}
                            className="input py-2 text-xs"
                        />
                    </div>

                    <div className="xl:col-span-3">
                        <label htmlFor="activity-to" className="label">
                            Sampai tanggal
                        </label>
                        <input
                            id="activity-to"
                            type="date"
                            value={to}
                            onChange={(event) => setTo(event.target.value)}
                            className="input py-2 text-xs"
                        />
                    </div>

                    <div className="sm:col-span-2 xl:col-span-6 xl:flex xl:justify-end">
                        <button
                            type="button"
                            onClick={resetFilters}
                            className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-border-soft bg-white px-3 text-xs font-semibold text-navy transition-colors hover:bg-navy/5 xl:w-auto"
                        >
                            Reset Filter
                        </button>
                    </div>
                </div>

                {activeFilters.length > 0 && (
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border-soft pt-3">
                        <span className="text-[11px] font-semibold text-body-text">Filter aktif</span>
                        {activeFilters.map((filter) => (
                            <span
                                key={filter.key}
                                className="inline-flex items-center gap-1 rounded-md bg-electric-light py-1 pl-2 pr-1 text-[11px] font-medium text-navy"
                            >
                                {filter.label}
                                <button
                                    type="button"
                                    onClick={() => removeFilter(filter.key)}
                                    aria-label={`Hapus filter ${filter.label}`}
                                    className="rounded p-0.5 text-navy/70 transition-colors hover:bg-navy/10 hover:text-navy"
                                >
                                    <X className="h-3 w-3" />
                                </button>
                            </span>
                        ))}
                    </div>
                )}
            </form>

            <section className="rounded-2xl border border-border-soft bg-white shadow-subtle">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-soft px-4 py-3 sm:px-5">
                    <p className="text-xs text-body-text">
                        {logs.total > 0 ? (
                            <>
                                Menampilkan <span className="font-semibold text-navy">{logs.from}</span> sampai{' '}
                                <span className="font-semibold text-navy">{logs.to}</span> dari{' '}
                                <span className="font-semibold text-navy">{logs.total}</span> aktivitas
                            </>
                        ) : (
                            'Tidak ada aktivitas untuk filter ini.'
                        )}
                    </p>
                    {loading && (
                        <p role="status" className="flex items-center gap-1.5 text-[11px] font-medium text-tech-blue">
                            <span className="h-3 w-3 animate-spin rounded-full border-2 border-tech-blue/30 border-t-tech-blue" />
                            Memuat aktivitas
                        </p>
                    )}
                </div>

                <div className={`overflow-x-auto transition-opacity ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
                    <table className="table-modern">
                        <thead>
                            <tr>
                                <th>Waktu</th>
                                <th>Aktivitas</th>
                                <th>Pelanggan</th>
                                <th>Pelaku</th>
                                <th>IP</th>
                            </tr>
                        </thead>
                        <tbody>
                            {logs.data.length > 0 ? (
                                logs.data.map((log) => (
                                    <tr key={log.id}>
                                        <td className="whitespace-nowrap text-xs">{formatDateTime(log.created_at)}</td>
                                        <td>
                                            <div className="max-w-md">
                                                <p className="text-xs font-semibold text-navy">{log.action_label}</p>
                                                <p className="mt-0.5 break-words text-xs text-body-text">
                                                    {log.description}
                                                </p>
                                            </div>
                                        </td>
                                        <td>
                                            {log.customer ? (
                                                <>
                                                    <p className="text-xs font-semibold text-navy">{log.customer.name}</p>
                                                    <p className="text-[11px] text-body-text">{log.customer.email}</p>
                                                </>
                                            ) : (
                                                <span className="text-xs text-body-text">-</span>
                                            )}
                                        </td>
                                        <td className="text-xs">{log.actor ?? '-'}</td>
                                        <td className="whitespace-nowrap font-mono text-[11px]">{log.ip_address ?? '-'}</td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan={5}>
                                        <div className="py-12 text-center">
                                            <Activity className="mx-auto mb-3 h-9 w-9 text-body-text/30" />
                                            <p className="text-sm font-semibold text-navy">
                                                {hasFilters ? 'Tidak ada aktivitas yang cocok.' : 'Belum ada aktivitas tercatat.'}
                                            </p>
                                            <p className="mt-1 text-xs text-body-text">
                                                {hasFilters
                                                    ? 'Ubah kata kunci, jenis aktivitas, atau rentang tanggal.'
                                                    : 'Aktivitas login dan perubahan akun pelanggan akan muncul di sini.'}
                                            </p>
                                            {hasFilters && (
                                                <button
                                                    type="button"
                                                    onClick={resetFilters}
                                                    className="mt-4 inline-flex min-h-10 items-center justify-center rounded-lg border border-border-soft px-3 text-xs font-semibold text-navy transition-colors hover:bg-navy/5"
                                                >
                                                    Reset Filter
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                {logs.last_page > 1 && (
                    <div className="border-t border-border-soft px-4 pb-4 sm:px-5">
                        <Pagination
                            meta={{
                                current_page: logs.current_page,
                                last_page: logs.last_page,
                                total: logs.total,
                                from: logs.from ?? undefined,
                                to: logs.to ?? undefined,
                            }}
                        />
                    </div>
                )}
            </section>
        </AdminLayout>
    );
}
