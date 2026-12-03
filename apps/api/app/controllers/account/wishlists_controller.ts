import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import { ResourceNotFoundException, ShopperRuleException } from "#exceptions/domain_exceptions";
import type Customer from "#models/customer";
import Wishlist from "#models/wishlist";
import WishlistItem from "#models/wishlist_item";
import { findShoppableProduct, productCards, requireCustomer } from "#services/shopper_context";
import { currentTrx, withTenantTransaction } from "#services/tenant_context";
import { accountWishlistItemsView } from "#table_views/account/wishlist_items";
import { WishlistItemTransformer, WishlistTransformer } from "#transformers/wishlist_transformer";

/** Most lists one customer may keep (the default list included). */
export const WISHLIST_LIMIT = 20;
/** Most products one list may hold. */
export const WISHLIST_ITEMS_LIMIT = 500;

const nameValidator = vine.compile(vine.object({ name: vine.string().trim().minLength(1).maxLength(80) }));
const moveValidator = vine.compile(vine.object({ to_wishlist_id: vine.number().positive() }));
const itemValidator = vine.compile(vine.object({ variation_id: vine.number().positive().optional().nullable() }));
const itemsListValidator = accountWishlistItemsView.compileStrict({ defaultLimit: 24 });

/** Translated label of the default list, by locale. */
function defaultListName(locale: string): string {
    return locale === "en" ? "Favorites" : "علاقه‌مندی‌ها";
}

/** A product id from a route param. */
function productIdParam(value: unknown): number {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) throw new ResourceNotFoundException("Product not found");
    return id;
}

/**
 * The shopper's lists (`/api/v1/account/wishlists/*`) and the heart (`/api/v1/account/favorites/*`).
 *
 * Every customer has exactly one default list — "علاقه‌مندی‌ها", what the heart on a product card
 * toggles — created lazily on first use, plus optional named lists. Adding a product that is already
 * on a list and removing one that is not are both no-ops that answer success, so the storefront's
 * settle-then-persist heart can replay its final state safely. Lists of another customer are 404.
 */
export default class WishlistsController {
    /** `GET /account/wishlists` — every list with its item count, default first. */
    async index(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        await this.defaultList(customer, ctx.i18n.locale);
        const lists = await Wishlist.query()
            .where("customer_id", Number(customer.id))
            .withCount("items")
            .orderBy("is_default", "desc")
            .orderBy("created_at", "asc")
            .orderBy("id", "asc");
        return { data: lists.map((list) => new WishlistTransformer(list).toObject()) };
    }

    /** `POST /account/wishlists` — a new named list. Names are unique per customer (case-insensitive). */
    async store(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const { name } = await ctx.request.validateUsing(nameValidator);
        await this.defaultList(customer, ctx.i18n.locale);
        const count = await Wishlist.query().where("customer_id", Number(customer.id)).count("* as total").first();
        if (Number(count?.$extras.total ?? 0) >= WISHLIST_LIMIT) {
            throw new ShopperRuleException("E_WISHLIST_LIMIT", `At most ${WISHLIST_LIMIT} lists`, 422, { limit: WISHLIST_LIMIT });
        }
        await this.assertNameFree(customer, name, null);
        const list = await Wishlist.create({ customerId: customer.id, name, isDefault: false });
        list.$extras.items_count = 0;
        ctx.response.status(201);
        return { data: new WishlistTransformer(list).toObject() };
    }

    /** `PATCH /account/wishlists/:id` — rename a custom list (the default list keeps its name). */
    async update(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const list = await this.findOwned(customer, ctx.params.id);
        const { name } = await ctx.request.validateUsing(nameValidator);
        if (list.isDefault) throw new ShopperRuleException("E_WISHLIST_DEFAULT", "The default list cannot be renamed");
        if (name !== list.name) {
            await this.assertNameFree(customer, name, Number(list.id));
            list.name = name;
            await list.save();
        }
        const counted = await Wishlist.query().where("id", Number(list.id)).withCount("items").firstOrFail();
        return { data: new WishlistTransformer(counted).toObject() };
    }

    /** `DELETE /account/wishlists/:id` — delete a custom list and its items. */
    async destroy(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const list = await this.findOwned(customer, ctx.params.id);
        if (list.isDefault) throw new ShopperRuleException("E_WISHLIST_DEFAULT", "The default list cannot be deleted");
        await list.delete();
        return ctx.response.noContent();
    }

    /** `GET /account/wishlists/:id/items` — the list's products with live price and stock (TableView). */
    async items(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const list = await this.findOwned(customer, ctx.params.id);
        const parsed = await itemsListValidator.validate(ctx.request.qs());
        const builder = WishlistItem.query()
            .where("wishlist_id", Number(list.id))
            .whereIn("product_id", (sub) => sub.from("products").select("id").where("status", "publish").whereNull("deleted_at"));
        const { data: rows, meta } = await accountWishlistItemsView.run<WishlistItem>(builder, parsed);
        const cards = await productCards(
            rows.map((row) => Number(row.productId)),
            ctx.i18n.locale,
        );
        return {
            data: rows.map((item) =>
                new WishlistItemTransformer({ item, product: cards.get(Number(item.productId)) ?? null }).toObject(),
            ),
            meta,
        };
    }

    /** `PUT /account/wishlists/:id/items/:product_id` — add a product (idempotent). */
    async addItem(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const list = await this.findOwned(customer, ctx.params.id);
        const item = await this.put(list, productIdParam(ctx.params.product_id), ctx);
        return { data: new WishlistItemTransformer({ item, product: null }).toObject() };
    }

