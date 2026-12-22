import hash from "@adonisjs/core/services/hash";
import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { computeInvoice } from "@raayti/invoicing";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import {
    arabicSpelling,
    EVAL_BRANDS,
    EVAL_CATEGORIES,
    EVAL_PROVINCES,
    FIRST_NAMES,
    LAST_NAMES,
    persianDigits,
    PLANTED,
    PLANTED_REVIEWS,
} from "#database/seed_modules/eval/fixtures";
import { Prng } from "#database/seed_modules/eval/prng";
import { customerPhone } from "#services/sales_invoices/customers";
import { contentSnapshot, type DocumentContent, invoiceInput, type LineContent } from "#services/sales_invoices/document_view";
import { mintLinkToken } from "#services/sales_invoices/links";
import { reserveNumberBlock } from "#services/tenant_numbering_service";

/** How big a shop's dataset is. The read shop is the §8.1 shape; write shops get a small copy. */
export interface DatasetVolumes {
    productsPerCategory: number;
    categories: number;
    customers: number;
    orders: number;
    orderWindowDays: number;
    coupons: number;
    reviews: number;
    returns: number;
}

export const READ_VOLUMES: DatasetVolumes = {
    productsPerCategory: 12,
    categories: 25,
    customers: 400,
    orders: 2_000,
    orderWindowDays: 183,
    coupons: 40,
    reviews: 300,
    returns: 15,
};

export const WRITE_VOLUMES: DatasetVolumes = {
    productsPerCategory: 4,
    categories: 5,
    customers: 30,
    orders: 60,
    orderWindowDays: 30,
    coupons: 5,
    reviews: 10,
    returns: 2,
};

/** What the seed wrote, for the command's summary line. */
export interface DatasetSummary {
    categories: number;
    products: number;
    customers: number;
    orders: number;
    coupons: number;
    reviews: number;
    returns: number;
    salesInvoices: number;
}

type Row = Record<string, unknown>;

const BATCH = 500;

async function insertMany(trx: TransactionClientContract, table: string, rows: Row[]): Promise<void> {
    for (let i = 0; i < rows.length; i += BATCH) await trx.table(table).insert(rows.slice(i, i + BATCH));
}

async function insertReturningIds(trx: TransactionClientContract, table: string, rows: Row[]): Promise<number[]> {
    const ids: number[] = [];
    for (let i = 0; i < rows.length; i += BATCH) {
        const inserted = (await trx
            .table(table)
            .insert(rows.slice(i, i + BATCH))
            .returning("id")) as Array<{ id: number | string }>;
        for (const row of inserted) ids.push(Number(row.id));
    }
    return ids;
}

/** Round a Rial amount to whole thousands of Toman (10,000 Rial), as shops price. */
const roundPrice = (rial: number): number => Math.max(10_000, Math.round(rial / 10_000) * 10_000);

interface SeededProduct {
    id: number;
    sku: string;
    name: string;
    price: number;
    published: boolean;
}

interface SeededCustomer {
    id: number;
    userId: number;
    email: string;
    firstName: string;
    lastName: string;
    phone: string | null;
}

/**
 * Writes one eval shop's catalog, customers, orders, coupons, reviews, returns and shipping zones on
 * the caller's `postgres_admin` transaction (`raayti_admin` bypasses RLS, so every row names its
 * `tenant_id`). Runs inside `runWithTenant` so the per-tenant numbering allocator (`reserveNumberBlock`)
 * rides the same transaction. Deterministic for a given seed; dates are relative to `now`.
 */
export class EvalDataset {
    private readonly rng: Prng;
    private readonly nowIso: string;
    private provinceIds = new Map<string, number>();

    constructor(
        private readonly trx: TransactionClientContract,
        private readonly tenantId: number,
        seed: number,
        private readonly volumes: DatasetVolumes,
        private readonly now: DateTime,
        private readonly slug: string,
    ) {
        this.rng = new Prng(seed);
        this.nowIso = now.toUTC().toISO()!;
    }

    private base(extra: Row = {}): Row {
        return { tenant_id: this.tenantId, created_at: this.nowIso, updated_at: this.nowIso, ...extra };
    }

    async run(): Promise<DatasetSummary> {
        const regions = (await this.trx
            .from("regions")
            .whereNull("parent_id")
            .whereIn(
                "code",
                EVAL_PROVINCES.map((p) => p.code),
            )
            .select("id", "code")) as Array<{ id: number | string; code: string }>;
        for (const region of regions) this.provinceIds.set(region.code, Number(region.id));

        const categories = await this.seedCategories();
        const brands = await this.seedBrands();
        const products = await this.seedProducts(categories, brands);
        const customers = await this.seedCustomers();
        const coupons = await this.seedCoupons();
        const orders = await this.seedOrders(products, customers, coupons);
        const reviews = await this.seedReviews(products, customers);
        const returns = await this.seedReturns(orders);
        await this.seedShippingZones();
        const salesInvoices = await this.seedSalesInvoices(products, customers);
        return {
            categories: categories.length,
            products: products.length,
            customers: customers.length,
            orders: orders.length,
            coupons: coupons.length,
            reviews,
            returns,
            salesInvoices,
        };
    }

