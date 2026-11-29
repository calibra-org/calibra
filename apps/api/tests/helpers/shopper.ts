import Customer from "#models/customer";
import User from "#models/user";

let seq = 0;

/** A signed-in-capable shopper: a `customer` user with a linked `customers` row (phone on both). */
export async function createShopper(opts: { phone?: string; email?: string | null; locale?: "fa" | "en" } = {}) {
    seq += 1;
    const phone = opts.phone ?? `0912${String(5551000 + seq).padStart(7, "0")}`;
    const user = await User.create({
        email: opts.email === undefined ? `shopper${seq}-${Date.now()}@example.test` : opts.email,
        phone,
        passwordHash: "Passw0rd1!",
        role: "customer",
        locale: opts.locale ?? "fa",
    } as never);
    const customer = await Customer.create({
        userId: user.id,
        firstName: "سارا",
        lastName: "کریمی",
        phone,
        countryDefault: "IR",
    });
    return { user, customer, phone };
}

/** The `cart_token` cookie a guest cart response set. */
export function cartTokenFrom(response: { cookie(name: string): { value: unknown } | undefined }): string {
    const cookie = response.cookie("cart_token");
    if (!cookie || typeof cookie.value !== "string") throw new Error("expected cart_token cookie on response");
    return cookie.value;
}
