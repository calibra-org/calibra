import { logoUrl, providerBrand } from "@raayti/shared/provider-logos";
import { useTranslations } from "next-intl";

import { iconButtonClasses } from "../ui/styles";

import { CopyLinkButton } from "./copy-link";

const NETWORKS = ["telegram", "whatsapp", "x"] as const;
type Network = (typeof NETWORKS)[number];

/** The network's share address for a page (`url` absolute) and its title. */
export function shareHref(network: Network, url: string, title: string): string {
    const u = encodeURIComponent(url);
    const text = encodeURIComponent(title);
    if (network === "telegram") return `https://t.me/share/url?url=${u}&text=${text}`;
    if (network === "whatsapp") return `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`;
    return `https://x.com/intent/post?url=${u}&text=${text}`;
}

/**
 * Share a post: Telegram, WhatsApp and X (their marks from the shared provider registry, painted in
 * the text colour through a CSS mask, so nothing loads from the networks) and a copy-link island.
 * Without the shop's origin only the copy button shows (it copies the address bar).
 */
export function ShareBar({ url, title }: { url: string | null; title: string }) {
    const t = useTranslations("bazaar.blog.share");
    return (
        <section aria-label={t("title")} className="flex flex-wrap items-center gap-2">
            <span className="me-1 text-body-sm font-bold text-muted-foreground">{t("title")}</span>
            {url
                ? NETWORKS.map((network) => {
                      const logo = providerBrand(network)?.logo;
                      const mask = logo ? `url("${logoUrl(logo)}") center / contain no-repeat` : undefined;
                      return (
                          <a
                              key={network}
                              href={shareHref(network, url, title)}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={t(network)}
                              title={t(network)}
                              className={iconButtonClasses({ variant: "surface" })}
                          >
                              <span aria-hidden="true" className="block size-5 bg-current" style={{ mask, WebkitMask: mask }} />
                          </a>
                      );
                  })
                : null}
            <CopyLinkButton url={url} label={t("copyLink")} copied={t("copied")} failed={t("copyFailed")} />
        </section>
    );
}