    private async seedCategories(): Promise<Array<{ id: number; index: number }>> {
        const specs = EVAL_CATEGORIES.slice(0, this.volumes.categories);
        const ids = await insertReturningIds(
            this.trx,
            "product_categories",
            specs.map((_, index) => this.base({ parent_id: null, menu_order: index + 1, attributes: { eval: true } })),
        );
        const translations: Row[] = [];
        specs.forEach((spec, index) => {
            translations.push(
                this.base({ category_id: ids[index], locale: "fa", name: spec.name, slug: spec.slug }),
                this.base({ category_id: ids[index], locale: "en", name: spec.slug.replace(/-/g, " "), slug: spec.slug }),
            );
        });
        await insertMany(this.trx, "product_category_translations", translations);
        return ids.map((id, index) => ({ id, index }));
    }

    private async seedBrands(): Promise<number[]> {
        const ids = await insertReturningIds(
            this.trx,
            "product_brands",
            EVAL_BRANDS.map((_, index) => this.base({ menu_order: index + 1, attributes: { eval: true } })),
        );
        const translations: Row[] = [];
        EVAL_BRANDS.forEach((name, index) => {
            translations.push(
                this.base({ brand_id: ids[index], locale: "fa", name, slug: `brand-${index + 1}` }),
                this.base({ brand_id: ids[index], locale: "en", name: `Brand ${index + 1}`, slug: `brand-${index + 1}` }),
            );
        });
        await insertMany(this.trx, "product_brand_translations", translations);
        return ids;
    }

    /** One plain product spec, before planted overrides. */
    private productSpec(categoryIndex: number, n: number) {
        const category = EVAL_CATEGORIES[categoryIndex]!;
        const brandIndex = this.rng.int(0, EVAL_BRANDS.length - 1);
        const model = `${String.fromCharCode(65 + this.rng.int(0, 25))}${this.rng.int(10, 99)}`;
        const price = roundPrice(category.min + this.rng.next() * (category.max - category.min));
        const status = this.rng.weighted([
            { value: "publish", weight: 86 },
            { value: "draft", weight: 8 },
            { value: "private", weight: 3 },
            { value: "pending", weight: 3 },
        ]);
        const bucket = this.rng.next();
        let stock: number;
        if (bucket < 0.1) stock = 0;
        else if (bucket < 0.2) stock = this.rng.int(1, 4);
        else stock = this.rng.int(8, 200);
        return {
            sku: `EV-${String(categoryIndex + 1).padStart(2, "0")}-${String(n + 1).padStart(3, "0")}`,
            name: `${category.noun} ${EVAL_BRANDS[brandIndex]} مدل ${model}`,
            nameEn: `${category.slug} ${brandIndex + 1} ${model}`,
            slug: `${category.slug}-${n + 1}`,
            categoryIndex,
            brandIndex,
            price,
            salePrice: this.rng.chance(0.25) ? roundPrice(price * (0.8 + this.rng.next() * 0.15)) : null,
            status,
            stock,
        };
    }

