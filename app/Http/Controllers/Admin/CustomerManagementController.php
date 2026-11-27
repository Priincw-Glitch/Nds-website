<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AccountLockEvent;
use App\Models\ActivityLog;
use App\Models\CustomerProfile;
use App\Models\CustomerRegistration;
use App\Models\Notification;
use App\Models\PromoPurchase;
use App\Models\User;
use App\Support\AccountLockReason;
use App\Support\PasswordPolicy;
use App\Support\PasswordResetLink;
use App\Support\UserSessionManager;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password as PasswordRules;
use Inertia\Inertia;

class CustomerManagementController extends Controller
{
    /**
     * Display customer list
     */
    public function index(Request $request)
    {
        $query = User::where('role', 'customer')
            ->with('customerProfile');

        // Search
        if ($request->filled('search')) {
            $query->where(function($q) use ($request) {
                $q->where('name', 'like', '%' . $request->search . '%')
                  ->orWhere('email', 'like', '%' . $request->search . '%')
                  ->orWhere('username', 'like', '%' . $request->search . '%')
                  ->orWhere('phone', 'like', '%' . $request->search . '%');
            });
        }

        // Filter by status
        if ($request->filled('status')) {
            $query->where('status', $request->status);
        }

        $customers = $query->orderBy('created_at', 'desc')->paginate(15);

        return Inertia::render('Admin/Customers/Index', [
            'customers' => $customers,
            'filters' => $request->only(['search', 'status']),
        ]);
    }

    /**
     * Show customer detail
     */
    public function show(User $customer)
    {
        if ($customer->role !== 'customer') {
            abort(404);
        }

        $customer->load([
            'customerProfile',
            'promoPurchases.promo.category',
            'customerServices.service',
            'supportTickets' => function($query) {
                $query->orderBy('created_at', 'desc')->limit(10);
            },
        ]);

        return Inertia::render('Admin/Customers/Show', [
            'customer' => $customer,
            'activityLogs' => $this->recentActivityFor($customer),
            'purchases' => $this->purchasesFor($customer),
            'sessions' => UserSessionManager::forUser($customer),
            'lockEvents' => $customer->accountLockEvents()
                ->with('admin:id,name')
                ->limit(30)
                ->get()
                ->map(fn (AccountLockEvent $event) => [
                    'id' => $event->id,
                    'action' => $event->action,
                    'reason_code' => $event->reason_code,
                    'reason' => $event->reason,
                    'note' => $event->note,
                    'admin' => $event->admin?->name,
                    'created_at' => $event->created_at?->toIso8601String(),
                ]),
            'lockReasons' => AccountLockReason::REASONS,
            'passwordChangeAvailableAt' => $customer->selfPasswordChangeAvailableAt()?->toIso8601String(),
        ]);
    }

    /**
     * Delapan aktivitas terbaru pelanggan untuk panel Detail Pelanggan.
     * Dibatasi di query, bukan dipotong di sisi klien, supaya halaman tidak
     * pernah memuat seluruh riwayat aktivitas.
     */
    protected function recentActivityFor(User $customer): array
    {
        return $customer->activityLogs()
            ->with('actor:id,name')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(8)
            ->get()
            ->map(fn (ActivityLog $log) => [
                'id' => $log->id,
                'action' => $log->action,
                'action_label' => ActivityLog::labelFor($log->action),
                'description' => $log->description,
                'actor' => $log->actor?->name,
                'created_at' => $log->created_at?->toIso8601String(),
            ])
            ->all();
    }

    /**
     * Promo yang dibeli customer, dipetakan ke bentuk yang dipakai UI.
     */
    protected function purchasesFor(User $customer): array
    {
        return $customer->promoPurchases
            ->map(fn ($p) => [
                'id' => $p->id,
                'promo' => $p->promo ? [
                    'id' => $p->promo->id,
                    'title' => $p->promo->title,
                    'image' => $p->promo->image,
                    'description' => $p->promo->description,
                    'category' => $p->promo->category ? ['id' => $p->promo->category->id, 'name' => $p->promo->category->name] : null,
                    'discount_type' => $p->promo->discount_type,
                    'original_price' => $p->promo->original_price,
                    'discount_percentage' => $p->promo->discount_percentage,
                    'discount_amount' => $p->promo->discount_amount,
                    'final_price' => $p->promo->final_price,
                ] : null,
                'purchase_date' => $p->purchase_date?->toDateString(),
                'status' => $p->status,
                'notes' => $p->notes,
            ])
            ->all();
    }

