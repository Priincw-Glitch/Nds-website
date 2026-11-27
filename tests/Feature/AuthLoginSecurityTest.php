<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

class AuthLoginSecurityTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        RateLimiter::clear('login:ip:127.0.0.1');
    }

    private function admin(array $overrides = []): User
    {
        return User::factory()->create(array_merge([
            'email' => 'admin@nds.test',
            'username' => 'admin_nds',
            'password' => Hash::make('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ], $overrides));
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

    public function test_admin_can_login_with_email_and_is_redirected_to_admin_dashboard(): void
    {
        $admin = $this->admin();

        $response = $this->post(route('login'), [
            'login' => $admin->email,
            'password' => 'Secret123!',
        ]);

        $response->assertRedirect(route('admin.dashboard'));
        $this->assertAuthenticatedAs($admin);
        $this->assertDatabaseHas('activity_logs', [
            'action' => 'login_success',
            'user_id' => $admin->id,
        ]);
    }

    public function test_customer_can_login_with_username_and_is_redirected_to_customer_dashboard(): void
    {
        $customer = $this->customer();

        $response = $this->post(route('login'), [
            'login' => 'customer_nds',
            'password' => 'Secret123!',
        ]);

        $response->assertRedirect(route('customer.dashboard'));
        $this->assertAuthenticatedAs($customer);
    }

    public function test_wrong_password_is_rejected_without_revealing_identifier(): void
    {
        $this->customer();

        $response = $this->from(route('login'))->post(route('login'), [
            'login' => 'customer_nds',
            'password' => 'wrong-password',
        ]);

        $response->assertRedirect(route('login'));
        $response->assertSessionHasErrors(['login' => 'Email/username atau kata sandi salah.']);
        $this->assertGuest();
        $this->assertDatabaseHas('activity_logs', ['action' => 'login_failed']);
    }

    public function test_inactive_and_locked_accounts_are_rejected(): void
    {
        $inactive = $this->customer(['email' => 'inactive@nds.test', 'username' => 'inactive_nds', 'status' => 'inactive']);
        $locked = $this->customer(['email' => 'locked@nds.test', 'username' => 'locked_nds', 'status' => 'locked']);

        foreach ([$inactive, $locked] as $user) {
            $response = $this->from(route('login'))->post(route('login'), [
                'login' => $user->email,
                'password' => 'Secret123!',
            ]);

            $response->assertRedirect(route('login'));
            $response->assertSessionHasErrors('login');
            $this->assertGuest();
        }
    }

    public function test_login_is_rate_limited_after_five_failures(): void
    {
        $customer = $this->customer();

        for ($i = 0; $i < 5; $i++) {
            $this->post(route('login'), [
                'login' => $customer->email,
                'password' => 'wrong-password',
            ])->assertSessionHasErrors('login');
        }

        $response = $this->from(route('login'))->post(route('login'), [
            'login' => $customer->email,
            'password' => 'Secret123!',
        ]);

        $response->assertSessionHasErrors('login');
        $this->assertStringContainsString(
            'Terlalu banyak percobaan masuk',
            (string) $response->getSession()->get('errors')->first('login'),
        );
        $this->assertGuest();
    }

    public function test_customer_cannot_access_admin_panel(): void
    {
        $customer = $this->customer();

        $this->actingAs($customer)->get(route('admin.dashboard'))->assertForbidden();
    }

    public function test_api_login_accepts_username_and_returns_token(): void
    {
        $customer = $this->customer();

        $response = $this->postJson('/api/login', [
            'login' => 'customer_nds',
            'password' => 'Secret123!',
            'device_name' => 'Pixel 8',
        ]);

        $response->assertOk()->assertJsonStructure(['token', 'user' => ['id', 'email', 'role', 'status']]);
        $this->assertDatabaseCount('personal_access_tokens', 1);
    }

    public function test_api_rejects_inactive_and_locked_accounts(): void
    {
        $inactive = $this->customer(['email' => 'api-inactive@nds.test', 'username' => 'api_inactive', 'status' => 'inactive']);
        $locked = $this->customer(['email' => 'api-locked@nds.test', 'username' => 'api_locked', 'status' => 'locked']);

        foreach ([$inactive, $locked] as $user) {
            $this->postJson('/api/login', [
                'login' => $user->email,
                'password' => 'Secret123!',
            ])->assertStatus(422);
        }

        $this->assertDatabaseCount('personal_access_tokens', 0);
    }
}
