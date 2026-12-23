import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import { OrderStatus } from "#enums/order_status";
import { isEditableSample, sampleFingerprints } from "#services/samples/sample_fingerprints";
import { SAMPLE_ORDER_SOURCE, type SampleRecordKind } from "#services/samples/sample_kinds";
import type { PublishedBannerFile, PublishedSampleBanner, PublishedSamplePhoto } from "#services/samples/sample_media";
import type { SamplePack } from "#services/samples/sample_packs";
import { SAMPLE_ORDERS, SAMPLE_PEOPLE, SAMPLE_SHIPPING_COST, type SampleOrderPlan } from "#services/samples/sample_people";
import { slugify } from "#services/slug_service";

const HOUR = 3_600_000;
const RIAL_PER_TOMAN = 10;
const SAMPLE_STOCK = 20;

export interface SeededSamples {
    productIds: number[];
    categoryIds: number[];
    customerIds: number[];
    orderIds: number[];
}

interface SeededProduct {
    id: number;
    name: string;
    price: number;
}

/** A slug free in `table` for Persian: a merchant who was faster than the fallback job keeps theirs. */
async function freeSlug(trx: TransactionClientContract, table: string, name: string): Promise<string> {
    const base = slugify(name, "fa");
    let slug = base;
    for (let n = 2; await trx.from(table).where({ locale: "fa", slug }).first(); n += 1) slug = `${base}-${n}`;
    return slug;
}

async function insertId(trx: TransactionClientContract, table: string, row: Record<string, unknown>): Promise<number> {
    const [inserted] = await trx.table(table).insert(row).returning("id");
    return Number((inserted as { id: number | string }).id);
}

/** Marks rows as samples, with the fingerprint of what a merchant could edit. */
export async function markSamples(trx: TransactionClientContract, kind: SampleRecordKind, ids: readonly number[]): Promise<void> {
    if (ids.length === 0) return;
    const fingerprints = isEditableSample(kind) ? await sampleFingerprints(kind, ids, trx) : new Map<number, string>();
    await trx
        .table("sample_records")
        .multiInsert(ids.map((id) => ({ entity_kind: kind, entity_id: id, fingerprint: fingerprints.get(id) ?? null })));
}

/** What a seeded banner's media row says about itself (`attributes.sample_banner`), read back by the starter home. */
export interface SeededBanner {
    slot: PublishedSampleBanner["slot"];
    title: string;
    subtitle: string | null;
    /** The button's text; the starter home has one for banners without. */
    cta?: string | null;
    category_id: number | null;
    /** The media row of the phone's art. */
    phone_id: number | null;
}

/** The starter home's banners as library images, in their order. */
async function seedBanners(
    trx: TransactionClientContract,
    banners: readonly PublishedSampleBanner[],
    categoryIds: readonly number[],
    now: Date,
): Promise<number[]> {
    const ids: number[] = [];
    const add = async (file: PublishedBannerFile, title: string, name: string, attributes: Record<string, unknown>) => {
        const id = await insertId(trx, "media", {
            kind: "image",
            url: file.url,
            mime: "image/webp",
            width: file.width,
            height: file.height,
            size_bytes: file.size,
            alt: title,
            title,
            filename: `${name}.webp`,
            attributes: JSON.stringify({ variants: {}, ...attributes }),
            created_at: now,
            updated_at: now,
        });
        ids.push(id);
        return id;
    };
    for (const [index, { slot, title, subtitle, category, art, phone }] of banners.entries()) {
        const name = `banner-${index + 1}`;
        const phoneId = phone ? await add(phone, title, `${name}-phone`, {}) : null;
        const about: SeededBanner = {
            slot,
            title,
            subtitle: subtitle ?? null,
            category_id: category === null ? null : (categoryIds[category] ?? null),
            phone_id: phoneId,
        };
        await add(art, title, name, { sample_banner: about });
    }
    return ids;
}

/**
 * Writes a pack into the current shop: categories, products with photo and stock, customers and
 * orders, and a `sample_records` marker for each. Plain inserts on purpose: no event is emitted, so
 * no SMS, email, bell or audit row follows, and order numbers are written by hand (1, 2, …) so the
 * shop's counter still hands out 1000 to the first real order.
 *
 * Runs on the caller's tenant transaction, all or nothing.
 */