    /**
     * Daftar promo aktif untuk pemilihan di form pembuatan Customer.
     * Sumber data sama dengan halaman Promo & Diskon (tabel promos).
     */
    public function create()
    {
        $promos = \App\Models\Promo::active()
            ->with('category')
            ->orderBy('sort_order')
            ->orderBy('title')
            ->get(['id', 'title', 'service_category_id', 'discount_type', 'original_price', 'discount_percentage', 'discount_amount', 'final_price', 'is_active', 'start_date', 'end_date']);

        return Inertia::render('Admin/Customers/Create', [
            'promos' => $promos,
            'nextCustomerCode' => $this->nextCustomerCode(),
        ]);
    }

    /**
     * Create customer account manually
     */
    public function store(Request $request)
    {
        $request->validate([
            'name' => 'required|string|max:255',
            'email' => 'required|string|email|max:255|unique:users',
            'username' => ['required', 'string', 'min:3', 'max:50', 'alpha_dash', 'unique:users,username'],
            'password' => ['required', 'confirmed', PasswordRules::defaults()],
            'phone' => 'nullable|string|max:20',
            'address' => 'nullable|string',
            'city' => 'nullable|string|max:255',
            'province' => 'nullable|string|max:255',
            'postal_code' => 'nullable|string|max:10',
            'status' => 'required|in:active,inactive',
            'promo_id' => 'nullable|exists:promos,id',
            'purchase_date' => 'nullable|required_with:promo_id|date',
            'purchase_status' => 'nullable|required_with:promo_id|in:pending,paid,cancelled',
            'purchase_notes' => 'nullable|string',
        ]);

        DB::beginTransaction();

        try {
            // Password awal ditentukan manual oleh Admin dan langsung di-hash
            // oleh cast `hashed` pada model User. Role selalu `customer`.
            $user = User::create([
                'name' => $request->name,
                'email' => $request->email,
                'username' => $request->username,
                'phone' => $request->phone,
                'password' => $request->password,
                'role' => 'customer',
                'status' => $request->status,
                'status_changed_at' => now(),
                'status_changed_by' => $request->user()->id,
                'last_self_password_change_at' => null,
            ]);

            // Create customer profile with unique customer code
            $code = CustomerProfile::where('customer_code', 'like', 'USER%')
                ->selectRaw("MAX(CAST(SUBSTRING(customer_code, 5) AS UNSIGNED)) as max_seq")
                ->value('max_seq');
            $customerCode = 'USER' . str_pad((string) ((int) ($code ?? 0) + 1), 3, '0', STR_PAD_LEFT);

            CustomerProfile::create([
                'user_id' => $user->id,
                'customer_code' => $customerCode,
                'address' => $request->address,
                'city' => $request->city,
                'province' => $request->province,
                'postal_code' => $request->postal_code,
            ]);

            // Promo yang dipilih Admin saat pembuatan akun
            if ($request->filled('promo_id')) {
                PromoPurchase::create([
                    'user_id' => $user->id,
                    'promo_id' => $request->promo_id,
                    'purchase_date' => $request->purchase_date,
                    'status' => $request->purchase_status,
                    'notes' => $request->purchase_notes,
                ]);
            }

            Notification::create([
                'user_id' => $user->id,
                'type' => 'account_activated',
                'title' => 'Akun Anda Telah Dibuat',
                'message' => 'Akun pelanggan Anda telah dibuat oleh admin NDS. Gunakan email atau username serta password awal yang diberikan admin untuk masuk.',
            ]);

            ActivityLog::record(
                'customer_created',
                "Admin membuat akun pelanggan: {$user->name}",
                $user,
                ['status' => $user->status],
                $request->user(),
                $request,
            );

            DB::commit();

            return redirect()->route('admin.customers.show', $user)->with(
                'success',
                'Akun pelanggan berhasil dibuat. Sampaikan email/username dan password awal kepada pelanggan melalui kanal yang aman.'
            );

        } catch (\Exception $e) {
            DB::rollBack();
            return back()->with('error', 'Terjadi kesalahan saat membuat akun pelanggan.');
        }
    }

