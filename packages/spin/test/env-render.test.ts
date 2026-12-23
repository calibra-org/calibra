import { describe, expect, it } from "vitest";

import {
    nextDevAllowedOrigins,
    renderAdminEnv,
    renderApiEnv,
    renderCaddyfile,
    mcpSecret,
    renderMarketingEnv,
    renderMcpEnv,
    renderPlatformEnv,
    renderWebEnv,
    SPIN_ENV_HEADER_MARKER,
    storefrontRevalidateSecret,
} from "../src/core/env-render";
import type { SpinMeta } from "../src/core/meta";
import { layoutFromBase } from "../src/core/ports";

function makeMeta(overrides: Partial<SpinMeta> = {}): SpinMeta {
    const base = 13044;
    return {
        slug: "demo",
        branch: "spin/demo",
        composeProject: "raayti-spin-demo",
        worktreePath: "/repo/.claude/worktrees/demo",
        ports: layoutFromBase(base),
        appKey: "a".repeat(64),
        glitchtipSecretKey: "b".repeat(96),
        meiliMasterKey: "c".repeat(64),
        seeded: false,
        profile: "full",
        tls: true,
        createdAt: "2026-01-01T00:00:00.000Z",
        ...overrides,
    };
}

describe("renderCaddyfile", () => {
    it("emits apex hosts for the spin agent, api, admin and web", () => {
        const out = renderCaddyfile(makeMeta());
        expect(out).toContain("demo.raayti.localhost {");
        expect(out).toContain("api.demo.raayti.localhost {");
        expect(out).toContain("admin.demo.raayti.localhost {");
        expect(out).toContain("web.demo.raayti.localhost {");
        expect(out).toContain("console.demo.raayti.localhost {");
    });

    it("emits an explicit block per seeded tenant (the cert-issuance fix)", () => {
        const out = renderCaddyfile(makeMeta());
        for (const tenant of ["aurora", "mehr", "kasra"]) {
            expect(out).not.toContain(`${tenant}.admin.demo.raayti.localhost {`);
            expect(out).toContain(`${tenant}.web.demo.raayti.localhost {`);
        }
    });

    it("emits an on-demand-TLS wildcard for ad-hoc tenants, with an ask endpoint", () => {
        const out = renderCaddyfile(makeMeta());
        expect(out).toContain("*.web.demo.raayti.localhost {");
        expect(out).not.toContain("*.admin.demo.raayti.localhost {");
        expect(out).toContain("on_demand");
        expect(out).toContain("ask http://host.docker.internal:");
        expect(out).toContain("/api/caddy/ask");
    });

    it("routes container services by compose name and host apps via host.docker.internal", () => {
        const out = renderCaddyfile(makeMeta());
        expect(out).toContain("reverse_proxy grafana:3000");
        expect(out).toContain("reverse_proxy meilisearch:7700");
        expect(out).toMatch(/admin\.demo\.raayti\.localhost \{[\s\S]*?reverse_proxy host\.docker\.internal:13047/);
    });
});

describe("renderApiEnv", () => {
    it("starts with the spin env header marker (the local clobber guard greps for it)", () => {
        expect(renderApiEnv(makeMeta())).toContain(SPIN_ENV_HEADER_MARKER);
    });

    it("advertises the single admin origin on the Caddy-TLS scheme, with no per-shop template", () => {
        const out = renderApiEnv(makeMeta());
        const caddyHttps = layoutFromBase(13044).caddyHttps;
        expect(out).toContain(`ADMIN_ORIGIN=https://admin.demo.raayti.localhost:${caddyHttps}`);
        expect(out).not.toContain("ADMIN_URL_TEMPLATE");
    });

    it("uses the fixed two-role DB split and direct-port api base", () => {
        const out = renderApiEnv(makeMeta());
        expect(out).toContain("DB_USER=raayti_app");
        expect(out).toContain("DB_ADMIN_USER=raayti_admin");
        expect(out).toContain("DB_SUPERUSER_USER=raayti");
    });

    it("throws loudly when a required port is missing (no silent empty value)", () => {
        const meta = makeMeta();
        delete (meta.ports as Record<string, unknown>).tempo;
        expect(() => renderApiEnv(meta)).toThrow(/missing a required port "tempo"/);
    });

    it("falls back to the direct-port admin origin when there is no edge layer", () => {
        const meta = makeMeta();
        delete (meta.ports as Record<string, unknown>).caddyHttps;
        delete (meta.ports as Record<string, unknown>).caddyHttp;
        const out = renderApiEnv(meta);
        expect(out).toContain(`ADMIN_ORIGIN=http://admin.localhost:${meta.ports.admin}`);
    });
});

describe("signup in a spin", () => {
    it("is open, with codes that go nowhere but the mock driver", () => {
        const env = renderApiEnv(makeMeta()).split("\n");
        expect(env).toContain("SIGNUP_MODE=open");
        expect(env).toContain("SMS_DRIVER=mock");
    });
});

describe("renderAdminEnv", () => {
    it("names the spin's admin host as the root, so old per-shop hosts redirect to it", () => {
        expect(renderAdminEnv(makeMeta())).toContain("NEXT_PUBLIC_ADMIN_ROOT=admin.demo.raayti.localhost");
    });

    it("keeps admin.localhost without an edge layer", () => {
        const meta = makeMeta();
        delete (meta.ports as Record<string, unknown>).caddyHttps;
        delete (meta.ports as Record<string, unknown>).caddyHttp;
        expect(renderAdminEnv(meta)).toContain("NEXT_PUBLIC_ADMIN_ROOT=admin.localhost");
    });

    it("offers the phone sign-in, and links to the site's signup only when this spin serves the site", () => {
        const meta = makeMeta();
        const env = renderAdminEnv(meta).split("\n");
        expect(env).toContain("ADMIN_PHONE_LOGIN=true");
        expect(env).toContain(`MARKETING_URL=https://www.demo.raayti.localhost:${meta.ports.caddyHttps}`);
        delete meta.ports.marketing;
        expect(renderAdminEnv(meta)).not.toContain("MARKETING_URL");
    });
});

describe("storefront revalidation env", () => {
    it("points the api at the spin's web port and gives api and web the same derived secret", () => {
        const meta = makeMeta();
        const secret = storefrontRevalidateSecret(meta);
        expect(secret).toMatch(/^[0-9a-f]{64}$/);
        expect(secret).not.toContain(meta.appKey);
        const api = renderApiEnv(meta);
        expect(api).toContain(`STOREFRONT_INTERNAL_URL=http://localhost:${meta.ports.web}`);
        expect(api).toContain(`STOREFRONT_REVALIDATE_SECRET=${secret}`);
        expect(renderWebEnv(meta)).toContain(`STOREFRONT_REVALIDATE_SECRET=${secret}`);
    });
});

describe("nextDevAllowedOrigins", () => {
    it("includes the one admin host and per-shop storefront hosts in both schemes", () => {
        const origins = nextDevAllowedOrigins(makeMeta()).split(",");
        expect(origins).toContain("admin.demo.raayti.localhost");
        expect(origins).toContain("aurora.web.demo.raayti.localhost");
        expect(origins).toContain("aurora.shops.localhost");
    });

    it("leaves the old per-shop admin hosts to the admin's wildcard (they only 308)", () => {
        const origins = nextDevAllowedOrigins(makeMeta()).split(",");
        expect(origins).not.toContain("aurora.admin.demo.raayti.localhost");
        expect(origins).not.toContain("aurora.admin.localhost");
    });
});

describe("renderPlatformEnv", () => {
    it("is null when the spin has no platform port", () => {
        const meta = makeMeta();
        delete (meta.ports as Record<string, unknown>).platform;
        expect(renderPlatformEnv(meta)).toBeNull();
    });

    it("renders when the platform port is present", () => {
        expect(renderPlatformEnv(makeMeta())).toContain("NEXT_PUBLIC_API_BASE_URL=");
    });
});

describe("the opt-in marketing site", () => {
    function withoutMarketing(): SpinMeta {
        const meta = makeMeta();
        delete meta.ports.marketing;
        return meta;
    }

    it("renders no env and no Caddy block for a spin that never opted in", () => {
        const meta = withoutMarketing();
        expect(renderMarketingEnv(meta)).toBeNull();
        expect(renderCaddyfile(meta)).not.toContain("www.demo.raayti.localhost");
    });

    it("serves www.<slug> from the host port, with the site URL on its Caddy host and the spin's own API", () => {
        const meta = makeMeta();
        const port = meta.ports.marketing!;
        expect(renderCaddyfile(meta)).toContain(
            `www.demo.raayti.localhost {\n    tls internal\n    reverse_proxy host.docker.internal:${port}\n}`,
        );
        const env = renderMarketingEnv(meta)!;
        expect(env.split("\n")[0]).toContain(SPIN_ENV_HEADER_MARKER);
        expect(env).toContain(`NEXT_PUBLIC_SITE_URL=https://www.demo.raayti.localhost:${meta.ports.caddyHttps}`);
        expect(env).toContain(`API_BASE_URL=http://127.0.0.1:${meta.ports.api}`);
        expect(nextDevAllowedOrigins(meta).split(",")).toContain("www.demo.raayti.localhost");
    });

    it("points sign-in and the signup's admin links at the spin's one admin host", () => {
        const meta = makeMeta();
        const admin = `https://admin.demo.raayti.localhost:${meta.ports.caddyHttps}`;
        const env = renderMarketingEnv(meta)!.split("\n");
        expect(env).toContain(`NEXT_PUBLIC_ADMIN_ORIGIN=${admin}`);
        expect(env).toContain(`ADMIN_URL_TEMPLATE=${admin}/{slug}`);
    });
});

describe("the opt-in MCP server", () => {
    function withMcp(): SpinMeta {
        const meta = makeMeta();
        meta.ports.mcp = 13990;
        return meta;
    }

    it("renders no MCP env, api settings or Caddy block for a spin that never opted in", () => {
        const meta = makeMeta();
        expect(meta.ports.mcp).toBeUndefined();
        expect(renderMcpEnv(meta)).toBeNull();
        expect(renderApiEnv(meta)).not.toContain("MCP_");
        expect(renderCaddyfile(meta)).not.toContain("mcp.demo.raayti.localhost");
    });

    it("serves mcp.<slug> like production: OAuth metadata and /oauth/* to the api, the rest to the MCP server", () => {
        const meta = withMcp();
        const out = renderCaddyfile(meta);
        const block = out.slice(out.indexOf("mcp.demo.raayti.localhost {"));
        expect(block).toContain("request_header -X-Raayti-Mcp-*");
        expect(block).toContain(
            `handle /.well-known/oauth-authorization-server {\n        rewrite * /api/v1/oauth/metadata\n        reverse_proxy host.docker.internal:${meta.ports.api}\n    }`,
        );
        expect(block).toContain(
            `handle /oauth/* {\n        uri replace /oauth/ /api/v1/oauth/ 1\n        reverse_proxy host.docker.internal:${meta.ports.api}\n    }`,
        );
        expect(block).toContain("reverse_proxy host.docker.internal:13990 {\n            flush_interval -1");
    });

    it("turns MCP on in the api with loopback as the internal network and the Caddy host as issuer", () => {
        const meta = withMcp();
        const env = renderApiEnv(meta);
        expect(env).toContain("MCP_ENABLED=true");
        expect(env).toContain(`MCP_PUBLIC_URL=https://mcp.demo.raayti.localhost:${meta.ports.caddyHttps}`);
        expect(env).toContain("MCP_INTERNAL_CIDR=127.0.0.1/32,::1/128");
        expect(env).toContain(`MCP_SERVICE_SECRET=${mcpSecret(meta, "service")}`);
        expect(env).toContain(`MCP_ASSERTION_KEY=${mcpSecret(meta, "assertion")}`);
        expect(env).not.toContain("MCP_REQUEST_STATE_KEY");
    });

    it("hands apps/mcp the same service secret, its own state key, and the api over loopback", () => {
        const meta = withMcp();
        const env = renderMcpEnv(meta)!;
        expect(env.split("\n")[0]).toContain(SPIN_ENV_HEADER_MARKER);
        expect(env).toContain("PORT=13990");
        expect(env).toContain(`MCP_PUBLIC_URL=https://mcp.demo.raayti.localhost:${meta.ports.caddyHttps}`);
        expect(env).toContain(`MCP_API_BASE_URL=http://127.0.0.1:${meta.ports.api}`);
        expect(env).toContain(`MCP_ADMIN_ORIGIN=https://admin.demo.raayti.localhost:${meta.ports.caddyHttps}`);
        expect(env).toContain(`MCP_SERVICE_SECRET=${mcpSecret(meta, "service")}`);
        expect(env).toContain(`MCP_REQUEST_STATE_KEY=${mcpSecret(meta, "request-state")}`);
        expect(env).not.toContain("MCP_ASSERTION_KEY");
    });

    it("derives three distinct 32-byte base64url secrets from the app key", () => {
        const meta = withMcp();
        const values = (["service", "assertion", "request-state"] as const).map((purpose) => mcpSecret(meta, purpose));
        expect(new Set(values).size).toBe(3);
        for (const value of values) {
            expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/);
            expect(Buffer.from(value, "base64url")).toHaveLength(32);
        }
        expect(mcpSecret(makeMeta({ appKey: "d".repeat(64) }), "service")).not.toBe(values[0]);
    });
});
