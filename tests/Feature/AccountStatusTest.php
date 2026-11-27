<?php

namespace Tests\Feature;

use App\Models\AccountLockEvent;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class AccountStatusTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    private function admin(): User
    {
        return User::factory()->create([
            'email' => 'admin@nds.test',
            'username' => 'admin_nds',
            'password' => Hash::make('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
    }

    private function customer(array $overrides = []): User
    {
        return User::factory()->create(array_merge([
            'email' => 'customer@nds.test',
            'username' => 'customer_nds',
            'password' => Hash::make('Secret123!'),
            'role' => 'customer',
            'status' => 'active',
        ], $overrides));
    }

    public function test_admin_creates_customer_with_manual_password_and_forced_customer_role(): void
    {
        $admin = $this->admin();

        $response = $this->actingAs($admin)->post(route('admin.customers.store'), [
            'name' => 'Budi Santoso',
            'email' => 'budi@nds.test',
            'username' => 'budi_s',
            'password' => 'Initial123!',
            'password_confirmation' => 'Initial123!',
            'phone' => '08123456789',
            'status' => 'active',
            'role' => 'admin',
        ]);

        $response->assertSessionHasNoErrors();
        $customer = User::where('email', 'budi@nds.test')->firstOrFail();
        $this->assertSame('customer', $customer->role);
        $this->assertSame('active', $customer->status);
        $this->assertTrue(Hash::check('Initial123!', $customer->password));
        $this->assertNull($customer->last_self_password_change_at);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'customer_created',
            'user_id' => $customer->id,
            'actor_id' => $admin->id,
        ]);
    }

    public function test_customer_creation_requires_password_and_username(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->post(route('admin.customers.store'), [
            'name' => 'Tanpa Password',
            'email' => 'nopass@nds.test',
            'status' => 'active',
        ])->assertSessionHasErrors(['username', 'password']);
    }

    public function test_locking_requires_reason_and_other_requires_manual_text(): void
    {
        $admin = $this->admin();
        $customer = $this->customer();

        $this->actingAs($admin)->put(route('admin.customers.update', $customer), [
            'name' => $customer->name,
            'phone' => '0812',
            'status' => 'locked',
        ])->assertSessionHasErrors('lock_reason_code');

        $this->actingAs($admin)->put(route('admin.customers.update', $customer), [
            'name' => $customer->name,
            'phone' => '0812',
            'status' => 'locked',
            'lock_reason_code' => 'other',
        ])->assertSessionHasErrors('lock_reason_other');

        $this->assertSame('active', $customer->fresh()->status);
    }

    public function test_lock_terminates_sessions_tokens_and_records_history(): void
    {
        config(['session.driver' => 'database']);

        $admin = $this->admin();
        $customer = $this->customer();
        $customer->createToken('mobile');

        DB::table('sessions')->insert([
            'id' => 'customer-web-session',
            'user_id' => $customer->id,
            'ip_address' => '10.0.0.5',
            'user_agent' => 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0',
            'payload' => base64_encode(serialize([])),
            'last_activity' => now()->timestamp,
        ]);

        $this->actingAs($admin)->put(route('admin.customers.update', $customer), [
            'name' => $customer->name,
            'phone' => '0812',
            'status' => 'locked',
            'lock_reason_code' => 'suspicious_activity',
            'lock_note' => 'Percobaan login mencurigakan.',
        ])->assertSessionHasNoErrors();

        $customer->refresh();
        $this->assertSame('locked', $customer->status);
        $this->assertNotNull($customer->locked_at);
        $this->assertSame('suspicious_activity', $customer->lock_reason_code);
        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->assertDatabaseMissing('sessions', ['id' => 'customer-web-session']);
        $this->assertDatabaseHas('account_lock_events', [
            'user_id' => $customer->id,
            'action' => 'locked',
            'reason_code' => 'suspicious_activity',
            'admin_id' => $admin->id,
        ]);
        $this->assertDatabaseHas('activity_logs', ['action' => 'account_locked', 'user_id' => $customer->id]);
    }

    public function test_updating_lock_reason_preserves_previous_history(): void
    {
        $admin = $this->admin();
        $customer = $this->customer([
            'status' => 'locked',
            'locked_at' => now()->subDay(),
            'lock_reason_code' => 'under_review',
            'lock_reason' => 'Akun sedang dalam pemeriksaan',
        ]);
        AccountLockEvent::create([
            'user_id' => $customer->id,
            'admin_id' => $admin->id,
            'action' => 'locked',
            'reason_code' => 'under_review',
            'reason' => 'Akun sedang dalam pemeriksaan',
        ]);

        $this->actingAs($admin)->put(route('admin.customers.update', $customer), [
            'name' => $customer->name,
            'phone' => '0812',
            'status' => 'locked',
            'lock_reason_code' => 'other',
            'lock_reason_other' => 'Permintaan audit internal.',
        ])->assertSessionHasNoErrors();

        $this->assertDatabaseCount('account_lock_events', 2);
        $this->assertDatabaseHas('account_lock_events', ['reason_code' => 'under_review']);
        $this->assertDatabaseHas('account_lock_events', ['action' => 'reason_updated', 'reason' => 'Permintaan audit internal.']);
        $this->assertDatabaseHas('activity_logs', ['action' => 'lock_reason_updated', 'user_id' => $customer->id]);
    }

    public function test_status_change_to_inactive_is_audited(): void
    {
        $admin = $this->admin();
        $customer = $this->customer();

        $this->actingAs($admin)->put(route('admin.customers.update', $customer), [
            'name' => $customer->name,
            'phone' => '0812',
            'status' => 'inactive',
        ])->assertSessionHasNoErrors();

        $this->assertSame('inactive', $customer->fresh()->status);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'account_status_changed',
            'user_id' => $customer->id,
            'actor_id' => $admin->id,
        ]);
    }
}
