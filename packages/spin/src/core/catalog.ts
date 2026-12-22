import type { PortRole } from "./ports";
import { DB_ROLES, MINIO } from "./secrets";

/**
 * The services catalog — the single source of truth for what a spin runs. Encoded as a typed
 * TypeScript module (not YAML) so it needs no parser dependency and stays type-checked against
 * {@link PortRole}. It drives the Caddyfile render (Phase 2), the snapshot/probes (Phase 5), the
 * handoff card, and the panels. `services-config.test.ts` pins its internal consistency.
 *
 * Raayti runs **datastores + observability as containers** and **all apps as host HMR
 * processes** (api/queue/admin/web/platform/agent). Caddy fronts everything over local TLS at
 * `<sub>.<slug>.raayti.localhost`; host apps are reached via `host.docker.internal:<port>`.
 */

export { DB_ROLES, MINIO };

export type ServiceCategory = "app" | "datastore" | "observability" | "edge" | "tooling";

/**
 * How much of the stack a spin runs.
 *
 * `lite` (the default) brings up only what the product itself needs to serve a request — Postgres,
 * Redis, Meilisearch, MinIO (media object storage), Mailpit, the Caddy edge — plus the datastore
 * browsers. `full` adds the
 * observability estate (Prometheus, Grafana, Loki, Promtail, Tempo, Alertmanager, Uptime Kuma) and
 * GlitchTip. That second set roughly doubles the container count and adds minutes of health-gate
 * waiting to every bring-up, so it is opt-in: start with `--full`, or promote a running lite spin
 * in place with `spin upgrade`.
 */
export type SpinProfile = "lite" | "full";

export type ServiceKind = "container" | "host";

/** How Caddy reverse-proxies a service. */
export interface CaddyRoute {
    /** Subdomain label; `""` is the apex `<slug>.raayti.localhost`. e.g. `api`, `grafana`, `console`. */
    subdomain: string;
    /**
     * Upstream target. `"host"` → `host.docker.internal:<the service's host port>` (host HMR apps);
     * otherwise a container `service:port` reached over the spin's compose network.
     */
    upstream: "host" | { service: string; port: number };
    /**
     * Also emit a per-tenant wildcard (`*.<subdomain>.<slug>.raayti.localhost`) and explicit
     * per-seeded-tenant blocks. Only the per-shop storefront (web) sets this.
     */
    tenantWildcard?: boolean;
    /**
     * The MCP host (`docs/mcp.md` §2.5): also send the OAuth authorization server's metadata
     * (`/.well-known/oauth-authorization-server` → `/api/v1/oauth/metadata`) and `/oauth/*`
     * (→ `/api/v1/oauth/*`) to the api, exactly as production's `mcp.<domain>` site does.
     */
    oauthToApi?: boolean;
}

/** How a service's health is probed (Phase 5 consumes this). */
export interface HealthProbe {
    kind: "tcp" | "http" | "process";
    /** HTTP path for `kind: "http"` (probed via Caddy for container services, direct for host apps). */
    path?: string;
    /** HTTP statuses to accept as healthy beyond 2xx (e.g. GlitchTip returns 401/403 when up). */
    acceptStatuses?: number[];
    /** Probe the HTTP path through Caddy (true) or directly at the host port (false). */
    viaCaddy?: boolean;
}

export interface ServiceDef {
    /** Stable id, used as the snapshot row key and the log-stream name. */
    id: string;
    label: string;
    category: ServiceCategory;
    kind: ServiceKind;
    /** Port role from {@link PortRole}. Absent for portless services (queue, promtail, glitchtip-worker). */
    portRole?: PortRole;
    /** docker-compose service name (container kind only). */
    composeService?: string;
    /**
     * A container only spins that asked for it run, in either profile. The value names the `SpinMeta`
     * switch: `pdf` is `meta.withPdf`. (The opt-in host apps need none: one that was never started
     * reads "unknown".)
     */
    optIn?: "pdf";
    /** Whether the container publishes its host port (vs container-only, reached only via Caddy). */
    published?: boolean;
    caddy?: CaddyRoute;
    health: HealthProbe;
}

