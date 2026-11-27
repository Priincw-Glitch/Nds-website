import { useEffect, useRef } from "react";

export interface RealtimeActivity {
    id: number;
    action: string;
    action_label: string;
    description: string;
    customer: { id: number; name: string; email: string } | null;
    actor: string | null;
    created_at: string | null;
}

type EchoPrivateChannel = {
    listen: (event: string, cb: (payload: unknown) => void) => unknown;
};

type EchoLike = {
    private: (name: string) => EchoPrivateChannel;
    leave: (name: string) => void;
    connector?: {
        pusher?: {
            connection?: {
                bind: (event: string, cb: (state: { current: string }) => void) => void;
                unbind?: (event: string, cb: (state: { current: string }) => void) => void;
            };
        };
    };
};

const getEcho = (): EchoLike | undefined => (window as unknown as { Echo?: EchoLike }).Echo;

/**
 * Aktivitas baru dari channel private `admin.activity` (Laravel Reverb yang
 * sudah dipakai panel ini). Siaran membawa satu baris aktivitas, jadi daftar
 * bisa diperbarui tanpa memuat ulang halaman.
 */
export function useActivityRealtime(options: {
    customerId: number;
    onActivity: (activity: RealtimeActivity) => void;
    /** Dipanggil sekali ketika koneksi Reverb pulih, untuk menutup celah siaran yang terlewat. */
    onReconnect?: () => void;
}) {
    const { customerId, onActivity, onReconnect } = options;
    const onActivityRef = useRef(onActivity);
    const onReconnectRef = useRef(onReconnect);
    onActivityRef.current = onActivity;
    onReconnectRef.current = onReconnect;

    useEffect(() => {
        const Echo = getEcho();
        if (!Echo || !customerId) return;

        const channel = Echo.private("admin.activity");

        channel.listen(".ActivityLogged", (payload: unknown) => {
            const activity = (payload ?? {}) as Partial<RealtimeActivity>;
            if (typeof activity.id !== "number") return;
            if (activity.customer?.id !== customerId) return;
            onActivityRef.current(activity as RealtimeActivity);
        });

        let previousState = "";
        const connection = Echo.connector?.pusher?.connection;
        const onStateChange = (state: { current: string }) => {
            if (
                state.current === "connected" &&
                (previousState === "unavailable" || previousState === "disconnected" || previousState === "failed")
            ) {
                onReconnectRef.current?.();
            }
            previousState = state.current;
        };
        connection?.bind("state_change", onStateChange);

        return () => {
            connection?.unbind?.("state_change", onStateChange);
            Echo.leave("admin.activity");
        };
    }, [customerId]);
}
