import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "settings.shipping-rate",
    category: "write",
    shop: "write",
    role: "owner",
    access: "read_write",
    prompt: "برای منطقه ارسال تهران یک روش ارسال با پیک به هزینه ۶۰ هزار تومان اضافه کن.",
    checks: [calls.used("settings_get", { area: "shipping" }), calls.used("shipping_tax_update"), calls.maxCount(6)],
});
