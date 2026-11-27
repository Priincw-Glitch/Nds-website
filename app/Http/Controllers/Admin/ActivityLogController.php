<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Inertia\Inertia;

class ActivityLogController extends Controller
{
    public function index(Request $request)
    {
        $query = ActivityLog::query()
            ->with(['user:id,name,email', 'actor:id,name'])
            ->latest();

        if ($request->filled('action')) {
            $query->where('action', $request->input('action'));
        }

        if ($request->filled('customer_id')) {
            $query->where('user_id', $request->integer('customer_id'));
        }

        if ($request->filled('search')) {
            $search = '%' . $request->input('search') . '%';

            $query->where(function ($q) use ($search) {
                $q->where('description', 'like', $search)
                    ->orWhereHas('user', fn ($user) => $user->where('name', 'like', $search))
                    ->orWhereHas('user', fn ($user) => $user->where('email', 'like', $search))
                    ->orWhereHas('user', fn ($user) => $user->where('username', 'like', $search));
            });
        }

        if ($request->filled('from')) {
            $query->where('created_at', '>=', Carbon::parse($request->input('from'))->startOfDay());
        }

        if ($request->filled('to')) {
            $query->where('created_at', '<=', Carbon::parse($request->input('to'))->endOfDay());
        }

        $logs = $query->paginate(25)->withQueryString()->through(fn (ActivityLog $log) => [
            'id' => $log->id,
            'action' => $log->action,
            'action_label' => ActivityLog::labelFor($log->action),
            'description' => $log->description,
            'customer' => $log->user ? [
                'id' => $log->user->id,
                'name' => $log->user->name,
                'email' => $log->user->email,
            ] : null,
            'actor' => $log->actor?->name,
            'ip_address' => $log->ip_address,
            'user_agent' => $log->user_agent,
            'properties' => $log->properties,
            'created_at' => $log->created_at?->toIso8601String(),
        ]);

        return Inertia::render('Admin/ActivityLogs/Index', [
            'logs' => $logs,
            'filters' => $request->only(['action', 'customer_id', 'search', 'from', 'to']),
            'actionOptions' => collect(ActivityLog::ACTION_LABELS)
                ->map(fn ($label, $value) => ['value' => $value, 'label' => $label])
                ->values(),
            'customers' => User::where('role', 'customer')
                ->orderBy('name')
                ->get(['id', 'name', 'email']),
        ]);
    }
}
