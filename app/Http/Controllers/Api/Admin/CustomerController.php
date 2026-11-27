<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\CustomerResource;
use App\Http\Resources\UserResource;
use App\Models\AccountLockEvent;
use App\Models\ActivityLog;
use App\Models\CustomerProfile;
use App\Models\CustomerRegistration;
use App\Models\Notification;
use App\Models\PromoPurchase;
use App\Models\User;
use App\Support\AccountLockReason;
use App\Support\DeviceInfo;
use App\Support\PasswordResetLink;
use App\Support\UserSessionManager;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password as PasswordRules;

/**
 * Manajemen pelanggan via aplikasi mobile admin. Alur pembuatan akun
 * (tanpa kata sandi, tautan sekali pakai via email) identik dengan
 * CustomerManagementController web.
 */
class CustomerController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = User::where('role', 'customer')->with('customerProfile');

        if ($request->filled('q')) {
            $q = trim($request->input('q'));
            $query->where(function ($builder) use ($q) {
                $builder->where('name', 'like', "%{$q}%")
                    ->orWhere('email', 'like', "%{$q}%")
                    ->orWhere('phone', 'like', "%{$q}%");
            });
        }

        if ($request->filled('status')) {
            $query->where('status', $request->input('status'));
        }

        $customers = $query->orderByDesc('created_at')
            ->paginate($request->integer('per_page', 15) ?: 15);

        return response()->json([
            'data' => CustomerResource::collection($customers->items()),
            'meta' => [
                'current_page' => $customers->currentPage(),
                'last_page' => $customers->lastPage(),
                'per_page' => $customers->perPage(),
                'total' => $customers->total(),
            ],
        ]);
    }

    public function show(User $customer): JsonResponse
    {
        if ($customer->role !== 'customer') {
            return response()->json(['message' => 'Data pelanggan tidak ditemukan.'], 404);
        }

        $customer->load([
            'customerProfile',
            'promoPurchases.promo.category',
            'customerServices.service',
            'supportTickets' => fn ($query) => $query->orderByDesc('created_at')->limit(10),
            'activityLogs' => fn ($query) => $query->orderByDesc('created_at')->limit(20),
        ]);

        return response()->json(['data' => new CustomerResource($customer)]);
    }

    public function store(Request $request): JsonResponse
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
            // Password awal manual dari Admin; role selalu customer.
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
            ]);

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
                "Admin membuat akun pelanggan via mobile: {$user->name}",
                $user,
                ['status' => $user->status],
                $request->user(),
                $request,
            );

            DB::commit();
        } catch (\Exception $e) {
            DB::rollBack();
            return response()->json(['message' => 'Terjadi kesalahan saat membuat akun pelanggan.'], 500);
        }

        return response()->json([
            'message' => 'Akun pelanggan berhasil dibuat. Sampaikan email/username dan password awal melalui kanal yang aman.',
            'data' => new CustomerResource($user->load('customerProfile')),
        ], 201);
    }

    public function update(Request $request, User $customer): JsonResponse
    {
        if ($customer->role !== 'customer') {
            return response()->json(['message' => 'Data pelanggan tidak ditemukan.'], 404);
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
                    $customer->locked_at = null;
                    $customer->lock_reason_code = null;
                    $customer->lock_reason = null;
                    $customer->lock_note = null;
                }
            } elseif ($newStatus === 'locked' && $reasonCode !== null) {
                $reasonChanged = $reasonCode !== $oldReasonCode || $reason !== $customer->lock_reason;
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

                $customer->terminateAllAuthentication();

                ActivityLog::record(
                    'account_locked',
                    "Admin mengunci akun pelanggan via mobile: {$customer->name}",
                    $customer,
                    ['reason_code' => $reasonCode, 'reason' => $reason],
                    $request->user(),
                    $request,
                );
            } elseif ($oldStatus === 'locked' && $newStatus !== 'locked') {
                ActivityLog::record(
                    'account_unlocked',
                    "Admin membuka kunci akun pelanggan via mobile: {$customer->name}",
                    $customer,
                    ['new_status' => $newStatus],
                    $request->user(),
                    $request,
                );
            } elseif ($newStatus !== $oldStatus) {
                ActivityLog::record(
                    'account_status_changed',
                    "Admin mengubah status akun pelanggan via mobile: {$customer->name} ({$oldStatus} -> {$newStatus})",
                    $customer,
                    ['from' => $oldStatus, 'to' => $newStatus],
                    $request->user(),
                    $request,
                );
            } else {
                ActivityLog::record(
                    'customer_updated',
                    "Admin memperbarui data pelanggan via mobile: {$customer->name}",
                    $customer,
                    [],
                    $request->user(),
                    $request,
                );
            }

            DB::commit();
        } catch (\Exception $e) {
            DB::rollBack();

            return response()->json(['message' => 'Terjadi kesalahan saat memperbarui data pelanggan.'], 500);
        }

        return response()->json([
            'message' => 'Data pelanggan berhasil diperbarui.',
            'data' => new CustomerResource($customer->fresh()->load('customerProfile')),
        ]);
    }

    public function resetPassword(Request $request, User $customer): JsonResponse
    {
        if ($customer->role !== 'customer') {
            return response()->json(['message' => 'Data pelanggan tidak ditemukan.'], 404);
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
                "Admin mereset password pelanggan via mobile: {$customer->name}",
                $customer,
                ['admin_id' => $request->user()->id],
                $request->user(),
                $request,
            );

            DB::commit();
        } catch (\Exception $e) {
            DB::rollBack();

            return response()->json(['message' => 'Terjadi kesalahan saat mereset password pelanggan.'], 500);
        }

        return response()->json(['message' => 'Password pelanggan berhasil direset. Seluruh sesi dan token telah diakhiri.']);
    }

    public function sessions(Request $request, User $customer): JsonResponse
    {
        if ($customer->role !== 'customer') {
            return response()->json(['message' => 'Data pelanggan tidak ditemukan.'], 404);
        }

        return response()->json(['data' => UserSessionManager::forUser($customer)]);
    }

    public function destroySession(Request $request, User $customer, string $session): JsonResponse
    {
        if ($customer->role !== 'customer') {
            return response()->json(['message' => 'Data pelanggan tidak ditemukan.'], 404);
        }

        $row = UserSessionManager::findForUser($customer, $session);

        if (! $row) {
            return response()->json(['message' => 'Sesi tidak ditemukan.'], 404);
        }

        UserSessionManager::terminate($customer, $session);

        ActivityLog::record(
            'session_terminated',
            "Admin mengakhiri sesi perangkat pelanggan via mobile: {$customer->name}",
            $customer,
            ['device' => DeviceInfo::label($row->user_agent)],
            $request->user(),
            $request,
        );

        return response()->json(['message' => 'Sesi perangkat berhasil diakhiri.']);
    }

    public function destroy(User $customer): JsonResponse
    {
        if ($customer->role !== 'customer') {
            return response()->json(['message' => 'Data pelanggan tidak ditemukan.'], 404);
        }

        ActivityLog::log('customer_deleted', "Admin deleted customer via mobile: {$customer->name}", $customer);
        $customer->delete();

        return response()->json(['message' => 'Pelanggan berhasil dihapus.']);
    }

    public function sendPasswordLink(User $customer): JsonResponse
    {
        if ($customer->role !== 'customer') {
            return response()->json(['message' => 'Data pelanggan tidak ditemukan.'], 404);
        }

        $sent = $this->sendPasswordSetupLink($customer);

        ActivityLog::log('password_link_sent', "Admin mengirim tautan pembuatan kata sandi via mobile: {$customer->name}", $customer);

        return response()->json([
            'message' => $sent
                ? "Tautan pembuatan kata sandi dikirim ke {$customer->email}."
                : 'Tautan gagal dikirim. Periksa konfigurasi email (SMTP) lalu coba lagi.',
            'email_sent' => $sent,
        ]);
    }

    /**
     * Pendaftaran mandiri dari website yang menunggu persetujuan admin.
     */
    public function registrations(Request $request): JsonResponse
    {
        $query = CustomerRegistration::with('service');

        if ($request->filled('status')) {
            $query->where('status', $request->input('status'));
        }

        $registrations = $query->orderByDesc('created_at')
            ->paginate($request->integer('per_page', 15) ?: 15);

        return response()->json([
            'data' => $registrations->through(fn ($r) => [
                'id' => $r->id,
                'name' => $r->name,
                'email' => $r->email,
                'phone' => $r->phone,
                'address' => $r->address,
                'city' => $r->city,
                'province' => $r->province,
                'postal_code' => $r->postal_code,
                'service' => $r->service ? ['id' => $r->service->id, 'name' => $r->service->name] : null,
                'service_details' => $r->service_details,
                'notes' => $r->notes,
                'status' => $r->status,
                'rejection_reason' => $r->rejection_reason,
                'created_at' => $r->created_at?->toIso8601String(),
            ])->toArray(),
            'meta' => [
                'current_page' => $registrations->currentPage(),
                'last_page' => $registrations->lastPage(),
                'per_page' => $registrations->perPage(),
                'total' => $registrations->total(),
            ],
        ]);
    }

    public function approveRegistration(Request $request, CustomerRegistration $registration): JsonResponse
    {
        if ($registration->status !== 'pending') {
            return response()->json(['message' => 'Pendaftaran ini sudah diproses.'], 422);
        }

        DB::beginTransaction();

        try {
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

            CustomerProfile::create([
                'user_id' => $user->id,
                'address' => $registration->address,
                'city' => $registration->city,
                'province' => $registration->province,
                'postal_code' => $registration->postal_code,
                'notes' => $registration->notes,
            ]);

            $registration->update([
                'status' => 'approved',
                'approved_by' => $request->user()->id,
                'approved_at' => now(),
            ]);

            Notification::create([
                'user_id' => $user->id,
                'type' => 'account_activated',
                'title' => 'Akun Anda Telah Diaktifkan',
                'message' => 'Selamat! Pendaftaran Anda telah disetujui. Buka tautan pembuatan kata sandi yang kami kirim ke email Anda untuk mulai masuk ke portal pelanggan.',
            ]);

            ActivityLog::log('registration_approved', "Admin approved registration via mobile: {$registration->name}", $registration);

            DB::commit();
        } catch (\Exception $e) {
            DB::rollBack();
            return response()->json(['message' => 'Terjadi kesalahan saat menyetujui pendaftaran.'], 500);
        }

        $invited = $this->sendPasswordSetupLink($user);

        return response()->json([
            'message' => $invited
                ? "Pendaftaran berhasil disetujui. Tautan pembuatan kata sandi telah dikirim ke {$user->email}."
                : 'Pendaftaran disetujui, tetapi email tautan kata sandi gagal dikirim. Periksa konfigurasi email lalu kirim ulang dari halaman pelanggan.',
            'email_sent' => $invited,
        ]);
    }

    public function rejectRegistration(Request $request, CustomerRegistration $registration): JsonResponse
    {
        $request->validate(['rejection_reason' => 'required|string']);

        if ($registration->status !== 'pending') {
            return response()->json(['message' => 'Pendaftaran ini sudah diproses.'], 422);
        }

        $registration->update([
            'status' => 'rejected',
            'rejection_reason' => $request->rejection_reason,
            'approved_by' => $request->user()->id,
            'approved_at' => now(),
        ]);

        ActivityLog::log('registration_rejected', "Admin rejected registration via mobile: {$registration->name}", $registration);

        return response()->json(['message' => 'Pendaftaran berhasil ditolak.']);
    }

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
     * Tautan reset sekali pakai dengan masa berlaku dari password broker.
     * Jalur pengiriman dipinjam dari helper lupa password agar perilaku
     * SMTP dan pembersihan token identik di kedua alur.
     */
    protected function sendPasswordSetupLink(User $user): bool
    {
        $status = PasswordResetLink::send($user->email);

        return $status !== null
            && in_array($status, [Password::RESET_LINK_SENT, Password::RESET_THROTTLED], true);
    }
}
