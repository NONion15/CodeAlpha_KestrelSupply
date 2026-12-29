import { Router } from "express";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { query, withTransaction } from "../db/pool.mjs";
import { requireAuth } from "../middleware/auth.mjs";
import { calculateTotals } from "./cart.mjs";

const router = Router();

const checkoutSchema = z.object({
  shippingName: z.string().trim().min(2, "Enter recipient name.").max(100),
  shippingAddress: z.string().trim().min(5, "Enter street address.").max(180),
  shippingCity: z.string().trim().min(2, "Enter city.").max(80),
  shippingPostal: z.string().trim().min(3, "Enter postal code.").max(24),
  shippingCountry: z.string().trim().min(2, "Enter country.").max(64),
});

function generateOrderNumber() {
  const year = new Date().getFullYear();
  const suffix = randomBytes(3).toString("hex").toUpperCase();
  return `KS-${year}-${suffix}`;
}

function formatOrder(orderRow, itemRows) {
  return {
    id: Number(orderRow.id),
    orderNumber: orderRow.order_number,
    status: orderRow.status,
    subtotalCents: orderRow.subtotal_cents,
    shippingCents: orderRow.shipping_cents,
    taxCents: orderRow.tax_cents,
    totalCents: orderRow.total_cents,
    shipping: {
      name: orderRow.shipping_name,
      address: orderRow.shipping_address,
      city: orderRow.shipping_city,
      postal: orderRow.shipping_postal,
      country: orderRow.shipping_country,
    },
    createdAt: orderRow.created_at,
    items: itemRows.map((it) => ({
      productId: Number(it.product_id),
      productName: it.product_name,
      productSlug: it.product_slug,
      productImage: it.product_image,
      unitPriceCents: it.unit_price_cents,
      quantity: it.quantity,
      lineTotalCents: it.line_total_cents,
    })),
  };
}

router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    const ordersRes = await query(
      `SELECT * FROM orders
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC`,
      [req.user.id]
    );

    if (ordersRes.rows.length === 0) {
      return res.json({ orders: [] });
    }

    const orderIds = ordersRes.rows.map((o) => o.id);
    const itemsRes = await query(
      `SELECT * FROM order_items
       WHERE order_id = ANY($1::bigint[])
       ORDER BY id ASC`,
      [orderIds]
    );

    const itemsByOrder = new Map();
    for (const row of itemsRes.rows) {
      const key = String(row.order_id);
      if (!itemsByOrder.has(key)) itemsByOrder.set(key, []);
      itemsByOrder.get(key).push(row);
    }

    const orders = ordersRes.rows.map((o) =>
      formatOrder(o, itemsByOrder.get(String(o.id)) || [])
    );

    return res.json({ orders });
  } catch (err) {
    return next(err);
  }
});

router.get("/:orderNumber", async (req, res, next) => {
  try {
    const orderRes = await query(
      `SELECT * FROM orders
       WHERE order_number = $1 AND user_id = $2`,
      [req.params.orderNumber, req.user.id]
    );
    if (!orderRes.rows[0]) {
      return res.status(404).json({ error: "Order not found." });
    }

    const itemsRes = await query(
      `SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC`,
      [orderRes.rows[0].id]
    );

    return res.json({ order: formatOrder(orderRes.rows[0], itemsRes.rows) });
  } catch (err) {
    return next(err);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || "Check your shipping details.",
      });
    }

    const shipping = parsed.data;

    const order = await withTransaction(async (client) => {
      const cartRes = await client.query(
        `SELECT ci.product_id, ci.quantity,
                p.name, p.slug, p.image_url, p.price_cents, p.stock_qty
         FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
         WHERE ci.user_id = $1
         ORDER BY ci.product_id ASC
         FOR UPDATE OF p`,
        [req.user.id]
      );

      if (cartRes.rows.length === 0) {
        const err = new Error("Your bag is empty.");
        err.status = 400;
        throw err;
      }

      for (const row of cartRes.rows) {
        if (row.quantity > row.stock_qty) {
          const err = new Error(
            row.stock_qty === 0
              ? `${row.name} is out of stock. Remove it to continue.`
              : `Only ${row.stock_qty} of ${row.name} remaining in stock.`
          );
          err.status = 409;
          throw err;
        }
      }

      const itemsForCalc = cartRes.rows.map((r) => ({
        priceCents: r.price_cents,
        quantity: r.quantity,
      }));
      const totals = calculateTotals(itemsForCalc);
      const orderNumber = generateOrderNumber();

      const orderInsert = await client.query(
        `INSERT INTO orders (
           order_number, user_id, status,
           subtotal_cents, shipping_cents, tax_cents, total_cents,
           shipping_name, shipping_address, shipping_city, shipping_postal, shipping_country
         )
         VALUES ($1, $2, 'confirmed', $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          orderNumber,
          req.user.id,
          totals.subtotalCents,
          totals.shippingCents,
          totals.taxCents,
          totals.totalCents,
          shipping.shippingName,
          shipping.shippingAddress,
          shipping.shippingCity,
          shipping.shippingPostal,
          shipping.shippingCountry,
        ]
      );

      const createdOrder = orderInsert.rows[0];
      const createdItems = [];

      for (const row of cartRes.rows) {
        const lineTotal = row.price_cents * row.quantity;
        const itemInsert = await client.query(
          `INSERT INTO order_items (
             order_id, product_id, product_name, product_slug,
             product_image, unit_price_cents, quantity, line_total_cents
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING *`,
          [
            createdOrder.id,
            row.product_id,
            row.name,
            row.slug,
            row.image_url,
            row.price_cents,
            row.quantity,
            lineTotal,
          ]
        );
        createdItems.push(itemInsert.rows[0]);

        await client.query(
          `UPDATE products SET stock_qty = stock_qty - $1 WHERE id = $2`,
          [row.quantity, row.product_id]
        );
      }

      await client.query(`DELETE FROM cart_items WHERE user_id = $1`, [req.user.id]);

      return formatOrder(createdOrder, createdItems);
    });

    return res.status(201).json({ order });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ error: err.message });
    }
    return next(err);
  }
});

export default router;
