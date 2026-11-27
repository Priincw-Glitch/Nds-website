<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() === 'mysql') {
            // Nilai lama dipertahankan agar akun yang sudah ada tidak gagal
            // dibaca; UI baru hanya memakai active/inactive/locked.
            DB::statement("ALTER TABLE users MODIFY status ENUM('pending', 'active', 'suspended', 'inactive', 'locked') NOT NULL DEFAULT 'pending'");

            return;
        }

        // SQLite (dipakai test) tidak mendukung MODIFY ENUM; ubah ke string
        // agar Laravel membangun ulang tabel tanpa check constraint lama.
        Schema::table('users', function (Blueprint $table) {
            $table->string('status')->default('pending')->change();
        });
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'mysql') {
            DB::statement("ALTER TABLE users MODIFY status ENUM('pending', 'active', 'suspended', 'inactive') NOT NULL DEFAULT 'pending'");

            return;
        }

        Schema::table('users', function (Blueprint $table) {
            $table->string('status')->default('pending')->change();
        });
    }
};
