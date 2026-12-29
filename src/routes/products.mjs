import { Router } from "express";
import { query } from "../db/pool.mjs";

const router = Router();

function formatProduct(row) {
  return {
    id: Number(row.id),
    sku: row.sku,
    slug: row.slug,
    category: {
      id: Number(row.category_id),
      slug: row.category_slug,
      name: row.category_name,
    },
    name: row.name,
    subtitle: row.subtitle,
    description: row.description,
    specs: row.specs || {},
    priceCents: row.price_cents,
    stockQty: row.stock_qty,
    imageUrl: row.image_url,
    badge: row.badge,
    featured: row.featured,
    createdAt: row.created_at,
  };
}

router.get("/categories", async (_req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT c.id, c.slug, c.name, c.description, COUNT(p.id)::int AS product_count
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id
       GROUP BY c.id
       ORDER BY c.id ASC`
    );
    res.json({
      categories: rows.map((r) => ({
        id: Number(r.id),
        slug: r.slug,
        name: r.name,
        description: r.description,
        productCount: r.product_count,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/products", async (req, res, next) => {
  try {
    const { category, q, sort } = req.query;
    const conditions = [];
    const params = [];

    if (category && typeof category === "string" && category !== "all") {
      params.push(category.trim().toLowerCase());
      conditions.push(`c.slug = $${params.length}`);
    }

    if (q && typeof q === "string" && q.trim()) {
      params.push(`%${q.trim()}%`);
      conditions.push(
        `(p.name ILIKE $${params.length} OR p.subtitle ILIKE $${params.length} OR p.description ILIKE $${params.length} OR c.name ILIKE $${params.length})`
      );
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    let orderClause = "ORDER BY p.featured DESC, p.id ASC";
    if (sort === "price_asc") orderClause = "ORDER BY p.price_cents ASC, p.id ASC";
    else if (sort === "price_desc") orderClause = "ORDER BY p.price_cents DESC, p.id ASC";
    else if (sort === "newest") orderClause = "ORDER BY p.created_at DESC, p.id DESC";

    const { rows } = await query(
      `SELECT p.*, c.slug AS category_slug, c.name AS category_name
       FROM products p
       JOIN categories c ON c.id = p.category_id
       ${whereClause}
       ${orderClause}`,
      params
    );

    res.json({ products: rows.map(formatProduct) });
  } catch (err) {
    next(err);
  }
});

router.get("/products/:slug", async (req, res, next) => {
  try {
    const { slug } = req.params;
    const { rows } = await query(
      `SELECT p.*, c.slug AS category_slug, c.name AS category_name
       FROM products p
       JOIN categories c ON c.id = p.category_id
       WHERE p.slug = $1`,
      [slug]
    );

    if (!rows[0]) {
      return res.status(404).json({ error: "Product not found." });
    }

    const product = formatProduct(rows[0]);

    const related = await query(
      `SELECT p.*, c.slug AS category_slug, c.name AS category_name
       FROM products p
       JOIN categories c ON c.id = p.category_id
       WHERE p.id <> $1
       ORDER BY (p.category_id = $2) DESC, p.featured DESC, p.id ASC
       LIMIT 3`,
      [product.id, product.category.id]
    );

    return res.json({
      product,
      related: related.rows.map(formatProduct),
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