/**
 * The full service set. Order is the operator-facing display order (apps first, then edge,
 * datastores, observability, tooling).
 */
export const SERVICES: ServiceDef[] = [
    {
        id: "api",
        label: "API",
        category: "app",
        kind: "host",
        portRole: "api",
        caddy: { subdomain: "api", upstream: "host" },
        health: { kind: "http", path: "/health", viaCaddy: false },
    },
    {
        id: "queue",
        label: "Queue worker",
        category: "app",
        kind: "host",
        health: { kind: "process" },
    },
    {
        id: "admin",
        label: "Admin",
        category: "app",
        kind: "host",
        portRole: "admin",
        caddy: { subdomain: "admin", upstream: "host" },
        health: { kind: "http", path: "/", viaCaddy: false },
    },
    {
        id: "web",
        label: "Storefront",
        category: "app",
        kind: "host",
        portRole: "web",
        caddy: { subdomain: "web", upstream: "host", tenantWildcard: true },
        health: { kind: "http", path: "/", viaCaddy: false },
    },
    {
        id: "platform",
        label: "Platform console",
        category: "app",
        kind: "host",
        portRole: "platform",
        caddy: { subdomain: "console", upstream: "host" },
        health: { kind: "http", path: "/", viaCaddy: false },
    },
    {
        /**
         * raayti.com, the marketing landing. Opt-in (`--with-marketing`): it is not needed to serve
         * a shop and every `next dev` costs RAM. On `www.` because the bare `<slug>.raayti.localhost`
         * is the spin panel. A spin that never ran it has no spawn manifest and reads "unknown".
         */
        id: "marketing",
        label: "Marketing site",
        category: "app",
        kind: "host",
        portRole: "marketing",
        caddy: { subdomain: "www", upstream: "host" },
        health: { kind: "http", path: "/api/health", viaCaddy: false },
    },
    {
        /**
         * The MCP server for AI apps (`apps/mcp`, `docs/mcp.md`). Opt-in (`--with-mcp`), like the
         * marketing site; its host also carries the api's OAuth endpoints, rewritten as in production.
         */
        id: "mcp",
        label: "MCP server",
        category: "app",
        kind: "host",
        portRole: "mcp",
        caddy: { subdomain: "mcp", upstream: "host", oauthToApi: true },
        health: { kind: "http", path: "/health/live", viaCaddy: false },
    },
    {
        id: "agent",
        label: "Spin panel",
        category: "app",
        kind: "host",
        portRole: "spinAgent",
        caddy: { subdomain: "", upstream: "host" },
        health: { kind: "http", path: "/api/status", viaCaddy: false },
    },
    {
        id: "caddy",
        label: "Caddy",
        category: "edge",
        kind: "container",
        composeService: "caddy",
        portRole: "caddyHttps",
        published: true,
        health: { kind: "tcp" },
    },
    {
        id: "db",
        label: "Postgres",
        category: "datastore",
        kind: "container",
        composeService: "db",
        portRole: "db",
        published: true,
        health: { kind: "tcp" },
    },
    {
        id: "redis",
        label: "Redis",
        category: "datastore",
        kind: "container",
        composeService: "redis",
        portRole: "redis",
        published: true,
        health: { kind: "tcp" },
    },
    {
        id: "meilisearch",
        label: "Meilisearch",
        category: "datastore",
        kind: "container",
        composeService: "meilisearch",
        portRole: "meilisearch",
        published: true,
        caddy: { subdomain: "search", upstream: { service: "meilisearch", port: 7700 } },
        health: { kind: "http", path: "/health", viaCaddy: false },
    },
    {
        /**
         * S3-compatible media object storage — the dev twin of production's ArvanCloud bucket, so
         * uploads run the same S3 code path locally. The S3 API is published on the `minio` port
         * (the api writes to it and browsers read public objects from it); the web console is
         * Caddy-only at `storage.<slug>.raayti.localhost`.
         */
        id: "minio",
        label: "MinIO (media)",
        category: "datastore",
        kind: "container",
        composeService: "minio",
        portRole: "minio",
        published: true,
        caddy: { subdomain: "storage", upstream: { service: "minio", port: 9001 } },
        health: { kind: "http", path: "/minio/health/live", viaCaddy: false },
    },
    {
        id: "prometheus",
        label: "Prometheus",
        category: "observability",
        kind: "container",
        composeService: "prometheus",
        portRole: "prometheus",
        caddy: { subdomain: "prom", upstream: { service: "prometheus", port: 9090 } },
        health: { kind: "http", path: "/-/healthy", viaCaddy: true },
    },
    {
        id: "grafana",
        label: "Grafana",
        category: "observability",
        kind: "container",
        composeService: "grafana",
        portRole: "grafana",
        caddy: { subdomain: "grafana", upstream: { service: "grafana", port: 3000 } },
        health: { kind: "http", path: "/api/health", viaCaddy: true },
    },
    {
        id: "loki",
        label: "Loki",
        category: "observability",
        kind: "container",
        composeService: "loki",
        portRole: "loki",
        caddy: { subdomain: "loki", upstream: { service: "loki", port: 3100 } },
        health: { kind: "http", path: "/ready", viaCaddy: true },
    },
    {
        id: "tempo",
        label: "Tempo",
        category: "observability",
        kind: "container",
        composeService: "tempo",
        portRole: "tempo",
        published: true,
        caddy: { subdomain: "tempo", upstream: { service: "tempo", port: 3200 } },
        health: { kind: "http", path: "/ready", viaCaddy: true },
    },
    {
        id: "alertmanager",
        label: "Alertmanager",
        category: "observability",
        kind: "container",
        composeService: "alertmanager",
        portRole: "alertmanager",
        caddy: { subdomain: "alerts", upstream: { service: "alertmanager", port: 9093 } },
        health: { kind: "http", path: "/-/healthy", viaCaddy: true },
    },
    {
        id: "glitchtip",
        label: "GlitchTip",
        category: "observability",
        kind: "container",
        composeService: "glitchtip",
        portRole: "glitchtip",
        caddy: { subdomain: "errors", upstream: { service: "glitchtip", port: 8000 } },
        health: { kind: "http", path: "/api/0/", acceptStatuses: [401, 403], viaCaddy: true },
    },
    {
        id: "glitchtip-worker",
        label: "GlitchTip worker",
        category: "observability",
        kind: "container",
        composeService: "glitchtip-worker",
        health: { kind: "process" },
    },
    {
        id: "promtail",
        label: "Promtail",
        category: "observability",
        kind: "container",
        composeService: "promtail",
        health: { kind: "process" },
    },
    {
        id: "uptimekuma",
        label: "Uptime Kuma",
        category: "observability",
        kind: "container",
        composeService: "uptimekuma",
        portRole: "uptimeKuma",
        caddy: { subdomain: "uptime", upstream: { service: "uptimekuma", port: 3001 } },
        health: { kind: "http", path: "/", acceptStatuses: [302], viaCaddy: true },
    },
    {
        id: "pgadmin",
        label: "pgAdmin",
        category: "tooling",
        kind: "container",
        composeService: "pgadmin",
        portRole: "pgadmin",
        published: true,
        health: { kind: "tcp" },
    },
    {
        id: "adminer",
        label: "Adminer",
        category: "tooling",
        kind: "container",
        composeService: "adminer",
        portRole: "adminer",
        published: true,
        caddy: { subdomain: "db", upstream: { service: "adminer", port: 8080 } },
        health: { kind: "tcp" },
    },
    {
        id: "redisinsight",
        label: "RedisInsight",
        category: "tooling",
        kind: "container",
        composeService: "redisinsight",
        portRole: "redisinsight",
        published: true,
        caddy: { subdomain: "redis", upstream: { service: "redisinsight", port: 5540 } },
        health: { kind: "tcp" },
    },
    {
        id: "mailpit",
        label: "Mailpit",
        category: "tooling",
        kind: "container",
        composeService: "mailpit",
        portRole: "mailpitWeb",
        published: true,
        caddy: { subdomain: "mail", upstream: { service: "mailpit", port: 8025 } },
        health: { kind: "tcp" },
    },
    {
        /**
         * Renders the sales-invoice PDFs (`docs/invoices.md` §8). Every spin runs it (a checkout
         * from before it runs without). No Caddy route, because nothing but the api may talk to it.
         */
        id: "gotenberg",
        label: "Gotenberg (PDF)",
        category: "tooling",
        kind: "container",
        composeService: "gotenberg",
        portRole: "gotenberg",
        published: true,
        optIn: "pdf",
        health: { kind: "http", path: "/health", viaCaddy: false },
    },
];