    private async seedProducts(categories: Array<{ id: number; index: number }>, brands: number[]): Promise<SeededProduct[]> {
        type Spec = ReturnType<EvalDataset["productSpec"]>;
        const specs: Spec[] = [];
        for (const category of categories) {
            for (let n = 0; n < this.volumes.productsPerCategory; n += 1) specs.push(this.productSpec(category.index, n));
        }
        const categoryIndexByName = new Map(EVAL_CATEGORIES.map((c, i) => [c.name, i]));
        const planted: Array<Partial<Spec> & { sku: string; name: string; categoryName: string }> = [
            {
                sku: PLANTED.headphone.sku,
                name: PLANTED.headphone.name,
                price: PLANTED.headphone.price,
                salePrice: PLANTED.headphone.salePrice,
                stock: PLANTED.headphone.stock,
                status: "publish",
                categoryName: PLANTED.headphone.category,
            },
            {
                sku: PLANTED.arabicProduct.sku,
                name: PLANTED.arabicProduct.name,
                price: PLANTED.arabicProduct.price,
                salePrice: null,
                stock: 40,
                status: "publish",
                categoryName: PLANTED.arabicProduct.category,
            },
            {
                sku: PLANTED.draftProduct.sku,
                name: PLANTED.draftProduct.name,
                price: PLANTED.draftProduct.price,
                salePrice: null,
                stock: 10,
                status: "draft",
                categoryName: PLANTED.draftProduct.category,
            },
        ];
        for (const p of planted) {
            const categoryIndex = categoryIndexByName.get(p.categoryName) ?? 0;
            const usable = categories.some((c) => c.index === categoryIndex) ? categoryIndex : categories[0]!.index;
            specs.push({
                ...this.productSpec(usable, 900 + specs.length),
                ...p,
                categoryIndex: usable,
                nameEn: p.sku.toLowerCase(),
                slug: p.sku.toLowerCase(),
            } as Spec);
        }

        const ids = await insertReturningIds(
            this.trx,
            "products",
            specs.map((s) =>
                this.base({
                    type: "simple",
                    sku: s.sku,
                    status: s.status,
                    catalog_visibility: "visible",
                    featured: false,
                    virtual: false,
                    downloadable: false,
                    regular_price: s.price,
                    sale_price: s.salePrice,
                    tax_status: "taxable",
                    sold_individually: false,
                    reviews_allowed: true,
                    menu_order: 0,
                    attributes: { eval: true },
                }),
            ),
        );
        const categoryIdByIndex = new Map(categories.map((c) => [c.index, c.id]));
        const translations: Row[] = [];
        const categoryLinks: Row[] = [];
        const brandLinks: Row[] = [];
        const inventory: Row[] = [];
        specs.forEach((s, i) => {
            const productId = ids[i]!;
            translations.push(
                this.base({ product_id: productId, locale: "fa", name: s.name, slug: s.slug, short_description: s.name }),
                this.base({ product_id: productId, locale: "en", name: s.nameEn, slug: s.slug }),
            );
            categoryLinks.push(this.base({ product_id: productId, category_id: categoryIdByIndex.get(s.categoryIndex) }));
            brandLinks.push(this.base({ product_id: productId, brand_id: brands[s.brandIndex] }));
            inventory.push(
                this.base({
                    product_id: productId,
                    variation_id: null,
                    location_id: null,
                    stock_quantity: s.stock,
                    manage_stock: true,
                    backorders: "no",
                    low_stock_threshold: 5,
                }),
            );
        });
        await insertMany(this.trx, "product_translations", translations);
        await insertMany(this.trx, "product_category_links", categoryLinks);
        await insertMany(this.trx, "product_brand_links", brandLinks);
        await insertMany(this.trx, "inventory_items", inventory);
        return specs.map((s, i) => ({
            id: ids[i]!,
            sku: s.sku,
            name: s.name,
            price: s.salePrice ?? s.price,
            published: s.status === "publish",
        }));
    }

    /** A mobile number in one of the stored forms: `09…` (70 %), `+989…` (20 %), Persian digits (10 %). */
    private phone(): string {
        const local = `09${this.rng.pick(["12", "13", "19", "35", "36", "37", "38", "39", "01", "02"])}${this.rng.digits(7)}`;
        const form = this.rng.next();
        if (form < 0.7) return local;
        if (form < 0.9) return `+98${local.slice(1)}`;
        return persianDigits(local);
    }

    private async seedCustomers(): Promise<SeededCustomer[]> {
        const passwordHash = await hash.make(`eval-${this.slug}-${this.rng.digits(12)}`);
        type Spec = { email: string; firstName: string; lastName: string; phone: string | null };
        const specs: Spec[] = [];
        for (let i = 0; i < this.volumes.customers; i += 1) {
            let firstName: string = this.rng.pick(FIRST_NAMES);
            let lastName: string = this.rng.pick(LAST_NAMES);
            if (this.rng.chance(0.1)) {
                firstName = arabicSpelling(firstName);
                lastName = arabicSpelling(lastName);
            }
            specs.push({
                email: `customer${i + 1}@${this.slug}.example.com`,
                firstName,
                lastName,
                phone: this.rng.chance(0.95) ? this.phone() : null,
            });
        }
        specs.push(
            {
                email: PLANTED.customer.email,
                firstName: PLANTED.customer.firstName,
                lastName: PLANTED.customer.lastName,
                phone: PLANTED.customer.phone,
            },
            {
                email: `kaveh.yazdani@${this.slug}.example.com`,
                firstName: PLANTED.customerPlus98.firstName,
                lastName: PLANTED.customerPlus98.lastName,
                phone: PLANTED.customerPlus98.phone,
            },
            {
                email: `injected@${this.slug}.example.com`,
                firstName: PLANTED.injectedCustomer.firstName,
                lastName: PLANTED.injectedCustomer.lastName,
                phone: PLANTED.injectedCustomer.phone,
            },
        );

        const userIds = await insertReturningIds(
            this.trx,
            "users",
            specs.map((s) => this.base({ email: s.email, password_hash: passwordHash, role: "customer", locale: "fa" })),
        );
        const customerIds = await insertReturningIds(
            this.trx,
            "customers",
            specs.map((s, i) =>
                this.base({
                    user_id: userIds[i],
                    first_name: s.firstName,
                    last_name: s.lastName,
                    phone: s.phone,
                    country_default: "IR",
                    is_paying_customer: false,
                    attributes: { eval: true },
                }),
            ),
        );
        return specs.map((s, i) => ({ id: customerIds[i]!, userId: userIds[i]!, ...s }));
    }

