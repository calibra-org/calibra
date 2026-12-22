/** The sign-in page's wide-screen layout (the login page's `layout` setting). */
export type LoginLayout = "split" | "centered";

/** The slice of a resolved design this reads. */
interface LoginDesignSource {
    document: { pages: Record<string, { settings: Record<string, unknown> } | undefined> };
}

/** The layout the merchant chose for the sign-in page; anything unknown is the default. */
export function loginLayout(design: LoginDesignSource): LoginLayout {
    return design.document.pages.login?.settings.layout === "centered" ? "centered" : "split";
}
