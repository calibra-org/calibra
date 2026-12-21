/**
 * The pay click of a sales invoice builds a normal `orders` row before any money arrives, so the
 * payment engine has something to pay against (`docs/invoices.md` §4.2). Until it is paid, that row is
 * an offer and no list, count or summary may show it. A checklist of surfaces rots, so this rule makes
 * every controller and service that reads `orders` say what it does about it: reference the shared
 * predicate (`Order.query().apply(listedOrders)`, `ORDER_LISTED_SQL`, `ORDER_LISTED_O_SQL` or
 * `orderListedSql(alias)` from `#services/orders/listed_orders`) or carry a suppression that says why
 * an unpaid document order cannot appear or must be included.
 *
 * Flags `Order.query()`, knex `.from("orders…")` / `.join("orders…")` and SQL text with `FROM orders` /
 * `JOIN orders`. The check is per query: the predicate must stand in the same statement. Where that
 * statement stores the query in a variable (`const query = Order.query()`, `const sql = "…"`), it may
 * stand anywhere in the function around it, or in the module when the variable is at the top level.
 */

const PREDICATES = new Set(["listedOrders", "ORDER_LISTED_SQL", "ORDER_LISTED_O_SQL", "orderListedSql"]);
const TABLE_METHODS = new Set(["from", "join", "innerJoin", "leftJoin", "rightJoin", "leftOuterJoin", "fullOuterJoin"]);
const TABLE = /^orders(\s+as\s+\w+)?$/i;
const SQL = /\b(FROM|JOIN)\s+orders\b/;

function isOrderQuery(callee) {
    return callee.object.type === "Identifier" && callee.object.name === "Order" && callee.property.name === "query";
}

function namesOrdersTable(callee, args) {
    const first = args[0];
    return (
        TABLE_METHODS.has(callee.property.name) &&
        first?.type === "Literal" &&
        typeof first.value === "string" &&
        TABLE.test(first.value.trim())
    );
}

/** The nearest statement around `node`; a `case` body's statements count one by one. */
function statementOf(node) {
    let current = node;
    while (current.parent && !/(Statement|Declaration)$/.test(current.type)) current = current.parent;
    return current;
}

/** The nearest function around `node`, else the module. */
function functionOf(node) {
    let current = node;
    while (current.parent && !/Function/.test(current.type)) current = current.parent;
    return current;
}

function contains(outer, inner) {
    return outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1];
}

/** Where the predicate of a query may stand. */
function reachOf(node) {
    const statement = statementOf(node);
    return statement.type === "VariableDeclaration" ? functionOf(statement) : statement;
}

export default {
    meta: {
        type: "problem",
        docs: {
            description: "Queries over `orders` hide the unpaid order of a sales invoice through the shared predicate.",
        },
        messages: {
            unscoped:
                "This reads `orders` without hiding the unpaid order of a sales invoice. Use `.apply(listedOrders)` / `ORDER_LISTED_SQL` (`#services/orders/listed_orders`), or suppress with the reason it cannot appear or must be included.",
        },
    },
    create(context) {
        const found = [];
        const predicates = [];
        return {
            Identifier(node) {
                if (PREDICATES.has(node.name) && node.parent?.type !== "ImportSpecifier") predicates.push(node);
            },
            CallExpression(node) {
                const { callee } = node;
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return;
                if (isOrderQuery(callee)) found.push(callee.object);
                else if (namesOrdersTable(callee, node.arguments)) found.push(node.arguments[0]);
            },
            Literal(node) {
                if (typeof node.value === "string" && SQL.test(node.value)) found.push(node);
            },
            TemplateLiteral(node) {
                if (node.quasis.some((quasi) => SQL.test(quasi.value.raw))) found.push(node);
            },
            "Program:exit"() {
                for (const node of found) {
                    const reach = reachOf(node);
                    if (!predicates.some((predicate) => contains(reach, predicate))) {
                        context.report({ node, messageId: "unscoped" });
                    }
                }
            },
        };
    },
};