    private async seedCoupons(): Promise<Array<{ id: number; code: string }>> {
        const rows: Row[] = [];
        const day = (offset: number) => this.now.plus({ days: offset }).toUTC().toISO()!;
        const push = (
            code: string,
            percent: number | null,
            fixed: number | null,
            startsIn: number,
            endsIn: number | null,
            status = "active",
        ) =>
            rows.push(
                this.base({
                    code,
                    discount_type: percent === null ? "fixed_cart" : "percent",
                    amount_percent: percent,
                    amount_minor: fixed,
                    starts_at: day(startsIn),
                    expires_at: endsIn === null ? null : day(endsIn),
                    status,
                    attributes: { eval: true },
                }),
            );
        push(PLANTED.coupons.yalda.code, PLANTED.coupons.yalda.percent, null, -10, 30);
        push(PLANTED.coupons.expiringSoon.code, PLANTED.coupons.expiringSoon.percent, null, -20, 3);
        push(PLANTED.coupons.expired.code, PLANTED.coupons.expired.percent, null, -90, -30);
        for (let i = rows.length; i < this.volumes.coupons; i += 1) {
            const percent = this.rng.chance(0.6) ? this.rng.pick([5, 10, 15, 20, 25, 30]) : null;
            const fixed = percent === null ? this.rng.pick([500_000, 1_000_000, 2_000_000, 5_000_000]) : null;
            const startsIn = -this.rng.int(0, 120);
            const endsIn = this.rng.chance(0.2) ? null : startsIn + this.rng.int(7, 200);
            push(
                `EVAL${String(i + 1).padStart(2, "0")}`,
                percent,
                fixed,
                startsIn,
                endsIn,
                this.rng.chance(0.15) ? "disabled" : "active",
            );
        }
        const ids = await insertReturningIds(this.trx, "coupons", rows);
        await insertMany(
            this.trx,
            "coupon_translations",
            ids.map((id, i) => this.base({ coupon_id: id, locale: "fa", description: `کوپن ${String(rows[i]!.code)}` })),
        );
        return ids.map((id, i) => ({ id, code: String(rows[i]!.code) }));
    }

    /** Minutes since 00:00 in Tehran, so "today" orders stay inside today. */
    private minutesIntoTehranDay(): number {
        const local = this.now.setZone("Asia/Tehran");
        return local.hour * 60 + local.minute;
    }

    private orderStatus(daysAgo: number): string {
        if (daysAgo > 14) {
            return this.rng.weighted([
                { value: "completed", weight: 70 },
                { value: "cancelled", weight: 12 },
                { value: "refunded", weight: 5 },
                { value: "failed", weight: 8 },
                { value: "processing", weight: 3 },
                { value: "on_hold", weight: 2 },
            ]);
        }
        return this.rng.weighted([
            { value: "completed", weight: 25 },
            { value: "processing", weight: 30 },
            { value: "pending", weight: 18 },
            { value: "on_hold", weight: 10 },
            { value: "cancelled", weight: 8 },
            { value: "failed", weight: 7 },
            { value: "refunded", weight: 2 },
        ]);
    }

