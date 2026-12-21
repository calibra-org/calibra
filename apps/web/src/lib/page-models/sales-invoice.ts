import "server-only";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { getMoneyConfig, getRegions, getSalesInvoice, getShopProfile } from "#/lib/data";
import { salesInvoiceMetadata, salesInvoiceMoney } from "#/lib/sales-invoice/document";
import { SALES_INVOICE_TOKEN_PARAM } from "#/lib/sales-invoice/request";
import { salesInvoiceReturn } from "#/lib/sales-invoice/view-state";

export type SalesInvoiceSearch = Promise<Record<string, string | string[] | undefined>>;

/** What a messenger shows for the link: the shop and «فاکتور», the same for every document (§7.1). */
export async function loadSalesInvoiceMetadata(): Promise<Metadata> {
    const [{ branding }, t] = await Promise.all([getShopProfile(), getTranslations("salesInvoice")]);
    return salesInvoiceMetadata({
        shop: branding.name,
        logoUrl: branding.logoUrl ?? null,
        label: t("metaTitle"),
        description: t("metaDescription"),
    });
}

/**
 * Everything the pay page renders from, for both templates. Reads the token off the query (the proxy put
 * it there), so call it inside a live hole. An unknown link is the shop's 404.
 */
export async function loadSalesInvoice(searchParams: SalesInvoiceSearch) {
    const query = await searchParams;
    const given = query[SALES_INVOICE_TOKEN_PARAM];
    const token = typeof given === "string" ? given : null;
    const invoice = await getSalesInvoice(token);
    if (token === null || invoice === null) return notFound();
    const [shopMoney, locale, { branding }, regions] = await Promise.all([
        getMoneyConfig(),
        getLocale(),
        getShopProfile(),
        invoice.requires_address && invoice.address === null ? getRegions() : [],
    ]);
    return {
        token,
        invoice,
        returned: salesInvoiceReturn(query),
        money: salesInvoiceMoney(invoice.currency_display, shopMoney, locale),
        regions,
        shopName: branding.name,
    };
}
