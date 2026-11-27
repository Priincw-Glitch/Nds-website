<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class SessionAuditTest extends TestCase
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

    private function customer(string $email = 'customer@nds.test', string $username = 'customer_nds'): User
    {
        return User::factory()->create([
            'email' => $email,
            'username' => $username,
            'password' => Hash::make('Secret123!'),
            'role' => 'customer',
            'status' => 'active',
        ]);
    }

    private function insertSession(User $user, string $id, string $agent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0'): void
    {
        DB::table('sessions')->insert([
            'id' => $id,
            'user_id' => $user->id,
            'ip_address' => '10.0.0.7',
            'user_agent' => $agent,
            'payload' => base64_encode(serialize([])),
            'last_activity' => now()->timestamp,
        ]);
    }

    public function test_customer_only_sees_own_sessions(): void
    {
        config(['session.driver' => 'database']);

        $customer = $this->customer();
        $other = $this->customer('other@nds.test', 'other_nds');
        $this->insertSession($customer, 'own-session');
        $this->insertSession($other, 'other-session');

        $response = $this->actingAs($customer)->get(route('customer.sessions.index'));

        $response->assertOk();
        $ids = collect($response->viewData('page')['props']['sessions'])->pluck('id');
        $this->assertTrue($ids->contains('own-session'));
        $this->assertFalse($ids->contains('other-session'));
    }

    public function test_customer_can_end_own_other_session_but_not_another_users_session(): void
    {
        config(['session.driver' => 'database']);

        $customer = $this->customer();
        $other = $this->customer('other@nds.test', 'other_nds');
        $this->insertSession($customer, 'own-other-session');
        $this->insertSession($other, 'foreign-session');

        $this->actingAs($customer)
            ->delete(route('customer.sessions.destroy', 'foreign-session'))
            ->assertNotFound();

        $this->assertDatabaseHas('sessions', ['id' => 'foreign-session']);

        $this->actingAs($customer)
            ->delete(route('customer.sessions.destroy', 'own-other-session'))
            ->assertSessionHasNoErrors();

        $this->assertDatabaseMissing('sessions', ['id' => 'own-other-session']);
        $this->assertDatabaseHas('activity_logs', ['action' => 'session_terminated', 'user_id' => $customer->id]);
    }

    public function test_admin_can_see_and_end_customer_session(): void
    {
        config(['session.driver' => 'database']);

        $admin = $this->admin();
        $customer = $this->customer();
        $this->insertSession($customer, 'customer-session');

        $response = $this->actingAs($admin)->get(route('admin.customers.show', $customer));
        $response->assertOk();
        $sessions = collect($response->viewData('page')['props']['sessions']);
        $this->assertTrue($sessions->pluck('id')->contains('customer-session'));

        $this->actingAs($admin)
            ->delete(route('admin.customers.sessions.destroy', [$customer, 'customer-session']))
            ->assertSessionHasNoErrors();

        $this->assertDatabaseMissing('sessions', ['id' => 'customer-session']);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'session_terminated',
            'user_id' => $customer->id,
            'actor_id' => $admin->id,
        ]);
    }

    public function test_customer_cannot_access_activity_history(): void
    {
        $customer = $this->customer();

        $this->actingAs($customer)->get(route('admin.activity-logs.index'))->assertForbidden();
    }

    public function test_admin_can_filter_activity_history(): void
    {
        $admin = $this->admin();
        $customer = $this->customer();

        ActivityLog::create([
            'user_id' => $customer->id,
            'actor_id' => $admin->id,
            'action' => 'login_success',
            'description' => 'Login berhasil.',
            'ip_address' => '10.0.0.9',
        ]);
        ActivityLog::create([
            'user_id' => $customer->id,
            'actor_id' => $admin->id,
            'action' => 'account_locked',
            'description' => 'Akun dikunci.',
        ]);

        $response = $this->actingAs($admin)->get(route('admin.activity-logs.index', ['action' => 'login_success']));

        $response->assertOk();
        $logs = collect($response->viewData('page')['props']['logs']['data']);
        $this->assertCount(1, $logs);
        $this->assertSame('login_success', $logs->first()['action']);
    }
}