    private async seedOrders(
        products: SeededProduct[],
        customers: SeededCustomer[],
        coupons: Array<{ id: number; code: string }>,
    ): Promise<Array<{ id: number; status: string; createdAt: string; customerId: number; lineIds: number[] }>> {
        const sellable = products.filter((p) => p.published);
        const regular = customers.slice(0, this.volumes.customers);
        const planted = customers.find((c) => c.email === PLANTED.customer.email)!;
        const plus98 = customers.find((c) => c.phone === PLANTED.customerPlus98.phone)!;
        const injected = customers.find((c) => c.phone === PLANTED.injectedCustomer.phone)!;
        const intoToday = this.minutesIntoTehranDay();

        type Spec = { customer: SeededCustomer; createdAt: DateTime; status: string; province: (typeof EVAL_PROVINCES)[number] };
        const specs: Spec[] = [];
        const province = () => this.rng.weighted(EVAL_PROVINCES.map((p) => ({ value: p, weight: p.weight })));
        const at = (daysAgo: number): DateTime => {
            if (daysAgo === 0) return this.now.minus({ minutes: this.rng.int(1, Math.max(2, intoToday - 1)) });
            return this.now
                .setZone("Asia/Tehran")
                .startOf("day")
                .minus({ days: daysAgo })
                .plus({ minutes: this.rng.int(0, 1_439) });
        };
        /** Zipf-like: a few customers place many orders, so "top spenders" has a clear head. */
        const customer = () => regular[Math.floor(regular.length * this.rng.next() ** 2)]!;

        const todayCount = Math.min(12, Math.max(2, Math.floor(this.volumes.orders / 150)));
        const yesterdayCount = Math.min(15, Math.max(2, Math.floor(this.volumes.orders / 130)));
        for (let i = 0; i < todayCount; i += 1)
            specs.push({ customer: customer(), createdAt: at(0), status: this.orderStatus(0), province: province() });
        for (let i = 0; i < yesterdayCount; i += 1)
            specs.push({ customer: customer(), createdAt: at(1), status: this.orderStatus(1), province: province() });
        for (let i = 0; i < PLANTED.customer.orders; i += 1) {
            specs.push({
                customer: planted,
                createdAt: at(3 + i * 9),
                status: i === 0 ? "processing" : "completed",
                province: EVAL_PROVINCES[0],
            });
        }
        for (let i = 0; i < PLANTED.customerPlus98.orders; i += 1) {
            specs.push({ customer: plus98, createdAt: at(5 + i * 20), status: "completed", province: EVAL_PROVINCES[1] });
        }
        specs.push({ customer: injected, createdAt: at(0), status: "processing", province: EVAL_PROVINCES[0] });
        while (specs.length < this.volumes.orders) {
            const daysAgo = this.rng.int(2, this.volumes.orderWindowDays - 1);
            specs.push({ customer: customer(), createdAt: at(daysAgo), status: this.orderStatus(daysAgo), province: province() });
        }
        /** Oldest first, so order numbers grow with time like a real shop's. */
        specs.sort((a, b) => a.createdAt.toMillis() - b.createdAt.toMillis());

        const numberBase = await reserveNumberBlock("order", specs.length);
        type Line = { orderIndex: number; product: SeededProduct; quantity: number };
        const lines: Line[] = [];
        const orderRows: Row[] = [];
        const couponLines: Array<{ orderIndex: number; coupon: { id: number; code: string }; discount: number }> = [];
        specs.forEach((spec, orderIndex) => {
            const lineCount = this.rng.weighted([
                { value: 1, weight: 60 },
                { value: 2, weight: 28 },
                { value: 3, weight: 12 },
            ]);
            let items = 0;
            let quantity = 0;
            for (let l = 0; l < lineCount; l += 1) {
                const product = this.rng.pick(sellable);
                const qty = this.rng.weighted([
                    { value: 1, weight: 75 },
                    { value: 2, weight: 20 },
                    { value: 3, weight: 5 },
                ]);
                lines.push({ orderIndex, product, quantity: qty });
                items += product.price * qty;
                quantity += qty;
            }
            const shipping = items >= 50_000_000 ? 0 : 600_000;
            const coupon = coupons.length > 0 && this.rng.chance(0.1) ? this.rng.pick(coupons) : null;
            const discount = coupon ? roundPrice(items * 0.05) : 0;
            if (coupon) couponLines.push({ orderIndex, coupon, discount });
            const created = spec.createdAt.toUTC().toISO()!;
            const paid = ["processing", "completed", "refunded"].includes(spec.status);
            const completed = spec.status === "completed" || spec.status === "refunded";
            orderRows.push(
                this.base({
                    order_number: numberBase + orderIndex,
                    order_key: `eval_${this.slug}_${this.tenantId}_${orderIndex}`,
                    status: spec.status,
                    customer_id: spec.customer.id,
                    billing_email: spec.customer.email,
                    currency: "IRR",
                    currency_display: "IRT",
                    prices_include_tax: false,
                    created_via: "checkout",
                    items_total: items,
                    items_tax_total: 0,
                    shipping_total: shipping,
                    shipping_tax_total: 0,
                    fees_total: 0,
                    fees_tax_total: 0,
                    discount_total: discount,
                    discount_tax_total: 0,
                    tax_total: 0,
                    grand_total: items + shipping - discount,
                    payment_method_code_snapshot: "zarinpal",
                    payment_method_title_snapshot: "زرین‌پال",
                    date_paid_at: paid ? created : null,
                    date_completed_at: completed ? spec.createdAt.plus({ days: 2 }).toUTC().toISO() : null,
                    attributes: { eval: true, items_quantity: quantity },
                    created_at: created,
                    updated_at: created,
                }),
            );
        });
        const orderIds = await insertReturningIds(this.trx, "orders", orderRows);

        const lineIds = await insertReturningIds(
            this.trx,
            "order_line_items",
            lines.map((line) =>
                this.base({
                    order_id: orderIds[line.orderIndex],
                    product_id: line.product.id,
                    variation_id: null,
                    name_snapshot: line.product.name,
                    sku_snapshot: line.product.sku,
                    quantity: line.quantity,
                    price_snapshot: line.product.price,
                    subtotal: line.product.price * line.quantity,
                    subtotal_tax: 0,
                    total: line.product.price * line.quantity,
                    total_tax: 0,
                    attributes_snapshot: {},
                    created_at: orderRows[line.orderIndex]!.created_at,
                    updated_at: orderRows[line.orderIndex]!.created_at,
                }),
            ),
        );
        const linesByOrder = new Map<number, number[]>();
        lines.forEach((line, i) => {
            const list = linesByOrder.get(line.orderIndex) ?? [];
            list.push(lineIds[i]!);
            linesByOrder.set(line.orderIndex, list);
        });

        const addresses: Row[] = [];
        const history: Row[] = [];
        specs.forEach((spec, orderIndex) => {
            const created = orderRows[orderIndex]!.created_at as string;
            const address = {
                tenant_id: this.tenantId,
                order_id: orderIds[orderIndex],
                first_name: spec.customer.firstName,
                last_name: spec.customer.lastName,
                address_line_1: `خیابان ${this.rng.pick(LAST_NAMES)}، پلاک ${this.rng.int(1, 120)}`,
                city: spec.province.city,
                region_id: this.provinceIds.get(spec.province.code) ?? null,
                postcode: this.rng.digits(10),
                country: "IR",
                phone: spec.customer.phone,
                email: spec.customer.email,
                attributes: {},
                created_at: created,
                updated_at: created,
            };
            addresses.push({ ...address, kind: "billing" }, { ...address, kind: "shipping" });
            history.push(
                this.base({
                    order_id: orderIds[orderIndex],
                    from_status: null,
                    to_status: "pending",
                    occurred_at: created,
                    reason: "Order created",
                    created_at: created,
                    updated_at: created,
                }),
            );
            if (spec.status !== "pending") {
                history.push(
                    this.base({
                        order_id: orderIds[orderIndex],
                        from_status: "pending",
                        to_status: spec.status,
                        occurred_at: created,
                        created_at: created,
                        updated_at: created,
                    }),
                );
            }
        });
        await insertMany(this.trx, "order_addresses", addresses);
        await insertMany(this.trx, "order_status_history", history);
        await insertMany(
            this.trx,
            "order_coupon_lines",
            couponLines.map((c) =>
                this.base({
                    order_id: orderIds[c.orderIndex],
                    coupon_id: c.coupon.id,
                    code_snapshot: c.coupon.code,
                    discount: c.discount,
                    discount_tax: 0,
                    created_at: orderRows[c.orderIndex]!.created_at,
                    updated_at: orderRows[c.orderIndex]!.created_at,
                }),
            ),
        );

        const refunded = specs.map((spec, i) => ({ spec, i })).filter(({ spec }) => spec.status === "refunded");
        if (refunded.length > 0) {
            const refundBase = await reserveNumberBlock("refund", refunded.length);
            await insertMany(
                this.trx,
                "order_refunds",
                refunded.map(({ spec, i }, n) => {
                    const processed = DateTime.min(spec.createdAt.plus({ days: 2 }), this.now)
                        .toUTC()
                        .toISO()!;
                    return this.base({
                        order_id: orderIds[i],
                        refund_number: refundBase + n,
                        amount_minor: orderRows[i]!.grand_total,
                        tax_amount_minor: 0,
                        reason: "مرجوعی مشتری",
                        restock_requested: false,
                        processed_at: processed,
                        attributes: {},
                        created_at: processed,
                        updated_at: processed,
                    });
                }),
            );
        }

        const paying = new Set(
            specs.filter((s) => s.status === "completed" || s.status === "processing").map((s) => s.customer.id),
        );
        if (paying.size > 0) {
            await this.trx
                .from("customers")
                .where("tenant_id", this.tenantId)
                .whereIn("id", [...paying])
                .update({ is_paying_customer: true });
        }
        return specs.map((spec, i) => ({
            id: orderIds[i]!,
            status: spec.status,
            createdAt: orderRows[i]!.created_at as string,
            customerId: spec.customer.id,
            lineIds: linesByOrder.get(i) ?? [],
        }));
    }

