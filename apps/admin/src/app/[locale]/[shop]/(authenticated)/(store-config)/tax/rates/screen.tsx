import { getTranslations } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { TaxRatesView } from "#/views/store-config/tax/tax-rates-view";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export async function TaxRatesScreen() {
    const t = await getTranslations("Tax");
    return (
        <ClientMessages namespaces={["Tax.rates", "Tax.tabs"]}>
            <section className="flex flex-col gap-3">
                <TaxRatesView header={{ title: t("title"), subtitle: t("subtitle") }} />
            </section>
        </ClientMessages>
    );
}
