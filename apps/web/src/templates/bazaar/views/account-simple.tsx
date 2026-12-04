import { BellRing, FileDown, History } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { ShopperProfile } from "#/lib/account-data";
import type { AddressOwner } from "#/lib/address";
import { toCardProduct } from "#/lib/client/card-product";
import type { CustomerAddress, CustomerDownload, Product, ProductAlert, Region } from "#/lib/data";
import { formatDate, localDigits } from "#/lib/format";
import { routes } from "#/lib/routes";

import { AddressBook } from "../account/address-book";
import { AlertList, ClearHistoryButton, DownloadButton } from "../account/misc";
import { AccountPage } from "../account/parts";
import { PersonalInfo } from "../account/personal-info";
import { EmptySuggestions } from "../product/empty-suggestions";
import { ProductCard } from "../product/product-card";
import { ButtonLink } from "../ui/button";
import { EmptyState } from "../ui/feedback";

/** The hairline product grid account pages share (recently viewed, a list's items). */
export const ACCOUNT_GRID =
    "grid grid-cols-2 overflow-hidden rounded-tile border-s border-t border-divider bg-surface md:grid-cols-3 xl:grid-cols-4";

/** One cell of {@link ACCOUNT_GRID}: draws its own end and bottom hairline so a short last row stays clean. */
export const ACCOUNT_GRID_CELL = "min-w-0 border-e border-b border-divider";

/** `/account/addresses`: the address book. */
export function AccountAddressesView({
    addresses,
    regions,
    owner,
}: {
    addresses: CustomerAddress[];
    regions: Region[];
    owner: AddressOwner | null;
}) {
    const t = useTranslations("account");
    return (
        <AccountPage title={t("addresses")}>
            <AddressBook addresses={addresses} regions={regions} owner={owner} />
        </AccountPage>
    );
}

/** `/account/profile`: personal info, each field edited on its own. */
export function AccountProfileView({ profile }: { profile: ShopperProfile }) {
    const t = useTranslations("personal");
    return (
        <AccountPage title={t("title")}>
            <PersonalInfo profile={profile} />
        </AccountPage>
    );
}

/** `/account/recently-viewed`: the last products the shopper looked at (newest first), clear-all. */
export function AccountRecentlyViewedView({ products }: { products: Product[] }) {
    const t = useTranslations("recent");
    const th = useTranslations("bazaar.catalog");
    return (
        <AccountPage
            title={t("title")}
            subtitle={t("pageBody")}
            actions={products.length > 0 ? <ClearHistoryButton /> : undefined}
        >
            {products.length === 0 ? (
                <div className="rounded-tile border border-divider bg-surface">
                    <EmptyState
                        icon={History}
                        title={t("empty")}
                        body={t("emptyBody")}
                        action={<ButtonLink href={routes.products.generate()}>{t("browse")}</ButtonLink>}
                    />
                    <div className="px-4 pb-4">
                        <EmptySuggestions bestTitle={th("popularNow")} newestTitle={th("newestProducts")} />
                    </div>
                </div>
            ) : (
                <ul className={ACCOUNT_GRID}>
                    {products.map((product) => (
                        <li key={product.id} className={ACCOUNT_GRID_CELL}>
                            <ProductCard product={toCardProduct(product)} variant="grid" showHeart />
                        </li>
                    ))}
                </ul>
            )}
        </AccountPage>
    );
}

/** `/account/alerts`: back-in-stock and price-drop alerts the shopper asked for. */
export function AccountAlertsView({ alerts }: { alerts: ProductAlert[] }) {
    const t = useTranslations("alerts");
    const tb = useTranslations("bazaar.account");
    return (
        <AccountPage title={t("title")} subtitle={t("pageBody")}>
            {alerts.length === 0 ? (
                <div className="rounded-tile border border-divider bg-surface">
                    <EmptyState
                        icon={BellRing}
                        title={t("empty")}
                        body={t("emptyBody")}
                        action={
                            <ButtonLink href={routes.products.generate()} variant="outline">
                                {tb("browseProducts")}
                            </ButtonLink>
                        }
                    />
                </div>
            ) : (
                <AlertList alerts={alerts} />
            )}
        </AccountPage>
    );
}

/**
 * `/account/downloads`: download grants from digital purchases, with remaining downloads and expiry.
 * The API's grant row carries ids only (no product / file name yet), so rows are labelled by order.
 */
export function AccountDownloadsView({ downloads }: { downloads: CustomerDownload[] }) {
    const t = useTranslations("account");
    const to = useTranslations("order");
    const locale = useLocale();
    return (
        <AccountPage title={t("downloads")}>
            {downloads.length === 0 ? (
                <div className="rounded-tile border border-divider bg-surface">
                    <EmptyState icon={FileDown} title={t("noDownloads")} />
                </div>
            ) : (
                <ul className="divide-y divide-divider rounded-tile border border-divider bg-surface">
                    {downloads.map((grant) => {
                        const left =
                            grant.download_limit === null || grant.download_limit === undefined
                                ? null
                                : Math.max(0, grant.download_limit - grant.downloads_used);
                        return (
                            <li key={grant.id} className="flex items-center gap-3 p-4">
                                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink">
                                    <FileDown aria-hidden="true" className="size-5" />
                                </span>
                                <div className="min-w-0 flex-1 text-body">
                                    <p className="font-bold text-foreground">
                                        {grant.order_id
                                            ? to("number", { number: localDigits(grant.order_id, locale) })
                                            : `#${grant.id}`}
                                    </p>
                                    <p className="text-body-sm text-muted-foreground">
                                        {left === null ? t("unlimited") : t("downloadsLeft", { count: left })}
                                        {grant.expires_at
                                            ? ` · ${t("expires", { date: formatDate(grant.expires_at, locale) })}`
                                            : ""}
                                    </p>
                                </div>
                                {left === 0 ? null : <DownloadButton id={grant.id} />}
                            </li>
                        );
                    })}
                </ul>
            )}
        </AccountPage>
    );
}