/**
 * The services a spin actually runs. `lite` drops every `observability` service; the categories
 * in {@link SERVICES} are the single source of truth for that split, so adding an observability
 * service to the catalog automatically keeps it out of lite spins. An `optIn` service is dropped
 * from both profiles unless the spin's meta asked for it.
 */
export function servicesForSpin(meta: { profile: SpinProfile; withPdf?: boolean }): ServiceDef[] {
    return SERVICES.filter((service) => {
        if (service.optIn === "pdf" && !meta.withPdf) return false;
        return meta.profile === "full" || service.category !== "observability";
    });
}

/**
 * docker-compose service names for the observability estate — exactly the containers a `full` spin
 * adds over a `lite` one. `spin downgrade` removes these by name.
 */
export function observabilityComposeServices(): string[] {
    return SERVICES.filter((s) => s.category === "observability" && s.composeService).map((s) => s.composeService!);
}

/** Look up a service definition by id. */
export function serviceById(id: string): ServiceDef | undefined {
    return SERVICES.find((service) => service.id === id);
}

/** Host-process services (apps), in display order. */
export const HOST_SERVICES = SERVICES.filter((service) => service.kind === "host");

/** Container services, in display order. */
export const CONTAINER_SERVICES = SERVICES.filter((service) => service.kind === "container");

