import app from "@adonisjs/core/services/app";
import { defineConfig } from "@adonisjs/cors";

import { assertProductionOrigins, compileOriginMatcher, parseAllowedOrigins } from "#lib/cors_origins";
import env from "#start/env";

/**
 * CORS policy. `ALLOWED_ORIGINS` is a comma-separated allowlist of exact origins or single-label
 * wildcards (e.g. `https://console.example.ir,https://*.admin.example.ir`). Unset falls back to
 * reflecting any origin outside production; in production an unset list fails boot.
 *
 * @see https://docs.adonisjs.com/guides/security/cors
 */
const allowedOrigins = parseAllowedOrigins(env.get("ALLOWED_ORIGINS"));
assertProductionOrigins(allowedOrigins, app.inProduction);

function resolveOrigin(): boolean | string[] | ((origin: string) => boolean) {
    if (allowedOrigins.length === 0) return true;
    if (allowedOrigins.some((origin) => origin.includes("*"))) return compileOriginMatcher(allowedOrigins);
    return allowedOrigins;
}

const corsConfig = defineConfig({
    enabled: true,
    origin: resolveOrigin(),
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
    headers: true,
    exposeHeaders: ["Cart-Token"],
    credentials: true,
    maxAge: 90,
});

export default corsConfig;
