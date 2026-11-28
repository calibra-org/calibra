"use client";

import { SubTabs } from "#/components/SubTabs";
import { GenericSettingsView } from "#/views/store-config/settings/generic-settings-view";

import { TAX_TABS } from "./tax-tabs";

/** Tax options tab — the registry-driven `tax` settings group (prices include tax). */
export function TaxOptionsView() {
    return (
        <>
            <SubTabs namespace="Tax.tabs" tabs={TAX_TABS} />
            <GenericSettingsView group="tax" />
        </>
    );
}
