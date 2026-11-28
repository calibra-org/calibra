"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

/**
 * The console's resolved theme, read from the `.dark` class SSR writes on `<html>` (see
 * `lib/theme.ts`) and kept live via a `MutationObserver` so a theme toggle re-themes the embed.
 */
function useResolvedTheme(): "light" | "dark" {
    const [theme, setTheme] = useState<"light" | "dark">("dark");
    useEffect(() => {
        const root = document.documentElement;
        const read = () => setTheme(root.classList.contains("dark") ? "dark" : "light");
        read();
        const observer = new MutationObserver(read);
        observer.observe(root, { attributes: true, attributeFilter: ["class"] });
        return () => observer.disconnect();
    }, []);
    return theme;
}

/**
 * Embedded Grafana panel for a tenant's operational metrics (RULE D — infra metrics stay in
 * Grafana, not rebuilt natively). Builds the iframe `src` from `NEXT_PUBLIC_GRAFANA_BASE` +
 * dashboard uid + `var-tenant=<id>`, passing the console's resolved theme (C7) and re-keying the
 * iframe when it flips. When the base URL isn't configured it renders a single muted line instead of
 * a placeholder box.
 */
export function GrafanaEmbed({ tenantId }: { tenantId: number }) {
    const t = useTranslations("Metrics");
    const theme = useResolvedTheme();
    const base = process.env.NEXT_PUBLIC_GRAFANA_BASE;
    const uid = process.env.NEXT_PUBLIC_GRAFANA_TENANT_DASHBOARD_UID ?? "tenant-ops";

    if (!base) {
        return <p className="text-muted-foreground text-sm">{t("grafanaMissing")}</p>;
    }

    const src = `${base.replace(/\/+$/, "")}/d/${uid}?orgId=1&kiosk&theme=${theme}&var-tenant=${tenantId}`;
    return (
        <iframe
            key={theme}
            title={t("opsPanel")}
            src={src}
            className="h-64 w-full rounded-lg border border-border"
            sandbox="allow-scripts allow-same-origin"
        />
    );
}
