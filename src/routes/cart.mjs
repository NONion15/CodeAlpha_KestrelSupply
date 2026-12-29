import { Router } from "express";
import { z } from "zod";
import { query } from "../db/pool.mjs";
import { requireAuth } from "../middleware/auth.mjs";

const router = Router();

export const FREE_SHIPPING_THRESHOLD_CENTS = 12000;
export const STANDARD_SHIPPING_CENTS = 900;
export const TAX_RATE = 0.08;

export function calculateTotals(items) {
  const subtotalCents = items.reduce(
    (sum, item) => sum + item.priceCents * item.quantity,
    0
  );
  const shippingCents =
    subtotalCents === 0 || subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
      ? 0
      : STANDARD_SHIPPING_CENTS;
  const taxCents = Math.round(subtotalCents * TAX_RATE);
  const totalCents = subtotalCents + shippingCents + taxCents;
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const freeShippingRemainingCents = Math.max(
    0,
    FREE_SHIPPING_THRESHOLD_CENTS - subtotalCents
  );

  return {
    itemCount,
    subtotalCents,
    shippingCents,
    taxCents,
    totalCents,
    freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
    freeShippingRemainingCents,
  };
}

export async function getUserCart(userId) {
  const { rows } = await query(
    `SELECT ci.product_id, ci.quantity,
            p.slug, p.sku, p.name, p.subtitle, p.price_cents, p.stock_qty, p.image_url
     FROM cart_items ci
     JOIN products p ON p.id = ci.product_id
     WHERE ci.user_id = $1
     ORDER BY ci.id ASC`,
    [userId]
  );

  const items = rows.map((r) => ({
    productId: Number(r.product_id),
    slug: r.slug,
    sku: r.sku,
    name: r.name,
    subtitle: r.subtitle,
    priceCents: r.price_cents,
    stockQty: r.stock_qty,
    imageUrl: r.image_url,
    quantity: r.quantity,
    lineTotalCents: r.price_cents * r.quantity,
  }));

  return {
    items,
    summary: calculateTotals(items),
  };
}

const addItemSchema = z.object({
  productId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().min(1).max(99).default(1),
});

const updateItemSchema = z.object({
  quantity: z.coerce.number().int().min(0).max(99),
});

router.use(requireAuth);

router.get("/", async (req, res, next) => {
  try {
    const cart = await getUserCart(req.user.id);
    res.json(cart);
  } catch (err) {
    next(err);
  }
});

router.post("/items", async (req, res, next) => {
  try {
    const parsed = addItemSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid product or quantity." });
    }

    const { productId, quantity } = parsed.data;
    const prod = await query(
      `SELECT id, name, stock_qty FROM products WHERE id = $1`,
      [productId]
    );
    if (!prod.rows[0]) {
      return res.status(404).json({ error: "Product not found." });
    }

    const stockQty = prod.rows[0].stock_qty;
    if (stockQty <= 0) {
      return res.status(409).json({ error: `${prod.rows[0].name} is currently out of stock.` });
    }

    const existing = await query(
      `SELECT quantity FROM cart_items WHERE user_id = $1 AND product_id = $2`,
      [req.user.id, productId]
    );
    const nextQty = (existing.rows[0]?.quantity || 0) + quantity;
    if (nextQty > stockQty) {
      return res.status(409).json({
        error: `Only ${stockQty} left in stock for ${prod.rows[0].name}.`,
      });
    }

    await query(
      `INSERT INTO cart_items (user_id, product_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, product_id) DO UPDATE
         SET quantity = $3, updated_at = NOW()`,
      [req.user.id, productId, nextQty]
    );

    const cart = await getUserCart(req.user.id);
    return res.status(201).json(cart);
  } catch (err) {
    return next(err);
  }
});

router.patch("/items/:productId", async (req, res, next) => {
  try {
    const productId = Number(req.params.productId);
    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({ error: "Invalid product ID." });
    }

    const parsed = updateItemSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Quantity must be between 0 and 99." });
    }

    const { quantity } = parsed.data;
    if (quantity === 0) {
      await query(
        `DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2`,
        [req.user.id, productId]
      );
      return res.json(await getUserCart(req.user.id));
    }

    const prod = await query(
      `SELECT name, stock_qty FROM products WHERE id = $1`,
      [productId]
    );
    if (!prod.rows[0]) {
      return res.status(404).json({ error: "Product not found." });
    }
    if (quantity > prod.rows[0].stock_qty) {
      return res.status(409).json({
        error: `Only ${prod.rows[0].stock_qty} available for ${prod.rows[0].name}.`,
      });
    }

    await query(
      `INSERT INTO cart_items (user_id, product_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, product_id) DO UPDATE
         SET quantity = $3, updated_at = NOW()`,
      [req.user.id, productId, quantity]
    );

    return res.json(await getUserCart(req.user.id));
  } catch (err) {
    return next(err);
  }
});

router.delete("/items/:productId", async (req, res, next) => {
  try {
    const productId = Number(req.params.productId);
    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({ error: "Invalid product ID." });
    }

    await query(
      `DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2`,
      [req.user.id, productId]
    );

    return res.json(await getUserCart(req.user.id));
  } catch (err) {
    return next(err);
  }
});

router.delete("/", async (req, res, next) => {
  try {
    await query(`DELETE FROM cart_items WHERE user_id = $1`, [req.user.id]);
    return res.json(await getUserCart(req.user.id));
  } catch (err) {
    return next(err);
  }
});

export default router;
