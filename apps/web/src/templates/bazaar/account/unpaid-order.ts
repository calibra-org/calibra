/** Whether an order offers to pay again (server and client; a value of a client module is only a reference on the server). */
export const awaitsPayment = (order: { status: string }) => order.status === "pending" || order.status === "failed";