export async function seedSampleRows(
    trx: TransactionClientContract,
    pack: SamplePack,
    photos: ReadonlyMap<string, PublishedSamplePhoto>,
    banners: readonly PublishedSampleBanner[],
    now: Date = new Date(),
): Promise<SeededSamples> {
    const products: SeededProduct[] = [];
    const categoryIds: number[] = [];
    const mediaIds: number[] = [];
    const total = pack.categories.reduce((sum, category) => sum + category.products.length, 0);

    for (const [categoryIndex, category] of pack.categories.entries()) {
        const categoryId = await insertId(trx, "product_categories", {
            menu_order: categoryIndex,
            created_at: now,
            updated_at: now,
        });
        categoryIds.push(categoryId);
        await trx.table("product_category_translations").insert({
            category_id: categoryId,
            locale: "fa",
            name: category.name,
            slug: await freeSlug(trx, "product_category_translations", category.name),
            created_at: now,
            updated_at: now,
        });

        for (const [productIndex, product] of category.products.entries()) {
            const photo = photos.get(product.photo);
            if (!photo) throw new Error(`sample photo ${product.photo} was not published`);
            const mediaId = await insertId(trx, "media", {
                kind: "image",
                url: photo.url,
                mime: "image/webp",
                width: photo.original.width,
                height: photo.original.height,
                size_bytes: photo.original.size,
                alt: product.name,
                title: product.name,
                filename: `${product.slug}.webp`,
                attributes: JSON.stringify(photo.attributes),
                created_at: now,
                updated_at: now,
            });
            mediaIds.push(mediaId);
            if (productIndex === 0)
                await trx.from("product_categories").where("id", categoryId).update({ image_media_id: mediaId });

            /** A minute apart, so "newest" has one order. */
            const createdAt = new Date(now.getTime() - (total - products.length) * 60_000);
            const price = product.price_toman * RIAL_PER_TOMAN;
            const salePrice = product.sale_price_toman === undefined ? null : product.sale_price_toman * RIAL_PER_TOMAN;
            const productId = await insertId(trx, "products", {
                type: "simple",
                status: "publish",
                catalog_visibility: "visible",
                featured: product.featured ?? false,
                regular_price: price,
                sale_price: salePrice,
                menu_order: products.length,
                created_at: createdAt,
                updated_at: createdAt,
            });
            const stamps = { created_at: createdAt, updated_at: createdAt };
            await trx.table("product_translations").insert({
                product_id: productId,
                locale: "fa",
                name: product.name,
                slug: await freeSlug(trx, "product_translations", product.name),
                description: `<p>${product.description}</p>`,
                short_description: product.description,
                ...stamps,
            });
            await trx.table("product_images").insert({ product_id: productId, media_id: mediaId, position: 0, ...stamps });
            await trx.table("product_category_links").insert({ product_id: productId, category_id: categoryId, ...stamps });
            await trx.table("inventory_items").insert({
                product_id: productId,
                stock_quantity: SAMPLE_STOCK,
                manage_stock: true,
                backorders: "no",
                stock_status: "instock",
                ...stamps,
            });
            products.push({ id: productId, name: product.name, price: salePrice ?? price });
        }
    }

    mediaIds.push(...(await seedBanners(trx, banners, categoryIds, now)));
    const { customerIds, orderIds } = await seedOrders(trx, products, now);

    const productIds = products.map((product) => product.id);
    await markSamples(trx, "product", productIds);
    await markSamples(trx, "category", categoryIds);
    await markSamples(trx, "customer", customerIds);
    await markSamples(trx, "order", orderIds);
    await markSamples(trx, "media", mediaIds);
    return { productIds, categoryIds, customerIds, orderIds };
}

/** The sample customers and their orders, over the first products of `products` (`SAMPLE_ORDERS` picks them by position). */
export async function seedOrders(
    trx: TransactionClientContract,
    products: readonly SeededProduct[],
    now: Date,
): Promise<{ customerIds: number[]; orderIds: number[] }> {
    const regionRows = (await trx
        .from("region_translations")
        .join("regions", "regions.id", "region_translations.region_id")
        .whereNull("regions.parent_id")
        .where("region_translations.locale", "fa")
        .whereIn(
            "region_translations.name",
            SAMPLE_PEOPLE.map((person) => person.province),
        )
        .select("regions.id as id", "region_translations.name as name")) as Array<{ id: number | string; name: string }>;
    const regions = new Map(regionRows.map((row) => [row.name, Number(row.id)]));

    const addressOf = (index: number) => {
        const person = SAMPLE_PEOPLE[index];
        const regionId = regions.get(person.province) ?? null;
        return {
            first_name: person.firstName,
            last_name: person.lastName,
            address_line_1: person.address,
            city: person.city,
            region_id: regionId,
            region_text: regionId === null ? person.province : null,
            plaque: person.plaque,
            unit: person.unit,
            country: "IR",
        };
    };

    const customerIds: number[] = [];
    for (const [index, person] of SAMPLE_PEOPLE.entries()) {
        const placed = SAMPLE_ORDERS.filter((order) => order.person === index);
        const since = new Date(now.getTime() - Math.max(...placed.map((order) => order.hoursAgo)) * HOUR);
        const id = await insertId(trx, "customers", {
            first_name: person.firstName,
            last_name: person.lastName,
            is_paying_customer: placed.some((order) => order.status !== OrderStatus.Cancelled),
            acquisition_channel: SAMPLE_ORDER_SOURCE,
            created_at: since,
            updated_at: since,
        });
        await trx.table("customer_addresses").insert({
            customer_id: id,
            kind: "both",
            is_default: true,
            ...addressOf(index),
            created_at: since,
            updated_at: since,
        });
        customerIds.push(id);
    }

    const shippingMethod = (await trx
        .from("shipping_methods")
        .where("code", "post_pishtaz")
        .select("id", "title_default")
        .first()) as { id: number | string; title_default: string } | null;
    const orderIds: number[] = [];
    for (const [index, plan] of SAMPLE_ORDERS.entries()) {
        orderIds.push(
            await seedOrder(
                trx,
                index + 1,
                plan,
                customerIds[plan.person],
                products,
                addressOf(plan.person),
                shippingMethod,
                now,
            ),
        );
    }
    return { customerIds, orderIds };
}