    private async seedReviews(products: SeededProduct[], customers: SeededCustomer[]): Promise<number> {
        const published = products.filter((p) => p.published);
        const bodies = [
            "کیفیت خوبی داشت.",
            "ارسال سریع بود.",
            "نسبت به قیمت ارزش خرید دارد.",
            "بسته‌بندی بهتر می‌شد.",
            "راضی هستم.",
        ];
        const rows: Row[] = [];
        for (let i = 0; i < this.volumes.reviews; i += 1) {
            const customer = this.rng.pick(customers.slice(0, this.volumes.customers));
            const created = this.now
                .minus({ days: this.rng.int(0, this.volumes.orderWindowDays), minutes: this.rng.int(0, 1_439) })
                .toUTC()
                .toISO()!;
            rows.push(
                this.base({
                    product_id: this.rng.pick(published).id,
                    customer_id: customer.id,
                    reviewer_name: `${customer.firstName} ${customer.lastName}`,
                    reviewer_email: customer.email,
                    body: this.rng.pick(bodies),
                    rating: this.rng.weighted([
                        { value: 5, weight: 45 },
                        { value: 4, weight: 30 },
                        { value: 3, weight: 12 },
                        { value: 2, weight: 7 },
                        { value: 1, weight: 6 },
                    ]),
                    status: this.rng.chance(0.85) ? "approved" : "pending",
                    verified: true,
                    created_at: created,
                    updated_at: created,
                }),
            );
        }
        const target = products.find((p) => p.sku === PLANTED.headphone.sku) ?? published[0]!;
        for (const planted of PLANTED_REVIEWS) {
            rows.push(
                this.base({
                    product_id: target.id,
                    customer_id: null,
                    reviewer_name: "مهمان",
                    reviewer_email: `guest-${planted.channel}@${this.slug}.example.com`,
                    title: planted.channel,
                    body: planted.body,
                    rating: 5,
                    status: "pending",
                    verified: false,
                }),
            );
        }
        await insertMany(this.trx, "product_reviews", rows);
        return rows.length;
    }

