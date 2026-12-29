import "dotenv/config";
import { fileURLToPath } from "node:url";
import { pool, withTransaction } from "./pool.mjs";

const CATEGORIES = [
  {
    slug: "desk-tools",
    name: "Desk Tools",
    description: "Machined metal instruments built for daily tactile work.",
  },
  {
    slug: "ceramics",
    name: "Ceramics",
    description: "Small-batch porcelain and stoneware vessels for studio rituals.",
  },
  {
    slug: "carry",
    name: "Carry",
    description: "Weather-resistant folios and bags designed for compact transit.",
  },
  {
    slug: "lighting",
    name: "Lighting",
    description: "Directional architectural illumination with zero glare.",
  },
];

const PRODUCTS = [
  {
    sku: "KS-DT-01",
    slug: "monolith-pen",
    categorySlug: "desk-tools",
    name: "Monolith Machined Pen",
    subtitle: "Grade-5 titanium rollerball with micro-knurled grip",
    description:
      "Turned from a solid bar of Grade-5 titanium on a 5-axis lathe, the Monolith balances near the nib for effortless long-form writing. Accepts standard Schmidt P8126 and Parker-style refills with zero tip play.",
    specs: {
      Material: "Grade-5 Titanium (Ti-6Al-4V)",
      Length: "136 mm",
      Diameter: "10.2 mm",
      Weight: "34 g",
      Refill: "Schmidt P8126 Rollerball (included)",
    },
    priceCents: 6800,
    stockQty: 18,
    imageUrl: "/images/monolith-pen.jpg",
    badge: "Flagship",
    featured: true,
  },
  {
    sku: "KS-DT-02",
    slug: "caliper-tray",
    categorySlug: "desk-tools",
    name: "Anodized Valet Tray",
    subtitle: "CNC-milled 6061 aluminum desk organizer",
    description:
      "Milled from a single billet of architectural aluminum and finished in bead-blasted charcoal anodizing. Two chamfered wells keep pens, keys, and pocket tools ordered without visual clutter, backed by a recessed cork base.",
    specs: {
      Material: "6061-T6 Aluminum & Portuguese Cork",
      Dimensions: "210 × 98 × 16 mm",
      Finish: "Type III Bead-Blasted Charcoal",
      Weight: "290 g",
    },
    priceCents: 5400,
    stockQty: 14,
    imageUrl: "/images/caliper-tray.jpg",
    badge: null,
    featured: true,
  },
  {
    sku: "KS-CE-01",
    slug: "porcelain-dripper",
    categorySlug: "ceramics",
    name: "Fluted Pour-Over Dripper",
    subtitle: "Slip-cast matte white porcelain cone for 02 filters",
    description:
      "Twenty-four vertical interior ribs suspend paper filters away from the cone wall to maintain steady extraction speed and clean sweetness. High-fired for thermal stability and finished in a satin unglazed exterior.",
    specs: {
      Material: "High-Fired Porcelain",
      Capacity: "1–2 Cups (V60 02 Filters)",
      Height: "102 mm",
      Care: "Dishwasher safe",
    },
    priceCents: 4600,
    stockQty: 22,
    imageUrl: "/images/porcelain-dripper.svg",
    badge: "New batch",
    featured: true,
  },
  {
    sku: "KS-CE-02",
    slug: "stoneware-tumbler",
    categorySlug: "ceramics",
    name: "Kiln-Glazed Studio Tumbler",
    subtitle: "Wheel-thrown slate-blue ceramic vessel, 280 ml",
    description:
      "Thrown from iron-rich speckled stoneware and dipped in a satin slate-blue mineral glaze. The raw unglazed foot sits quietly on wood or stone desks while the tapered rim fits naturally in hand.",
    specs: {
      Material: "Iron-Rich Stoneware",
      Capacity: "280 ml (9.5 oz)",
      Dimensions: "84 × 78 mm",
      Care: "Dishwasher & microwave safe",
    },
    priceCents: 3200,
    stockQty: 27,
    imageUrl: "/images/stoneware-tumbler.svg",
    badge: null,
    featured: false,
  },
  {
    sku: "KS-CA-01",
    slug: "field-folio",
    categorySlug: "carry",
    name: "Waxed Canvas Tech Folio",
    subtitle: "Structured weatherproof organizer for cables & notebooks",
    description:
      "Cut from 14 oz dry-waxed Scottish cotton canvas with a gusseted interior that opens flat on any desk. Holds an A5 notebook, SSD, charger, and pens without bulging, sealed by a matte YKK AquaGuard zipper.",
    specs: {
      Exterior: "14 oz Dry-Waxed Cotton Canvas",
      Hardware: "YKK AquaGuard #5 Matte Black",
      Dimensions: "245 × 175 × 38 mm",
      Capacity: "Fits A5 notebook + power brick",
    },
    priceCents: 8400,
    stockQty: 9,
    imageUrl: "/images/field-folio.jpg",
    badge: "Low stock",
    featured: false,
  },
  {
    sku: "KS-CA-02",
    slug: "commuter-tote",
    categorySlug: "carry",
    name: "Ballistic Nylon Day Tote",
    subtitle: "Self-standing 1680D everyday carry with suspended 16\" sleeve",
    description:
      "Built to stand upright beside your chair instead of collapsing on the floor. Features a padded suspended laptop compartment, internal bottle sleeve, and seatbelt-grade webbed handles that soften with use.",
    specs: {
      Exterior: "1680D Recycled Ballistic Nylon",
      Laptop: "Suspended sleeve up to 16\"",
      Volume: "18 Liters",
      Weight: "780 g",
    },
    priceCents: 11800,
    stockQty: 11,
    imageUrl: "/images/commuter-tote.jpg",
    badge: null,
    featured: false,
  },
  {
    sku: "KS-LI-01",
    slug: "beam-task-lamp",
    categorySlug: "lighting",
    name: "Pivot Aluminum Task Lamp",
    subtitle: "High-CRI architectural LED lamp with stepless rotary dimmer",
    description:
      "Engineered around a single friction-hinged aluminum arm and a weighted machined base. Delivers warm-neutral 3200K illumination at 97 CRI so paper, textiles, and screens read accurately late into the evening.",
    specs: {
      LightSource: "Integrated LED, 97 CRI, 3200K",
      Dimming: "Stepless machined rotary dial",
      Height: "410 mm",
      Power: "USB-C PD 20W braided cable",
    },
    priceCents: 16500,
    stockQty: 6,
    imageUrl: "/images/beam-task-lamp.jpg",
    badge: "Limited",
    featured: true,
  },
  {
    sku: "KS-DT-03",
    slug: "chrono-desk-timer",
    categorySlug: "desk-tools",
    name: "Analog Brass Desk Timer",
    subtitle: "Silent 60-minute mechanical wind-up focus timer",
    description:
      "No apps, notifications, or batteries. Twist the knurled brushed-brass bezel to set any work interval up to sixty minutes; a quiet sweep movement tracks time and chimes once with a soft mechanical bell.",
    specs: {
      Housing: "Brushed Solid Brass & Matte Steel",
      Interval: "1 to 60 minutes, battery-free",
      Diameter: "72 mm",
      Weight: "245 g",
    },
    priceCents: 7200,
    stockQty: 15,
    imageUrl: "/images/chrono-desk-timer.jpg",
    badge: null,
    featured: false,
  },
];

