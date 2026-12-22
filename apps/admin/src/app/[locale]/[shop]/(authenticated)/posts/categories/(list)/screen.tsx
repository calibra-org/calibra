import { ClientMessages } from "#/lib/i18n/client-messages";
import { PostCategoriesView } from "#/views/posts/categories/post-categories-view";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function PostsCategoriesScreen() {
    return (
        <ClientMessages namespaces={["PostCategories"]}>
            <PostCategoriesView />
        </ClientMessages>
    );
}