    /** `DELETE /account/wishlists/:id/items/:product_id` — remove a product (idempotent). */
    async removeItem(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const list = await this.findOwned(customer, ctx.params.id);
        await WishlistItem.query()
            .where("wishlist_id", Number(list.id))
            .where("product_id", productIdParam(ctx.params.product_id))
            .delete();
        return ctx.response.noContent();
    }

    /** `POST /account/wishlists/:id/items/:product_id/move` — move a product to another of the shopper's lists. */
    async moveItem(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const source = await this.findOwned(customer, ctx.params.id);
        const { to_wishlist_id: targetId } = await ctx.request.validateUsing(moveValidator);
        const target = await this.findOwned(customer, targetId);
        const productId = productIdParam(ctx.params.product_id);
        const item = await WishlistItem.query().where("wishlist_id", Number(source.id)).where("product_id", productId).first();
        if (!item) throw new ResourceNotFoundException("Item not found");
        if (Number(source.id) === Number(target.id)) {
            return { data: new WishlistItemTransformer({ item, product: null }).toObject() };
        }
        const moved = await withTenantTransaction(async (trx) => {
            const existing = await WishlistItem.query({ client: trx })
                .where("wishlist_id", Number(target.id))
                .where("product_id", productId)
                .first();
            item.useTransaction(trx);
            if (existing) {
                await item.delete();
                return existing;
            }
            await this.assertRoom(target);
            item.wishlistId = target.id;
            await item.save();
            return item;
        });
        return { data: new WishlistItemTransformer({ item: moved, product: null }).toObject() };
    }

    /** `GET /account/favorites` — the default list's id and product ids (what renders the hearts). */
    async favorites(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const list = await this.defaultList(customer, ctx.i18n.locale);
        const rows = await WishlistItem.query()
            .where("wishlist_id", Number(list.id))
            .orderBy("created_at", "desc")
            .orderBy("id", "desc")
            .limit(WISHLIST_ITEMS_LIMIT)
            .select("product_id");
        return { data: { wishlist_id: Number(list.id), product_ids: rows.map((row) => Number(row.productId)) } };
    }

    /** `PUT /account/favorites/:product_id` — heart on (idempotent). */
    async favorite(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const list = await this.defaultList(customer, ctx.i18n.locale);
        const item = await this.put(list, productIdParam(ctx.params.product_id), ctx);
        return { data: new WishlistItemTransformer({ item, product: null }).toObject() };
    }

    /** `DELETE /account/favorites/:product_id` — heart off (idempotent). */
    async unfavorite(ctx: HttpContext) {
        const customer = await requireCustomer(ctx);
        const list = await this.defaultList(customer, ctx.i18n.locale);
        await WishlistItem.query()
            .where("wishlist_id", Number(list.id))
            .where("product_id", productIdParam(ctx.params.product_id))
            .delete();
        return ctx.response.noContent();
    }

    /** Add `productId` to `list` unless it is there already; a missing / unpublished product is 404. */
    private async put(list: Wishlist, productId: number, ctx: HttpContext): Promise<WishlistItem> {
        const { variation_id: variationId } = await ctx.request.validateUsing(itemValidator);
        const product = await findShoppableProduct(productId);
        if (!product) throw new ResourceNotFoundException("Product not found");
        return withTenantTransaction(async (trx) => {
            await trx.from("wishlists").where("id", Number(list.id)).forUpdate().first();
            const existing = await WishlistItem.query({ client: trx })
                .where("wishlist_id", Number(list.id))
                .where("product_id", productId)
                .first();
            if (existing) return existing;
            await this.assertRoom(list);
            return WishlistItem.create(
                { wishlistId: list.id, productId: product.id, variationId: variationId ?? null },
                { client: trx },
            );
        });
    }

    private async assertRoom(list: Wishlist): Promise<void> {
        const count = await WishlistItem.query().where("wishlist_id", Number(list.id)).count("* as total").first();
        if (Number(count?.$extras.total ?? 0) >= WISHLIST_ITEMS_LIMIT) {
            throw new ShopperRuleException(
                "E_WISHLIST_ITEMS_LIMIT",
                `A list holds at most ${WISHLIST_ITEMS_LIMIT} products`,
                422,
                {
                    limit: WISHLIST_ITEMS_LIMIT,
                },
            );
        }
    }

    /**
     * The customer's default list, created on first use. The partial unique index on
     * `(customer_id) WHERE is_default` makes a concurrent first use collapse onto one row.
     */
    private async defaultList(customer: Customer, locale: string): Promise<Wishlist> {
        const existing = await Wishlist.query().where("customer_id", Number(customer.id)).where("is_default", true).first();
        if (existing) return existing;
        await currentTrx().rawQuery(
            "INSERT INTO wishlists (tenant_id, customer_id, name, is_default) VALUES (?, ?, ?, true) ON CONFLICT (customer_id) WHERE is_default DO NOTHING",
            [Number(customer.tenantId), Number(customer.id), defaultListName(locale)],
        );
        return Wishlist.query().where("customer_id", Number(customer.id)).where("is_default", true).firstOrFail();
    }

    private async assertNameFree(customer: Customer, name: string, exceptId: number | null): Promise<void> {
        const query = Wishlist.query().where("customer_id", Number(customer.id)).whereRaw("lower(name) = lower(?)", [name]);
        if (exceptId !== null) query.whereNot("id", exceptId);
        if (await query.first()) {
            throw new ShopperRuleException("E_WISHLIST_NAME_TAKEN", "A list with this name already exists");
        }
    }

    private async findOwned(customer: Customer, idParam: unknown): Promise<Wishlist> {
        const id = Number(idParam);
        const list = Number.isInteger(id)
            ? await Wishlist.query().where("id", id).where("customer_id", Number(customer.id)).first()
            : null;
        if (!list) throw new ResourceNotFoundException("List not found");
        return list;
    }
}
