import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { RecordHeader } from "#/components/record/record-header";
import { SamplesCard } from "#/components/samples/samples-card";
import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadataFor, type TabPage } from "#/lib/tab/metadata";
import { CheckoutSettings } from "#/views/settings/checkout/checkout-settings";
import { DateTimeSettings } from "#/views/settings/datetime/datetime-settings";
import { GeneralSettings } from "#/views/settings/general/general-settings";
import { MediaSettings } from "#/views/settings/media/media-settings";
import { NotificationsSettings } from "#/views/settings/notifications/notifications-settings";
import { RecommendationsSettings } from "#/views/settings/recommendations/recommendations-settings";
import { SettingsSaveButton, SettingsSaveScope } from "#/views/settings/settings-save";
import { GenericSettingsView } from "#/views/store-config/settings/generic-settings-view";

interface PageProps {
    params: Promise<{ locale: string; group: string; shop: string }>;
}

/**
 * Groups reachable under `/settings/*`. `products` / `returns` render the registry-driven
 * {@link GenericSettingsView}; the tax group's options live in the Tax section (`/tax/options`).
 */
const GROUPS = ["general", "datetime", "media", "products", "checkout", "notifications", "returns", "recommendations"] as const;
type PageGroup = (typeof GROUPS)[number];

const TAB_PAGES = {
    general: "settingsGeneral",
    datetime: "settingsDatetime",
    media: "settingsMedia",
    products: "settingsProducts",
    checkout: "settingsCheckout",
    notifications: "settingsNotifications",
    returns: "settingsReturns",
    recommendations: "settingsRecommendations",
} as const satisfies Record<PageGroup, TabPage>;

function isPageGroup(value: string): value is PageGroup {
    return (GROUPS as readonly string[]).includes(value);
}

/** Groups with a bespoke client view that fetches its own data + owns its saving. */
type DedicatedGroup = "general" | "datetime" | "media" | "notifications" | "checkout" | "recommendations";

function isDedicatedView(group: PageGroup): group is DedicatedGroup {
    return (
        group === "general" ||
        group === "datetime" ||
        group === "media" ||
        group === "notifications" ||
        group === "checkout" ||
        group === "recommendations"
    );
}

function DedicatedView({ group }: { group: DedicatedGroup }) {
    if (group === "general") return <GeneralSettings />;
    if (group === "checkout") return <CheckoutSettings />;
    if (group === "recommendations") {
        return (
            <ClientMessages namespaces={["Recommendations", "ProductPicker"]}>
                <RecommendationsSettings />
            </ClientMessages>
        );
    }
    if (group === "datetime") return <DateTimeSettings />;
    if (group === "media") return <MediaSettings />;
    return <NotificationsSettings />;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale, group } = await params;
    return tabMetadataFor(locale, isPageGroup(group) ? TAB_PAGES[group] : "notFound");
}

/**
 * Settings group screen — thin server shell. Keeps the server-side `notFound()` gate for unknown
 * group keys, then delegates rendering: `general`/`datetime`/`media`/`notifications` to their bespoke
 * client views, `products`/`returns` to the live {@link GenericSettingsView}.
 */
export default async function SettingsGroupPage({ params }: PageProps) {
    const { locale, group, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "settings.manage");
    if (!isPageGroup(group)) notFound();
    const t = await getTranslations("Settings");
    /**
     * Each group titles itself, as the tax / shipping / payments sections do. Form groups save from
     * the sticky header's one primary (spec §6.8), which also shows the unsaved-changes note and
     * Discard; switch-only groups (checkout, notifications, recommendations) autosave.
     */
    const autosaves = group === "checkout" || group === "notifications" || group === "recommendations";
    const header = (
        <RecordHeader
            title={t(`groups.${group}`)}
            subtitle={t(`groupSubtitles.${group}`)}
            sticky={!autosaves}
            primaryAction={autosaves ? undefined : <SettingsSaveButton />}
        />
    );

    return (
        <SettingsSaveScope>
            <div className="flex flex-col gap-5">
                {header}
                {isDedicatedView(group) ? <DedicatedView group={group} /> : <GenericSettingsView group={group} />}
                {group === "general" && <SamplesCard />}
            </div>
        </SettingsSaveScope>
    );
}