    /**
     * Update customer
     */
    public function update(Request $request, User $customer)
    {
        if ($customer->role !== 'customer') {
            abort(404);
        }

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'phone' => 'nullable|string|max:20',
            'status' => ['required', Rule::in(['active', 'inactive', 'locked'])],
            'lock_reason_code' => [
                'nullable',
                'string',
                Rule::in(AccountLockReason::codes()),
                Rule::requiredIf($request->input('status') === 'locked'),
            ],
            'lock_reason_other' => [
                'nullable',
                'string',
                'max:1000',
                Rule::requiredIf(
                    $request->input('status') === 'locked'
                    && $request->input('lock_reason_code') === AccountLockReason::OTHER
                ),
            ],
            'lock_note' => 'nullable|string|max:2000',
            'address' => 'nullable|string',
            'city' => 'nullable|string|max:255',
            'province' => 'nullable|string|max:255',
            'postal_code' => 'nullable|string|max:10',
        ]);

        $oldStatus = $customer->status;
        $oldReasonCode = $customer->lock_reason_code;
        $oldReason = $customer->lock_reason;
        $reasonChanged = false;
        $newStatus = $validated['status'];
        $reasonCode = $newStatus === 'locked' ? $validated['lock_reason_code'] : null;
        $reason = null;

        if ($newStatus === 'locked') {
            $reason = $reasonCode === AccountLockReason::OTHER
                ? trim((string) $validated['lock_reason_other'])
                : AccountLockReason::label($reasonCode);
        }

        DB::beginTransaction();

        try {
            $customer->name = $validated['name'];
            $customer->phone = $validated['phone'] ?? null;

            if ($newStatus !== $oldStatus) {
                $customer->status = $newStatus;
                $customer->status_changed_at = now();
                $customer->status_changed_by = $request->user()->id;

                if ($newStatus === 'locked') {
                    $customer->locked_at = now();
                    $customer->lock_reason_code = $reasonCode;
                    $customer->lock_reason = $reason;
                    $customer->lock_note = $validated['lock_note'] ?? null;
                } else {
                    // Alasan sebelumnya tetap tersimpan di account_lock_events.
                    $customer->locked_at = null;
                    $customer->lock_reason_code = null;
                    $customer->lock_reason = null;
                    $customer->lock_note = null;
                }
            } elseif ($newStatus === 'locked' && $reasonCode !== null) {
                $reasonChanged = $reasonCode !== $oldReasonCode || $reason !== $oldReason;
                $customer->lock_reason_code = $reasonCode;
                $customer->lock_reason = $reason;
                $customer->lock_note = $validated['lock_note'] ?? $customer->lock_note;

                if ($reasonChanged) {
                    AccountLockEvent::create([
                        'user_id' => $customer->id,
                        'admin_id' => $request->user()->id,
                        'action' => 'reason_updated',
                        'reason_code' => $reasonCode,
                        'reason' => $reason,
                        'note' => $validated['lock_note'] ?? null,
                    ]);
                }
            }

            $customer->save();

            CustomerProfile::updateOrCreate(
                ['user_id' => $customer->id],
                [
                    'address' => $validated['address'] ?? null,
                    'city' => $validated['city'] ?? null,
                    'province' => $validated['province'] ?? null,
                    'postal_code' => $validated['postal_code'] ?? null,
                ]
            );

            if ($newStatus === 'locked' && $oldStatus !== 'locked') {
                AccountLockEvent::create([
                    'user_id' => $customer->id,
                    'admin_id' => $request->user()->id,
                    'action' => 'locked',
                    'reason_code' => $reasonCode,
                    'reason' => $reason,
                    'note' => $validated['lock_note'] ?? null,
                ]);

                // Akun terkunci: seluruh sesi web dan token mobile berakhir.
                $customer->terminateAllAuthentication();

                ActivityLog::record(
                    'account_locked',
                    "Admin mengunci akun pelanggan: {$customer->name}",
                    $customer,
                    ['reason_code' => $reasonCode, 'reason' => $reason],
                    $request->user(),
                    $request,
                );
            } elseif ($oldStatus === 'locked' && $newStatus !== 'locked') {
                ActivityLog::record(
                    'account_unlocked',
                    "Admin membuka kunci akun pelanggan: {$customer->name}",
                    $customer,
                    ['new_status' => $newStatus, 'previous_reason' => $oldReason],
                    $request->user(),
                    $request,
                );
            } elseif ($newStatus !== $oldStatus) {
                ActivityLog::record(
                    'account_status_changed',
                    "Admin mengubah status akun pelanggan: {$customer->name} ({$oldStatus} -> {$newStatus})",
                    $customer,
                    ['from' => $oldStatus, 'to' => $newStatus],
                    $request->user(),
                    $request,
                );
            } else {
                ActivityLog::record(
                    'customer_updated',
                    "Admin memperbarui data pelanggan: {$customer->name}",
                    $customer,
                    [],
                    $request->user(),
                    $request,
                );
            }

            if ($newStatus === 'locked' && $oldStatus === 'locked' && $reasonChanged) {
                ActivityLog::record(
                    'lock_reason_updated',
                    "Admin mengubah alasan penguncian akun: {$customer->name}",
                    $customer,
                    ['reason_code' => $reasonCode, 'reason' => $reason],
                    $request->user(),
                    $request,
                );
            }

            DB::commit();
        } catch (\Exception $e) {
            DB::rollBack();

            return back()->with('error', 'Terjadi kesalahan saat memperbarui data pelanggan.');
        }

        return back()->with('success', 'Data pelanggan berhasil diperbarui.');
    }

    /**
     * Reset password oleh Admin. Tidak mengubah jatah perubahan password
     * mandiri Customer, dan mengakhiri seluruh sesi serta token.
     */
    public function resetPassword(Request $request, User $customer)
    {
        if ($customer->role !== 'customer') {
            abort(404);
        }

        $validated = $request->validate([
            'password' => ['required', 'confirmed', PasswordRules::defaults()],
        ]);

        DB::beginTransaction();

        try {
            $customer->forceFill([
                'password' => Hash::make($validated['password']),
                'last_admin_password_reset_at' => now(),
                'last_admin_password_reset_by' => $request->user()->id,
            ])->save();

            $customer->terminateAllAuthentication();

            ActivityLog::record(
                'admin_password_reset',
                "Admin mereset password pelanggan: {$customer->name}",
                $customer,
                ['admin_id' => $request->user()->id],
                $request->user(),
                $request,
            );

            DB::commit();
        } catch (\Exception $e) {
            DB::rollBack();

            return back()->with('error', 'Terjadi kesalahan saat mereset password pelanggan.');
        }

        return back()->with('success', 'Password pelanggan berhasil direset. Seluruh sesi dan token pelanggan telah diakhiri.');
    }

    /**
     * Akhiri satu sesi web milik Customer dari Admin Panel.
     */
    public function destroySession(Request $request, User $customer, string $session)
    {
        if ($customer->role !== 'customer') {
            abort(404);
        }

        $row = UserSessionManager::findForUser($customer, $session);

        if (! $row) {
            abort(404);
        }

        UserSessionManager::terminate($customer, $session);

        ActivityLog::record(
            'session_terminated',
            "Admin mengakhiri sesi perangkat pelanggan: {$customer->name}",
            $customer,
            ['device' => \App\Support\DeviceInfo::label($row->user_agent)],
            $request->user(),
            $request,
        );

        return back()->with('success', 'Sesi perangkat berhasil diakhiri.');
    }

    /**
     * Delete customer
     */
    public function destroy(User $customer)
    {
        if ($customer->role !== 'customer') {
            abort(404);
        }

        $name = $customer->name;
        
        // Log before delete
        ActivityLog::log('customer_deleted', "Admin deleted customer: {$name}", $customer);

        $customer->delete();

        return redirect()->route('admin.customers.index')
            ->with('success', 'Pelanggan berhasil dihapus.');
    }

    /**
     * Kirim ulang tautan pembuatan kata sandi dari halaman detail pelanggan.
     */
    public function sendPasswordLink(User $customer)
    {
        if ($customer->role !== 'customer') {
            abort(404);
        }

        $sent = $this->sendPasswordSetupLink($customer);

        ActivityLog::log('password_link_sent', "Admin mengirim tautan pembuatan kata sandi: {$customer->name}", $customer);

        return $sent
            ? back()->with('success', "Tautan pembuatan kata sandi dikirim ke {$customer->email}.")
            : back()->with('error', 'Tautan gagal dikirim. Periksa konfigurasi email (SMTP) lalu coba lagi.');
    }

    /**
     * Tautan reset sekali pakai dengan masa berlaku dari password broker
     * (default 60 menit). Kata sandi tidak pernah dibuat, dikirim, atau disimpan
     * dalam bentuk terbaca.
     */
    protected function sendPasswordSetupLink(User $user): bool
    {
        // Jalur pengiriman dipinjam dari helper lupa password agar perilaku
        // SMTP dan pembersihan token identik di kedua alur.
        $status = PasswordResetLink::send($user->email);

        // Throttled berarti tautan sebelumnya masih berlaku.
        return $status !== null
            && in_array($status, [Password::RESET_LINK_SENT, Password::RESET_THROTTLED], true);
    }

    /**
     * Username unik dari awalan email untuk jalur pendaftaran lama.
     */
    protected function uniqueUsername(string $base): string
    {
        $base = Str::slug($base, '_') ?: 'customer';
        $candidate = $base;
        $suffix = 1;

        while (User::where('username', $candidate)->exists()) {
            $candidate = $base . '_' . $suffix;
            $suffix++;
        }

        return $candidate;
    }

    /**
     * Customer ID berikutnya (USER001, USER002, ...) dihitung di database
     * dalam transaksi yang sama dengan pembuatan akun, jadi tidak mungkin duplikat.
     */
    protected function nextCustomerCode(): string
    {
        $maxSeq = (int) (\App\Models\CustomerProfile::where('customer_code', 'like', 'USER%')
            ->selectRaw("MAX(CAST(SUBSTRING(customer_code, 5) AS UNSIGNED)) as max_seq")
            ->value('max_seq') ?? 0);

        return 'USER' . str_pad((string) ($maxSeq + 1), 3, '0', STR_PAD_LEFT);
    }

    /**
     * Display customer registrations
     */
    public function registrations(Request $request)
    {
        $query = CustomerRegistration::with('service');

        // Filter by status
        if ($request->filled('status')) {
            $query->where('status', $request->status);
        }

        $registrations = $query->orderBy('created_at', 'desc')->paginate(15);

        return Inertia::render('Admin/Customers/Registrations', [
            'registrations' => $registrations,
            'filters' => $request->only(['status']),
        ]);
    }

    /**
     * Approve registration
     */
    public function approveRegistration(Request $request, CustomerRegistration $registration)
    {
        if ($registration->status !== 'pending') {
            return back()->with('error', 'Pendaftaran ini sudah diproses.');
        }

        DB::beginTransaction();

        try {
            // Kata sandi acak tanpa pernah ditampilkan; pelanggan memakai tautan reset.
            $user = User::create([
                'name' => $registration->name,
                'email' => $registration->email,
                'username' => $this->uniqueUsername(Str::before($registration->email, '@')),
                'phone' => $registration->phone,
                'password' => Hash::make(Str::random(40)),
                'role' => 'customer',
                'status' => 'active',
                'status_changed_at' => now(),
                'status_changed_by' => $request->user()->id,
            ]);

            // Create customer profile
            CustomerProfile::create([
                'user_id' => $user->id,
                'address' => $registration->address,
                'city' => $registration->city,
                'province' => $registration->province,
                'postal_code' => $registration->postal_code,
                'notes' => $registration->notes,
            ]);

            // Update registration status
            $registration->update([
                'status' => 'approved',
                'approved_by' => $request->user()->id,
                'approved_at' => now(),
            ]);

            // Create notification for customer
            Notification::create([
                'user_id' => $user->id,
                'type' => 'account_activated',
                'title' => 'Akun Anda Telah Diaktifkan',
                'message' => 'Selamat! Pendaftaran Anda telah disetujui. Buka tautan pembuatan kata sandi yang kami kirim ke email Anda untuk mulai masuk ke portal pelanggan.',
            ]);

            // Log activity
            ActivityLog::log('registration_approved', "Admin approved registration: {$registration->name}", $registration);

            DB::commit();

            $invited = $this->sendPasswordSetupLink($user);

            return back()->with(
                $invited ? 'success' : 'error',
                $invited
                    ? "Pendaftaran berhasil disetujui. Tautan pembuatan kata sandi telah dikirim ke {$user->email}."
                    : 'Pendaftaran disetujui, tetapi email tautan kata sandi gagal dikirim. Periksa konfigurasi email lalu kirim ulang dari halaman pelanggan.'
            );

        } catch (\Exception $e) {
            DB::rollBack();
            return back()->with('error', 'Terjadi kesalahan saat menyetujui pendaftaran.');
        }
    }

    /**
     * Reject registration
     */
    public function rejectRegistration(Request $request, CustomerRegistration $registration)
    {
        $request->validate([
            'rejection_reason' => 'required|string',
        ]);

        if ($registration->status !== 'pending') {
            return back()->with('error', 'Pendaftaran ini sudah diproses.');
        }

        $registration->update([
            'status' => 'rejected',
            'rejection_reason' => $request->rejection_reason,
            'approved_by' => $request->user()->id,
            'approved_at' => now(),
        ]);

        // Log activity
        ActivityLog::log('registration_rejected', "Admin rejected registration: {$registration->name}", $registration);

        // Note: In production, send email notification
        return back()->with('success', 'Pendaftaran berhasil ditolak.');
    }
}