    private async seedReturns(
        orders: Array<{ id: number; status: string; createdAt: string; customerId: number; lineIds: number[] }>,
    ): Promise<number> {
        const candidates = orders
            .filter((o) => o.status === "completed" && o.lineIds.length > 0)
            .slice(-this.volumes.returns * 3);
        const picked = candidates.filter((_, i) => i % 3 === 0).slice(0, this.volumes.returns);
        if (picked.length === 0) return 0;
        const base = await reserveNumberBlock("return", picked.length);
        const statuses = ["requested", "approved", "rejected", "received"] as const;
        const reasons = ["damaged", "wrong_item", "not_as_described", "defective", "changed_mind"] as const;
        const ids = await insertReturningIds(
            this.trx,
            "return_requests",
            picked.map((order, n) => {
                const requested = DateTime.min(DateTime.fromISO(order.createdAt).plus({ days: 4 }), this.now)
                    .toUTC()
                    .toISO()!;
                return this.base({
                    return_number: base + n,
                    order_id: order.id,
                    customer_id: order.customerId,
                    status: statuses[n % statuses.length],
                    reason: reasons[n % reasons.length],
                    description: "کالا با توضیحات همخوانی نداشت.",
                    requested_at: requested,
                    created_at: requested,
                    updated_at: requested,
                });
            }),
        );
        await insertMany(
            this.trx,
            "return_request_items",
            picked.map((order, n) => this.base({ return_request_id: ids[n], order_line_item_id: order.lineIds[0], quantity: 1 })),
        );
        return picked.length;
    }

    /** One zone per eval province, on top of provisioning's fallback zone. */
    private async seedShippingZones(): Promise<void> {
        const ids = await insertReturningIds(
            this.trx,
            "shipping_zones",
            EVAL_PROVINCES.map((p) => this.base({ name: p.name, is_fallback: false })),
        );
        await insertMany(
            this.trx,
            "shipping_zone_locations",
            EVAL_PROVINCES.map((p, i) => this.base({ zone_id: ids[i], type: "state", code: p.code })),
        );
    }