/**
 * One order with the rows a checkout leaves behind. Prices include tax and sample products have no tax
 * class, exactly like a product the merchant adds without choosing one, so the order carries no tax
 * line and its total is lines + shipping.
 */
async function seedOrder(
    trx: TransactionClientContract,
    number: number,
    plan: SampleOrderPlan,
    customerId: number,
    products: readonly SeededProduct[],
    address: Record<string, unknown>,
    shippingMethod: { id: number | string; title_default: string } | null,
    now: Date,
): Promise<number> {
    const placedAt = new Date(now.getTime() - plan.hoursAgo * HOUR);
    const cancelled = plan.status === OrderStatus.Cancelled;
    const completed = plan.status === OrderStatus.Completed;
    const settledAt = new Date(placedAt.getTime() + (plan.payment === "cod" ? 0.5 : 5) * HOUR);
    const completedAt = new Date(placedAt.getTime() + 52 * HOUR);
    const lastChange = completed ? completedAt : settledAt;

    const lines = plan.lines.map(([product, quantity]) => ({ ...products[product], quantity }));
    const itemsTotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);

    const orderId = await insertId(trx, "orders", {
        order_number: number,
        status: plan.status,
        customer_id: customerId,
        currency: "IRR",
        currency_display: "IRT",
        payment_method_code_snapshot: plan.payment,
        payment_method_title_snapshot: plan.payment,
        items_total: itemsTotal,
        shipping_total: SAMPLE_SHIPPING_COST,
        grand_total: itemsTotal + SAMPLE_SHIPPING_COST,
        prices_include_tax: true,
        created_via: SAMPLE_ORDER_SOURCE,
        date_paid_at: cancelled ? null : settledAt,
        date_completed_at: completed ? completedAt : null,
        created_at: placedAt,
        updated_at: lastChange,
    });
    const stamps = { created_at: placedAt, updated_at: placedAt };

    await trx.table("order_line_items").multiInsert(
        lines.map((line) => ({
            order_id: orderId,
            product_id: line.id,
            name_snapshot: line.name,
            quantity: line.quantity,
            price_snapshot: line.price,
            subtotal: line.price * line.quantity,
            total: line.price * line.quantity,
            ...stamps,
        })),
    );
    await trx.table("order_shipping_lines").insert({
        order_id: orderId,
        method_id_snapshot: shippingMethod === null ? null : Number(shippingMethod.id),
        method_code_snapshot: "post_pishtaz",
        title_snapshot: shippingMethod?.title_default ?? "پست پیشتاز",
        total: SAMPLE_SHIPPING_COST,
        ...stamps,
    });
    await trx
        .table("order_addresses")
        .multiInsert((["billing", "shipping"] as const).map((kind) => ({ order_id: orderId, kind, ...address, ...stamps })));

    const history: Array<[from: OrderStatus, to: OrderStatus, at: Date]> = [
        [OrderStatus.Draft, OrderStatus.Pending, placedAt],
        [OrderStatus.Pending, cancelled ? OrderStatus.Cancelled : OrderStatus.Processing, settledAt],
    ];
    if (completed) history.push([OrderStatus.Processing, OrderStatus.Completed, completedAt]);
    await trx.table("order_status_history").multiInsert(
        history.map(([from, to, at]) => ({
            order_id: orderId,
            from_status: from,
            to_status: to,
            occurred_at: at,
            created_at: at,
            updated_at: at,
        })),
    );
    return orderId;
}
