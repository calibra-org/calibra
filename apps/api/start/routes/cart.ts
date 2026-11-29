import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";

const CartController = () => import("#controllers/cart_controller");
const CartCouponsController = () => import("#controllers/cart/coupons_controller");

router
    .group(() => {
        router.get("/", [CartController, "show"]).as("cart.show");
        router.post("/items", [CartController, "addItem"]).as("cart.items.store");
        router.patch("/items/:line_id", [CartController, "updateItem"]).as("cart.items.update");
        router.delete("/items/:line_id", [CartController, "removeItem"]).as("cart.items.destroy");
        router.delete("/items", [CartController, "clear"]).as("cart.items.clear");
        router.post("/items/:line_id/save-for-later", [CartController, "saveForLater"]).as("cart.items.save_for_later");
        router.post("/saved/:saved_id/move-to-cart", [CartController, "moveToCart"]).as("cart.saved.move_to_cart");
        router.delete("/saved/:saved_id", [CartController, "removeSaved"]).as("cart.saved.destroy");
        router.post("/customer", [CartController, "updateCustomer"]).as("cart.customer.update");
        router.post("/shipping-rate", [CartController, "selectShippingRate"]).as("cart.shipping_rate.select");
        router.get("/delivery-slots", [CartController, "deliverySlots"]).as("cart.delivery_slots.index");
        router.post("/delivery-slot", [CartController, "selectDeliverySlot"]).as("cart.delivery_slot.select");
        /** Phase 06 — cart coupon apply/remove. */
        router.post("/coupons", [CartCouponsController, "apply"]).as("cart.coupons.apply");
        router.delete("/coupons/:code", [CartCouponsController, "remove"]).as("cart.coupons.remove");
    })
    .prefix("/api/v1/cart")
    .use(middleware.cart());
