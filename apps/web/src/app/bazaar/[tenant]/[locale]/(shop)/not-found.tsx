import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { NotFoundView } from "#/templates/bazaar/views/system";

/** 404 inside the shop chrome (unknown route, product, category, order), with category chips. */
export default async function ShopNotFound() {
    const { tree } = await getBazaarShell();
    return <NotFoundView tree={tree} />;
}
