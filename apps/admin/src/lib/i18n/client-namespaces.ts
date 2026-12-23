/**
 * Which message namespaces the admin sends to the browser. The server renders with the whole
 * catalog; a client component can only read what the providers above it shipped:
 *
 * - {@link ADMIN_ROOT_MESSAGES}: the root layout, so every page (signed in or not) has them.
 * - {@link ADMIN_SHELL_MESSAGES}: the `(authenticated)` layout: the sidebar, top bar, command menu,
 *   notifications, the `?sheets=` stack (which can open an order, a customer or a taxonomy sheet
 *   over any page) and the small shared namespaces most screens use.
 * - Each page (or section layout) adds its own with `<ClientMessages namespaces={[…]}>`.
 *
 * `client-namespaces.test.ts` walks every route's client import graph and fails when a
 * `useTranslations("…")` it can reach is not covered: add the namespace to the page's own list (or
 * to the shell when the chrome needs it). Paths are dotted (`Orders.detail` ships only that part).
 * Missing messages render as raw keys, so the test is the guard.
 */
export const ADMIN_ROOT_MESSAGES = ["Common"] as const;

export const ADMIN_SHELL_MESSAGES = [
    "Brands.inspector",
    "Categories.inspector",
    "Command",
    "Composer",
    "Customers",
    "DataGrid",
    "DatePicker",
    "IconPicker",
    "EmptyState",
    "Impersonation",
    "Media",
    "MediaPicker",
    "Nav",
    "NewShop.kind",
    "Notifications",
    "OrderStatus",
    "Orders.address",
    "Orders.deliverySlot",
    "Orders.detail.paymentsCard",
    "Orders.list.preview",
    "Orders.markPaid",
    "PanelKit",
    "PaymentStatus",
    "PlanLimit",
    "ProductStatus",
    "Products.list",
    "RecordPage",
    "ReviewStatus",
    "Roles",
    "Samples",
    "ShopSwitcher",
    "Site",
    "Sortable",
    "StockStatus",
    "Support.common",
    "Support.new",
    "Support.shell",
    "Tags.inspector",
    "Tab.live",
    "TaxonomyField",
    "Theme",
    "Topbar",
] as const;
