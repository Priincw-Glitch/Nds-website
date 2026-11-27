<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('username')->nullable()->unique()->after('email');
            $table->timestamp('last_self_password_change_at')->nullable()->after('password');
            $table->timestamp('last_admin_password_reset_at')->nullable()->after('last_self_password_change_at');
            $table->foreignId('last_admin_password_reset_by')->nullable()->after('last_admin_password_reset_at')
                ->constrained('users')->nullOnDelete();
            $table->timestamp('locked_at')->nullable()->after('status');
            $table->string('lock_reason_code')->nullable()->after('locked_at');
            $table->text('lock_reason')->nullable()->after('lock_reason_code');
            $table->text('lock_note')->nullable()->after('lock_reason');
            $table->timestamp('status_changed_at')->nullable()->after('lock_note');
            $table->foreignId('status_changed_by')->nullable()->after('status_changed_at')
                ->constrained('users')->nullOnDelete();
            $table->timestamp('last_login_at')->nullable()->after('status_changed_by');
            $table->string('last_login_ip', 45)->nullable()->after('last_login_at');
        });

        Schema::create('account_lock_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('admin_id')->nullable()->constrained('users')->nullOnDelete();
            // locked = alasan saat akun dikunci, reason_updated = alasan diubah
            // selama akun masih terkunci. Baris lama tidak pernah ditimpa.
            $table->string('action');
            $table->string('reason_code');
            $table->text('reason');
            $table->text('note')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'created_at']);
        });

        Schema::table('activity_logs', function (Blueprint $table) {
            // user_id tetap subjek aktivitas; actor_id adalah admin/pengguna yang
            // melakukan tindakan, sehingga reset Admin tidak tercampur dengan
            // perubahan mandiri Customer.
            $table->foreignId('actor_id')->nullable()->after('user_id')
                ->constrained('users')->nullOnDelete();
            $table->index(['action', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::table('activity_logs', function (Blueprint $table) {
            $table->dropForeign(['actor_id']);
            $table->dropIndex(['action', 'created_at']);
            $table->dropColumn('actor_id');
        });

        Schema::dropIfExists('account_lock_events');

        Schema::table('users', function (Blueprint $table) {
            $table->dropForeign(['last_admin_password_reset_by']);
            $table->dropForeign(['status_changed_by']);
            $table->dropUnique(['username']);
            $table->dropColumn([
                'username',
                'last_self_password_change_at',
                'last_admin_password_reset_at',
                'last_admin_password_reset_by',
                'locked_at',
                'lock_reason_code',
                'lock_reason',
                'lock_note',
                'status_changed_at',
                'status_changed_by',
                'last_login_at',
                'last_login_ip',
            ]);
        });
    }
};
