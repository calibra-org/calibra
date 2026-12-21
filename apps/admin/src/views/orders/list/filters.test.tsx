import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import fa from "../../../../messages/fa.json";

import { useOrderFilters } from "./filters";

function Sources() {
    const { facets } = useOrderFilters();
    const source = facets.find((facet) => facet.paramKey === "source");
    return <p>{source?.options.map((option) => `${option.value}=${String(option.label)}`).join(",")}</p>;
}

it("offers «فاکتور» as an order source", () => {
    const html = renderToStaticMarkup(
        <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
            <Sources />
        </NextIntlClientProvider>,
    );
    expect(html).toContain("sales_invoice=فاکتور");
});
