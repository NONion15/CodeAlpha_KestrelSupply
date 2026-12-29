import { Router } from "express";
import { z } from "zod";
import { query } from "../db/pool.mjs";
import {
  createSession,
  destroySession,
  hashPassword,
  verifyPassword,
} from "../middleware/auth.mjs";

const router = Router();

const guestCartItemSchema = z.object({
  productId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().min(1).max(99),
});

const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name.").max(80),
  email: z.string().trim().email("Enter a valid email address.").max(120),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
  guestCart: z.array(guestCartItemSchema).max(30).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
  guestCart: z.array(guestCartItemSchema).max(30).optional(),
});

async function mergeGuestCart(userId, guestCart) {
  if (!guestCart?.length) return;
  for (const item of guestCart) {
    await query(
      `INSERT INTO cart_items (user_id, product_id, quantity)
       SELECT $1, id, LEAST($3, GREATEST(stock_qty, 1))
       FROM products
       WHERE id = $2 AND stock_qty > 0
       ON CONFLICT (user_id, product_id) DO UPDATE
         SET quantity = LEAST(99, cart_items.quantity + EXCLUDED.quantity),
             updated_at = NOW()`,
      [userId, item.productId, item.quantity]
    );
  }
}

router.get("/me", (req, res) => {
  res.json({ user: req.user });
});

router.post("/register", async (req, res, next) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid registration details.",
      });
    }

    const email = parsed.data.email.toLowerCase();
    const { fullName, password, guestCart } = parsed.data;

    const existing = await query(`SELECT id FROM users WHERE email = $1`, [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({
        error: "An account with this email already exists. Try signing in instead.",
      });
    }

    const passwordHash = await hashPassword(password);
    const { rows } = await query(
      `INSERT INTO users (email, full_name, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, email, full_name, created_at`,
      [email, fullName, passwordHash]
    );

    const user = {
      id: Number(rows[0].id),
      email: rows[0].email,
      fullName: rows[0].full_name,
      createdAt: rows[0].created_at,
    };

    await mergeGuestCart(user.id, guestCart);
    await createSession(user.id, res);

    return res.status(201).json({ user });
  } catch (err) {
    return next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || "Invalid sign-in details.",
      });
    }

    const email = parsed.data.email.toLowerCase();
    const { password, guestCart } = parsed.data;

    const { rows } = await query(
      `SELECT id, email, full_name, password_hash, created_at
       FROM users
       WHERE email = $1`,
      [email]
    );

    const record = rows[0];
    if (!record || !(await verifyPassword(password, record.password_hash))) {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }

    const user = {
      id: Number(record.id),
      email: record.email,
      fullName: record.full_name,
      createdAt: record.created_at,
    };

    await mergeGuestCart(user.id, guestCart);
    await createSession(user.id, res);

    return res.json({ user });
  } catch (err) {
    return next(err);
  }
});

router.post("/logout", async (req, res, next) => {
  try {
    await destroySession(req, res);
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
