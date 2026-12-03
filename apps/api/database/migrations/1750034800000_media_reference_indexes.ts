import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Every column that points at a media row gets an index, so "where is this file used" (the media
 * sheet's «کاربردها», the library's usage count and its unused filter) and the FK checks a media
 * delete runs (`RESTRICT` / `SET NULL`) are index lookups instead of scans of the product images,
 * variations, downloads, taxonomy, banners, pages and order documents. Nullable columns get partial
 * indexes (most rows have no image).
 */
const INDEXES: Array<{ name: string; table: string; column: string; partial: boolean }> = [
    { name: "product_images_media_id_idx", table: "product_images", column: "media_id", partial: false },
    { name: "product_downloads_media_id_idx", table: "product_downloads", column: "media_id", partial: false },
    { name: "product_variations_image_media_id_idx", table: "product_variations", column: "image_media_id", partial: true },
    { name: "product_categories_image_media_id_idx", table: "product_categories", column: "image_media_id", partial: true },
    { name: "product_brands_image_media_id_idx", table: "product_brands", column: "image_media_id", partial: true },
    { name: "collections_image_media_id_idx", table: "collections", column: "image_media_id", partial: true },
    { name: "banners_desktop_media_id_idx", table: "banners", column: "desktop_media_id", partial: true },
    { name: "banners_mobile_media_id_idx", table: "banners", column: "mobile_media_id", partial: true },
    { name: "shop_pages_og_image_id_idx", table: "shop_pages", column: "og_image_id", partial: true },
    { name: "order_documents_pdf_media_id_idx", table: "order_documents", column: "pdf_media_id", partial: true },
];

export default class extends BaseSchema {
    async up() {
        for (const index of INDEXES) {
            const where = index.partial ? ` WHERE "${index.column}" IS NOT NULL` : "";
            this.schema.raw(`CREATE INDEX IF NOT EXISTS "${index.name}" ON "${index.table}" ("${index.column}")${where}`);
        }
    }

    async down() {
        for (const index of INDEXES) this.schema.raw(`DROP INDEX IF EXISTS "${index.name}"`);
    }
}
