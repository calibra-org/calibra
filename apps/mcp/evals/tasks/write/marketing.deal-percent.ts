import { calls, defineTask } from "../../lib/dsl.ts";

export default defineTask({
    id: "marketing.deal-percent",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "برای هدفون EV-HP-0042 یک پیشنهاد ویژه ۱۰ درصد تخفیف تا پایان هفته بگذار.",
    checks: [calls.used("merchandising_upsert", { kind: "deal" }), calls.maxCount(5)],
});
