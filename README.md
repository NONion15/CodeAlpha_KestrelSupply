# Kestrel Supply

Full-stack e-commerce store built for the CodeAlpha Full Stack Development internship (Task 1).

## Stack

- Frontend: HTML, CSS, vanilla JavaScript (ES modules)
- Backend: Node.js, Express, Zod, Helmet
- Database: PostgreSQL (`pg` with parameterized SQL)

## What it does

- Browse products by category, search by keyword, and sort by price or newest.
- View full product details, specs, stock levels, and related products.
- Manage a shopping bag in a slide-over drawer. Guest carts persist in `localStorage` and merge into the database when signing in.
- Register and sign in using `scrypt` password hashing and HTTP-only session cookies.
- Place orders inside a PostgreSQL transaction (`SELECT ... FOR UPDATE`) that checks stock, updates inventory, snapshots line-item prices, clears the cart, and saves order history.

## Running locally

1. Install dependencies:
   ```bash
   bun install
   ```
2. Copy `.env.example` to `.env` if needed.
3. Start the local PostgreSQL instance:
   ```bash
   node src/db/local-db.mjs
   ```
4. Run the schema migration and seed data:
   ```bash
   node src/db/migrate.mjs && node src/db/seed.mjs
   ```
5. Start the server:
   ```bash
   node src/server.mjs
   ```
6. Open `http://127.0.0.1:4330`.

## Tests

With PostgreSQL running:
```bash
node --test tests/api.test.mjs
```
