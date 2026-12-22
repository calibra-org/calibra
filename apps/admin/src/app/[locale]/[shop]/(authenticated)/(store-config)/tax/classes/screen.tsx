import { getTranslations } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { TaxClassesView } from "#/views/store-config/tax/tax-classes-view";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export async function TaxClassesScreen() {
    const t = await getTranslations("Tax");
    return (
        <ClientMessages namespaces={["Tax.classes", "Tax.tabs"]}>
            <section className="flex flex-col gap-3">
                <TaxClassesView header={{ title: t("title"), subtitle: t("subtitle") }} />
            </section>
        </ClientMessages>
    );
}
