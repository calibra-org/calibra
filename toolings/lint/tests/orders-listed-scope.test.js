import rule from "../rules/orders-listed-scope.js";

import { ruleTester } from "./helpers.js";

const errors = [{ messageId: "unscoped" }];

ruleTester.run("orders-listed-scope", rule, {
    valid: [
        'import { listedOrders } from "#services/orders/listed_orders";\nOrder.query().apply(listedOrders).where("id", 1);',
        'import { ORDER_LISTED_SQL } from "#services/orders/listed_orders";\ntrx.rawQuery(`SELECT 1 FROM orders WHERE ${ORDER_LISTED_SQL}`);',
        'trx.rawQuery(`SELECT 1 FROM order_line_items li JOIN orders o ON o.id = li.order_id WHERE ${orderListedSql("o")}`);',
        /** Other tables, other models and prose. */
        'trx.from("order_line_items").join("order_refunds", "a", "b");',
        "trx.rawQuery(`SELECT 1 FROM orders_archive JOIN order_notes n ON true`);",
        "Product.query();",
        'throw new Error("No rows from orders yet");',
    ],
    invalid: [
        { code: 'Order.query().where("id", 1);', errors },
        { code: "Order.query({ client: trx }).forUpdate();", errors },
        { code: 'trx.from("orders").count("*");', errors },
        { code: 'trx.from("payment_attempts as a").leftJoin("orders as o", "o.id", "a.order_id");', errors },
        { code: "trx.rawQuery(`SELECT count(*)\n FROM orders\n WHERE id = ${id}`);", errors },
        { code: 'trx.rawQuery("SELECT 1 FROM order_refunds r INNER JOIN orders o ON true");', errors },
        {
            /** An import alone scopes nothing. */
            code: 'import { listedOrders } from "#services/orders/listed_orders";\nOrder.query();',
            errors,
        },
        { code: 'Order.query();\ntrx.from("orders");', errors: [...errors, ...errors] },
    ],
});
