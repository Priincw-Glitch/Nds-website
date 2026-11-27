<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PasswordPolicyTest extends TestCase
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

    private function insertSession(User $user, string $id): void
    {
        DB::table('sessions')->insert([
            'id' => $id,
            'user_id' => $user->id,
            'ip_address' => '10.0.0.1',
            'user_agent' => 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0',
            'payload' => base64_encode(serialize([])),
            'last_activity' => now()->timestamp,
        ]);
    }

    public function test_customer_may_change_password_when_never_changed_and_all_sessions_are_terminated(): void
    {
        config(['session.driver' => 'database']);

        $customer = $this->customer();
        $customer->createToken('mobile');
        $this->insertSession($customer, 'other-session');

        $response = $this->actingAs($customer)->put(route('customer.profile.password'), [
            'current_password' => 'Secret123!',
            'password' => 'NewSecret123!',
            'password_confirmation' => 'NewSecret123!',
        ]);

        $response->assertRedirect(route('login'));
        $this->assertGuest();
        $this->assertTrue(Hash::check('NewSecret123!', $customer->fresh()->password));
        $this->assertNotNull($customer->fresh()->last_self_password_change_at);
        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->assertDatabaseMissing('sessions', ['id' => 'other-session']);
        $this->assertDatabaseHas('activity_logs', ['action' => 'password_change_self', 'user_id' => $customer->id]);
    }

    public function test_customer_is_rejected_inside_the_thirty_day_cooldown(): void
    {
        $customer = $this->customer([
            'last_self_password_change_at' => now()->subDays(10),
        ]);

        $response = $this->actingAs($customer)->put(route('customer.profile.password'), [
            'current_password' => 'Secret123!',
            'password' => 'NewSecret123!',
            'password_confirmation' => 'NewSecret123!',
        ]);

        $response->assertSessionHasErrors('password');
        $this->assertStringContainsString(
            'Perubahan password belum tersedia saat ini',
            (string) $response->getSession()->get('errors')->first('password'),
        );
        $this->assertTrue(Hash::check('Secret123!', $customer->fresh()->password));
        $this->assertEquals(
            $customer->last_self_password_change_at->toDateTimeString(),
            $customer->fresh()->last_self_password_change_at->toDateTimeString(),
        );
    }

    public function test_forgot_password_shows_available_date_without_sending_link_during_cooldown(): void
    {
        $lastChange = now()->subDays(10)->startOfSecond();
        $customer = $this->customer(['last_self_password_change_at' => $lastChange]);

        $response = $this->post(route('password.email'), ['email' => $customer->email]);

        $response->assertSessionHasErrors('email');
        $message = (string) $response->getSession()->get('errors')->first('email');
        $this->assertStringContainsString('Perubahan password belum tersedia saat ini', $message);
        $this->assertStringContainsString(
            $lastChange->copy()->addDays(30)->locale('id')->translatedFormat('j F Y'),
            $message,
        );
        $this->assertDatabaseCount('password_reset_tokens', 0);
    }

    public function test_admin_reset_changes_password_without_consuming_self_change_quota_and_revokes_everything(): void
    {
        config(['session.driver' => 'database']);

        $admin = $this->admin();
        $lastSelfChange = now()->subDays(5)->startOfSecond();
        $customer = $this->customer(['last_self_password_change_at' => $lastSelfChange]);
        $customer->createToken('mobile');
        $this->insertSession($customer, 'customer-session');

        $response = $this->actingAs($admin)->post(route('admin.customers.reset-password', $customer), [
            'password' => 'AdminSet123!',
            'password_confirmation' => 'AdminSet123!',
        ]);

        $response->assertSessionHasNoErrors();
        $customer->refresh();
        $this->assertTrue(Hash::check('AdminSet123!', $customer->password));
        $this->assertEquals($lastSelfChange->toDateTimeString(), $customer->last_self_password_change_at->toDateTimeString());
        $this->assertEquals($admin->id, $customer->last_admin_password_reset_by);
        $this->assertNotNull($customer->last_admin_password_reset_at);
        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->assertDatabaseMissing('sessions', ['id' => 'customer-session']);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'admin_password_reset',
            'user_id' => $customer->id,
            'actor_id' => $admin->id,
        ]);
    }

    public function test_api_password_change_enforces_cooldown_and_revokes_tokens_after_success(): void
    {
        $customer = $this->customer(['last_self_password_change_at' => now()->subDays(10)]);
        Sanctum::actingAs($customer);

        $this->putJson('/api/customer/profile/password', [
            'current_password' => 'Secret123!',
            'password' => 'NewSecret123!',
            'password_confirmation' => 'NewSecret123!',
        ])->assertStatus(422);

        $customer->forceFill(['last_self_password_change_at' => now()->subDays(31)])->save();
        $customer->createToken('mobile');

        $this->putJson('/api/customer/profile/password', [
            'current_password' => 'Secret123!',
            'password' => 'NewSecret123!',
            'password_confirmation' => 'NewSecret123!',
        ])->assertOk()->assertJson(['require_relogin' => true]);

        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->assertTrue(Hash::check('NewSecret123!', $customer->fresh()->password));
    }

    public function test_admin_web_password_change_terminates_sessions_and_tokens(): void
    {
        config(['session.driver' => 'database']);

        $admin = $this->admin();
        $admin->createToken('mobile');
        $this->insertSession($admin, 'admin-web-session');

        $this->actingAs($admin)->put(route('admin.profile.update'), [
            'name' => $admin->name,
            'email' => $admin->email,
            'current_password' => 'Secret123!',
            'new_password' => 'NewAdmin123!',
            'new_password_confirmation' => 'NewAdmin123!',
        ])->assertRedirect(route('login'));

        $this->assertGuest();
        $this->assertTrue(Hash::check('NewAdmin123!', $admin->fresh()->password));
        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->assertDatabaseMissing('sessions', ['id' => 'admin-web-session']);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'admin_password_change',
            'user_id' => $admin->id,
            'actor_id' => $admin->id,
        ]);
    }

    public function test_admin_api_password_change_revokes_tokens_and_sessions(): void
    {
        config(['session.driver' => 'database']);

        $admin = $this->admin();
        Sanctum::actingAs($admin);
        $admin->createToken('other-device');
        $this->insertSession($admin, 'admin-web-session');

        $this->putJson('/api/admin/profile/password', [
            'current_password' => 'Secret123!',
            'password' => 'NewAdmin123!',
            'password_confirmation' => 'NewAdmin123!',
        ])->assertOk()->assertJson(['require_relogin' => true]);

        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->assertDatabaseMissing('sessions', ['id' => 'admin-web-session']);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'admin_password_change',
            'user_id' => $admin->id,
        ]);
        $this->assertTrue(Hash::check('NewAdmin123!', $admin->fresh()->password));
    }

    public function test_old_web_session_cannot_be_reused_after_self_password_change(): void
    {
        config(['session.driver' => 'database']);

        $customer = $this->customer();

        $this->post(route('login'), [
            'login' => $customer->email,
            'password' => 'Secret123!',
        ])->assertRedirect(route('customer.dashboard'));

        $sessionId = $this->app['session']->getId();
        $this->assertDatabaseHas('sessions', ['id' => $sessionId]);

        $this->put(route('customer.profile.password'), [
            'current_password' => 'Secret123!',
            'password' => 'NewSecret123!',
            'password_confirmation' => 'NewSecret123!',
        ])->assertRedirect(route('login'));

        // Baris sesi lama sudah dihapus, sehingga cookie lama tidak bisa
        // dipakai lagi untuk mengakses portal.
        $this->assertDatabaseMissing('sessions', ['id' => $sessionId]);
        $this->get(route('customer.dashboard'))->assertRedirect(route('login'));
        $this->assertGuest();
    }
}
