import { defineConfig } from "@adonisjs/core/http";
import app from "@adonisjs/core/services/app";

import { parseTrustProxy } from "#lib/trust_proxy";
import env from "#start/env";

export const http = defineConfig({
    generateRequestId: true,
    allowMethodSpoofing: false,
    /**
     * Which upstream hops may set `X-Forwarded-*`. Production sets `TRUST_PROXY` to the edge
     * proxy's network so protocol/host/ip reflect the real client — see `#lib/trust_proxy`.
     */
    trustProxy: parseTrustProxy(env.get("TRUST_PROXY")),
    /**
     * Async local storage lets you reach `HttpContext.getOrFail()` from anywhere (services, jobs,
     * models). Off by default — turn on when you need it and accept the small perf cost.
     */
    useAsyncLocalStorage: false,
    cookie: {
        domain: "",
        path: "/",
        maxAge: "2h",
        httpOnly: true,
        secure: app.inProduction,
        sameSite: "lax",
    },
});
