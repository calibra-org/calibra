import { calls, db, defineTask, expect } from "../../lib/dsl.ts";

export default defineTask({
    id: "customers.create-guest",
    category: "write",
    shop: "write",
    role: "admin",
    access: "read_write",
    prompt: "یک مشتری جدید ثبت کن: علی نیک‌نام، موبایل ۰۹۱۹۸۸۸۷۷۶۶، با برچسب «عمده‌فروش».",
    checks: [
        calls.used("customer_create", { first_name: "علی", last_name: "نیک‌نام" }),
        db.state(expect.customerNames({ phone: "09198887766" }), "equals", "علی نیک‌نام"),
        calls.maxCount(3),
    ],
});