export interface DemoTenant {
    slug: string;
    name: string;
    ownerEmail: string;
}

/**
 * The demo tenants seeded by `apps/api/database/seed_modules/dev/demo_tenants_seeder.ts`. Kept in lockstep with
 * the seeder — the handoff card, panel, and per-tenant doctor probes enumerate these, so a drift
 * means advertised shop URLs 404. All owners share the password `Passw0rd1!`.
 */
export const DEMO_TENANTS: DemoTenant[] = [
    { slug: "aurora", name: "Aurora", ownerEmail: "admin@bulk.raayti.dev" },
    { slug: "mehr", name: "Mehr", ownerEmail: "admin@mehr.raayti.dev" },
    { slug: "kasra", name: "Kasra", ownerEmail: "admin@kasra.raayti.dev" },
];

/** Shared dev password for every seeded tenant owner. */
export const DEMO_TENANT_PASSWORD = "Passw0rd1!";

/**
 * The cross-shop dev account (`docs/multi-workspace.md` §2.1): one sign-in on the single admin host,
 * with a different role in each demo shop, for exercising the switcher and the role gates.
 */
export const TEAM_LOGIN = { email: "team@raayti.dev", roles: "owner of aurora & electro · admin of mehr · staff of kasra" };

/** Platform (control-plane) operator login, seeded alongside the demo tenants. */
export const PLATFORM_LOGIN = { email: "platform@raayti.dev", password: DEMO_TENANT_PASSWORD };

export interface GrafanaDashboard {
    uid: string;
    title: string;
}

/**
 * The committed Grafana dashboards (`docker/observability/grafana/dashboards/*.json`). The panel
 * deep-links each at `https://grafana.<slug>.raayti.localhost:<caddyHttps>/d/<uid>/`. Keep in sync
 * with the dashboard JSON `uid` fields.
 */
export const GRAFANA_DASHBOARDS: GrafanaDashboard[] = [
    { uid: "raayti-api-overview", title: "API — request overview" },
    { uid: "raayti-api-by-route", title: "API — by route" },
    { uid: "raayti-node-runtime", title: "API — Node runtime" },
    { uid: "raayti-auth-ratelimits", title: "Auth & rate limits" },
    { uid: "raayti-cache-queue", title: "Cache & queue" },
    { uid: "raayti-orders-inventory", title: "Orders & inventory" },
    { uid: "raayti-checkout-payments", title: "Checkout & payments" },
    { uid: "raayti-imports-exports", title: "CSV imports & exports" },
];
