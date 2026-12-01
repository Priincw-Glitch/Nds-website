import { defineConfig } from "vite";
import laravel from "laravel-vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

export default defineConfig({
    plugins: [
        laravel({
            input: "resources/js/app.tsx",
            refresh: true,
        }),
        tailwindcss(),
    ],
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "resources/js"),
        },
    },
    // Dev server diikat ke IPv4 127.0.0.1 agar URL di public/hot sama dengan
    // origin yang diizinkan CSP development. Tanpa ini Vite bisa menulis
    // http://[::1]:5173 dan browser memblokir script-nya.
    server: {
        host: "127.0.0.1",
        port: 5173,
        strictPort: true,
        hmr: {
            host: "127.0.0.1",
        },
    },
    build: {
        rollupOptions: {
            onwarn(warning, warn) {
                if (
                    warning.code === "MODULE_LEVEL_DIRECTIVE" &&
                    warning.message.includes('"use client"')
                ) {
                    return;
                }
                warn(warning);
            },
        },
    },
});
