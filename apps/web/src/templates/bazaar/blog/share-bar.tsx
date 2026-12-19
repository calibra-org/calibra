import { logoUrl, providerBrand } from "@raayti/shared/provider-logos";
import { useLocale, useTranslations } from "next-intl";

import { shareNetworks } from "#/lib/blog/share";

import { ShareButtons, type ShareLabels, type ShareTarget, ShareTrigger } from "./share-trigger";

/** The networks to offer in this locale, each with its name and its mono mark as a CSS mask (nothing loads from the networks). */
function useShareTargets(): ShareTarget[] {
    const t = useTranslations("bazaar.blog.share");
    const locale = useLocale();
    return shareNetworks(locale).map((network) => {
        const logo = providerBrand(network)?.logo;
        return {
            network,
            label: t(network),
            mask: logo ? `url("${logoUrl(logo)}") center / contain no-repeat` : undefined,
        };
    });
}

function useShareLabels(): ShareLabels {
    const t = useTranslations("bazaar.blog.share");
    return { share: t("title"), copyLink: t("copyLink"), copied: t("copied"), failed: t("copyFailed") };
}

/** The byline row's share button (system share sheet, else a popover). */
export function PostShareTrigger({ url, title }: { url: string | null; title: string }) {
    return <ShareTrigger url={url} title={title} targets={useShareTargets()} labels={useShareLabels()} />;
}

/**
 * The end-of-post share row: «اشتراک‌گذاری» with copy link, Telegram and WhatsApp (X in English) as
 * round muted buttons, plus the system share sheet where the browser has one. Without the shop's
 * origin the buttons share the address bar.
 */
export function ShareBar({ url, title }: { url: string | null; title: string }) {
    const t = useTranslations("bazaar.blog.share");
    return (
        <section aria-labelledby="post-share" className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="post-share" className="text-meta font-bold text-muted-foreground">
                {t("title")}
            </h2>
            <ShareButtons url={url} title={title} targets={useShareTargets()} labels={{ ...useShareLabels(), more: t("more") }} />
        </section>
    );
}
