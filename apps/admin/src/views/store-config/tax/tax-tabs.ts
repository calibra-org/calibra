import { routes } from "#/lib/routes";

/** Sub-tabs shared by every screen in the Tax section. */
export const TAX_TABS = [
    { href: routes.tax.classes.generate(), labelKey: "classes" },
    { href: routes.tax.rates.generate(), labelKey: "rates" },
    { href: routes.tax.options.generate(), labelKey: "options" },
];