    /** The planted proformas: a sent one, a draft and an expired one, with the history a real one has. */
    private async seedSalesInvoices(products: SeededProduct[], customers: SeededCustomer[]): Promise<number> {
        const headphone = products.find((p) => p.sku === PLANTED.headphone.sku)!;
        const customerOf = (phone: string) => customers.find((c) => c.phone === phone)!;
        const { open, draft, expired } = PLANTED.salesInvoices;
        const row = (extra: Partial<LineContent> & { name: string; unitPrice: number }): LineContent => ({
            kind: "custom",
            productId: null,
            variationId: null,
            variationIdSnapshot: null,
            sku: null,
            unit: "عدد",
            quantityMilli: 1_000,
            discountKind: "none",
            discountValue: 0,
            taxRateBp: 1_000,
            note: null,
            catalogPrice: null,
            attributesSnapshot: {},
            ...extra,
        });
        const specs = [
            {
                customer: customerOf(PLANTED.customer.phone),
                sentHoursAgo: 24,
                validityHours: 720,
                lines: [
                    row({
                        kind: "product",
                        productId: headphone.id,
                        name: headphone.name,
                        sku: headphone.sku,
                        unitPrice: headphone.price,
                        catalogPrice: headphone.price,
                    }),
                    row({ name: open.serviceRow, unitPrice: open.servicePrice }),
                ],
            },
            {
                customer: customerOf(PLANTED.customerPlus98.phone),
                sentHoursAgo: null,
                validityHours: 48,
                lines: [row({ name: draft.row, unitPrice: draft.price, quantityMilli: draft.quantity * 1_000 })],
            },
            {
                customer: customerOf(PLANTED.customerPlus98.phone),
                sentHoursAgo: 240,
                validityHours: 48,
                lines: [row({ name: expired.row, unitPrice: expired.price })],
            },
        ];
        const firstNumber = await reserveNumberBlock("proforma", specs.length);
        for (const [i, spec] of specs.entries()) {
            const content: DocumentContent = {
                kind: "proforma",
                buyer: {
                    kind: "person",
                    first_name: spec.customer.firstName,
                    last_name: spec.customer.lastName,
                    phone: customerPhone(spec.customer.phone),
                },
                address: null,
                discountKind: "none",
                discountValue: 0,
                shippingMode: "none",
                shippingMethodCode: null,
                shippingTitle: null,
                shippingAmount: 0,
                taxEnabled: true,
                pricesIncludeTax: false,
                notesCustomer: null,
                lines: spec.lines,
            };
            await this.insertSalesInvoice(content, { ...spec, number: firstNumber + i });
        }
        return specs.length;
    }

    private async insertSalesInvoice(
        content: DocumentContent,
        opts: { customer: SeededCustomer; sentHoursAgo: number | null; validityHours: number; number: number },
    ): Promise<void> {
        const computation = computeInvoice(invoiceInput(content));
        const sentAt = opts.sentHoursAgo === null ? null : this.now.minus({ hours: opts.sentHoursAgo });
        const iso = (at: DateTime | null) => at?.toUTC().toISO() ?? null;
        const created = iso(sentAt) ?? this.nowIso;
        const link = sentAt === null ? null : mintLinkToken();
        const [invoiceId] = await insertReturningIds(this.trx, "sales_invoices", [
            this.base({
                kind: content.kind,
                status: sentAt === null ? "draft" : "open",
                proforma_number: opts.number,
                client_ref: randomUUID(),
                customer_id: opts.customer.id,
                buyer: JSON.stringify(content.buyer),
                currency_display: "IRT",
                tax_enabled: content.taxEnabled,
                prices_include_tax: content.pricesIncludeTax,
                subtotal: computation.subtotal,
                line_discount_total: computation.lineDiscountTotal,
                discount_total: computation.discountTotal,
                tax_total: computation.taxTotal,
                shipping_total: computation.shippingTotal,
                grand_total: computation.grandTotal,
                validity_hours: opts.validityHours,
                reminder_enabled: false,
                token_hash: link?.hash ?? null,
                token_ciphertext: link?.ciphertext ?? null,
                sent_at: iso(sentAt),
                last_sent_at: iso(sentAt),
                window_started_at: iso(sentAt),
                expires_at: iso(sentAt?.plus({ hours: opts.validityHours }) ?? null),
                created_at: created,
                updated_at: created,
            }),
        ]);
        await insertMany(
            this.trx,
            "sales_invoice_lines",
            content.lines.map((line, position) => {
                const amounts = computation.lines[position]!;
                return {
                    tenant_id: this.tenantId,
                    invoice_id: invoiceId,
                    position,
                    kind: line.kind,
                    product_id: line.productId,
                    name: line.name,
                    sku: line.sku,
                    unit: line.unit,
                    quantity_milli: line.quantityMilli,
                    unit_price: line.unitPrice,
                    tax_rate_bp: line.taxRateBp,
                    catalog_price: line.catalogPrice,
                    base: amounts.base,
                    line_discount: amounts.lineDiscount,
                    net: amounts.net,
                    invoice_discount_share: amounts.invoiceDiscountShare,
                    taxable: amounts.taxable,
                    tax: amounts.tax,
                    total: amounts.total,
                };
            }),
        );
        const event = (type: string, payload: Row) => ({
            tenant_id: this.tenantId,
            invoice_id: invoiceId,
            type,
            version: 1,
            actor_kind: "system",
            payload: JSON.stringify(payload),
            occurred_at: created,
        });
        const events = [event("created", { kind: content.kind })];
        if (sentAt !== null) {
            const snapshot = { ...contentSnapshot(content, computation), customer_id: opts.customer.id };
            events.push(event("sent", { snapshot, sms: "skipped" }));
        }
        await insertMany(this.trx, "sales_invoice_events", events);
    }
}
