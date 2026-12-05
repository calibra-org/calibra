/**
 * The error pages' copy, for the two client components that cannot call `getTranslations`
 * (`app/[locale]/error.tsx`, `app/global-error.tsx`). Importing `messages/fa.json` there would ship
 * the whole catalog in their chunk, so the few strings are copied here; `error-copy.test.ts` fails
 * when they drift from the catalog's `error` namespace.
 */
export const ERROR_COPY = {
    title: "مشکلی پیش آمد.",
    body: "صفحه درست باز نشد. یک بار دیگر امتحان کنید؛ اگر باز هم نشد، چند دقیقهٔ دیگر برگردید.",
    retry: "دوباره امتحان کنید",
    home: "صفحهٔ اصلی",
} as const;

/**
 * The home page's path for those two pages' «صفحهٔ اصلی» link. Spelled out instead of
 * `routes.home.generate()`: the route table pulls `@raayti/shared/routes` into the error chunks,
 * which load on every page, for one slash. `error-copy.test.ts` keeps it equal to the table.
 */
export const ERROR_HOME_HREF = "/";
