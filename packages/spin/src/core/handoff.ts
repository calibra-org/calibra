import { c } from "../colors";

import { DEMO_TENANT_PASSWORD, DEMO_TENANTS, MINIO, TEAM_LOGIN } from "./catalog";
import type { SpinMeta } from "./meta";
import { requirePort } from "./ports";

/**
 * The handoff card printed after a successful bring-up. Goes to stdout (it's the command result).
 * URLs use the canonical Caddy-TLS scheme. The admin is one host with the shop in the path
 * (`admin.<spin>/<shop>/…`, `docs/multi-workspace.md` §2.1); the storefront stays per-shop
 * (`<shop>.web.<spin>`), its bare apex being the platform "unknown shop" page.
 */

function print(line = ""): void {
    process.stdout.write(`${line}\n`);
}

export function printHandoffCard(meta: SpinMeta, opts: { withWeb: boolean; withMarketing: boolean; withMcp: boolean }): void {
    const { slug } = meta;
    const caddyHttps = requirePort(meta, "caddyHttps");
    const apex = `https://${slug}.raayti.localhost:${caddyHttps}`;
    const base = (host: string) => `https://${host}.${slug}.raayti.localhost:${caddyHttps}`;

    print();
    print(c.bold(c.green("ready")));
    print(`  ${c.bold("dashboard")}`);
    print(`    home    ${c.cyan(apex)} ${c.dim("(live URLs + health + actions)")}`);
    print(`  ${c.bold("app")} ${c.dim("(one admin host, the shop in the path · storefronts per shop)")}`);
    print(`    admin   ${c.cyan(base("admin"))} ${c.dim(`(sign in once: ${TEAM_LOGIN.email}, ${TEAM_LOGIN.roles})`)}`);
    for (const tenant of DEMO_TENANTS) {
        print(`       ${tenant.slug.padEnd(7)} ${c.cyan(`${base("admin")}/${tenant.slug}`)} ${c.dim(`(${tenant.ownerEmail})`)}`);
    }
    print(`    api     ${c.cyan(base("api"))} ${c.dim(`(host :${meta.ports.api})`)}`);
    if (opts.withWeb) {
        print(`    web     ${c.cyan(base("web"))} ${c.dim("(platform · open a shop ↓)")}`);
        for (const tenant of DEMO_TENANTS) {
            print(
                `       ${tenant.slug.padEnd(7)} ${c.cyan(`https://${tenant.slug}.web.${slug}.raayti.localhost:${caddyHttps}`)}`,
            );
        }
    }
    if (opts.withMarketing && typeof meta.ports.marketing === "number") {
        print(`    www     ${c.cyan(base("www"))} ${c.dim(`(raayti.com landing · host :${meta.ports.marketing})`)}`);
    }
    if (opts.withMcp && typeof meta.ports.mcp === "number") {
        print(`    mcp     ${c.cyan(`${base("mcp")}/mcp`)} ${c.dim(`(MCP server for AI apps · host :${meta.ports.mcp})`)}`);
    }
    if (meta.profile === "full") {
        print(`  ${c.bold("observability")}`);
        const dsnNote = meta.glitchtipDsn ? "DSN wired" : "DSN pending";
        print(`    grafana ${c.cyan(base("grafana"))}`);
        print(`    errors  ${c.cyan(base("errors"))} ${c.dim(`(${dsnNote})`)}`);
        print(`    uptime  ${c.cyan(base("uptime"))}`);
        print(`    prom    ${c.cyan(base("prom"))}`);
        print(`    alerts  ${c.cyan(base("alerts"))}`);
    }
    print(`  ${c.bold("search")}`);
    print(`    meili   ${c.cyan(base("search"))} ${c.dim(`(key in ${slug}.json)`)}`);
    print(`  ${c.bold("media")}`);
    print(
        `    s3      ${c.cyan(`http://localhost:${requirePort(meta, "minio")}/${MINIO.bucket}`)} ${c.dim(`(console ${base("storage")} · ${MINIO.user} / ${MINIO.password})`)}`,
    );
    print(`  ${c.bold("data + dev")}`);
    if (meta.withPdf)
        print(`    pdf     ${c.cyan(`http://127.0.0.1:${requirePort(meta, "gotenberg")}`)} ${c.dim("(Gotenberg)")}`);
    print(`    mail    ${c.cyan(base("mail"))} ${c.dim(`(smtp localhost:${requirePort(meta, "mailpitSmtp")})`)}`);
    print(`    redis   ${c.cyan(base("redis"))} ${c.dim(`(redis-cli on :${requirePort(meta, "redis")})`)}`);
    print(`    db      ${c.cyan(base("db"))} ${c.dim(`(psql on :${meta.ports.db})`)}`);
    print(`    pgadmin ${c.cyan(`http://localhost:${meta.ports.pgadmin}`)}`);
    print(`  login   ${TEAM_LOGIN.email} or a shop's owner email above / ${c.cyan(DEMO_TENANT_PASSWORD)}`);
    print(`  profile ${meta.profile}${meta.profile === "lite" ? c.dim(`  (add observability: pnpm spin upgrade ${slug})`) : ""}`);
    print(`  stop    ${c.cyan(`pnpm spin stop ${slug}`)}`);
    print();
    print(
        c.dim(
            `caddy: *.${slug}.raayti.localhost → 127.0.0.1; local-CA certs. Run \`just trust\` once per machine if you see TLS warnings (WSL: updates the Windows store).`,
        ),
    );
}