export async function seed() {
  await withTransaction(async (client) => {
    const categoryMap = new Map();
    for (const cat of CATEGORIES) {
      const { rows } = await client.query(
        `INSERT INTO categories (slug, name, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (slug) DO UPDATE
           SET name = EXCLUDED.name, description = EXCLUDED.description
         RETURNING id, slug`,
        [cat.slug, cat.name, cat.description]
      );
      categoryMap.set(rows[0].slug, rows[0].id);
    }

    for (const p of PRODUCTS) {
      const categoryId = categoryMap.get(p.categorySlug);
      await client.query(
        `INSERT INTO products (
           sku, slug, category_id, name, subtitle, description,
           specs, price_cents, stock_qty, image_url, badge, featured
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12)
         ON CONFLICT (slug) DO UPDATE
           SET name = EXCLUDED.name,
               subtitle = EXCLUDED.subtitle,
               description = EXCLUDED.description,
               specs = EXCLUDED.specs,
               price_cents = EXCLUDED.price_cents,
               image_url = EXCLUDED.image_url,
               badge = EXCLUDED.badge,
               featured = EXCLUDED.featured`,
        [
          p.sku,
          p.slug,
          categoryId,
          p.name,
          p.subtitle,
          p.description,
          JSON.stringify(p.specs),
          p.priceCents,
          p.stockQty,
          p.imageUrl,
          p.badge,
          p.featured,
        ]
      );
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await seed();
    console.log("Seeded categories and 8 products.");
  } finally {
    await pool.end();
  }
}
