<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class CustomerActivityPanelTest extends TestCase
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

    public function test_customer_detail_only_loads_the_latest_eight_activities(): void
    {
        $admin = $this->admin();
        $customer = $this->customer();

        for ($i = 0; $i < 12; $i++) {
            ActivityLog::record('login_success', "Aktivitas {$i}", $customer, [], $admin);
        }

        $this->actingAs($admin)
            ->get(route('admin.customers.show', $customer->id))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Customers/Show')
                ->has('activityLogs', 8)
                ->where('activityLogs.0.description', 'Aktivitas 11')
                ->where('activityLogs.0.action_label', 'Login berhasil')
                ->missing('customer.activity_logs')
            );
    }

    public function test_global_activity_page_can_show_every_activity_of_one_customer(): void
    {
        $admin = $this->admin();
        $customer = $this->customer();
        $other = $this->customer('other@nds.test', 'customer_other');

        for ($i = 0; $i < 10; $i++) {
            ActivityLog::record('login_success', "Customer A {$i}", $customer, [], $admin);
        }
        ActivityLog::record('login_success', 'Customer B', $other, [], $admin);

        $this->actingAs($admin)
            ->get(route('admin.activity-logs.index', ['customer_id' => $customer->id]))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/ActivityLogs/Index')
                ->where('filters.customer_id', (string) $customer->id)
                ->where('logs.total', 10)
                ->has('logs.data', 10)
            );
    }
}
