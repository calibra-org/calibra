import { CustomersListClient } from "#/views/customers/list/customers-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function CustomersScreen() {
    return <CustomersListClient />;
}
