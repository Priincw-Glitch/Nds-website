<?php

namespace App\Http\Controllers\Customer;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Support\DeviceInfo;
use App\Support\UserSessionManager;
use Illuminate\Http\Request;
use Inertia\Inertia;

class SessionController extends Controller
{
    public function index(Request $request)
    {
        $user = $request->user();

        return Inertia::render('Customer/Sessions', [
            'sessions' => UserSessionManager::forUser(
                $user,
                UserSessionManager::currentSessionId($request),
            ),
            'sessionManagementAvailable' => UserSessionManager::available(),
        ]);
    }

    /**
     * Customer hanya boleh mengakhiri sesi miliknya sendiri. IDOR dicegah
     * dengan mencocokkan user_id pada baris sesi.
     */
    public function destroy(Request $request, string $session)
    {
        $user = $request->user();
        $row = UserSessionManager::findForUser($user, $session);

        if (! $row) {
            abort(404);
        }

        if (UserSessionManager::currentSessionId($request) === $session) {
            return back()->with('error', 'Sesi yang sedang Anda gunakan tidak dapat diakhiri dari halaman ini. Gunakan tombol keluar.');
        }

        UserSessionManager::terminate($user, $session);

        ActivityLog::record(
            'session_terminated',
            'Customer mengakhiri sesi perangkat lain.',
            $user,
            ['device' => DeviceInfo::label($row->user_agent)],
            $user,
            $request,
        );

        return back()->with('success', 'Sesi perangkat berhasil diakhiri.');
    }
}
