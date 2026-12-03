# RUNBOOK — Run the whole crockery shop locally

Backend (NestJS + Prisma + Postgres) on **http://localhost:4000**,
storefront + owner admin (Next.js) on **http://localhost:3000**.
There is **no `/api` prefix** anywhere: Swagger lives at
http://localhost:4000/docs.

> **Branches — merge in this order, after your own smoke test of each:**
> 1. `feat/crockery-seed` — seeds the `table-and-clay` crockery store.
> 2. `feat/storefront-api-client` — storefront talks to the real API.
> 3. `feat/admin-panel` — owner admin at `/admin`.
> 4. `feat/local-run-docs` — this file, `docker-compose.yml`, `.env.example` files.
>
> Nothing here is merged or pushed for you. Push each branch, open a
> pull request, smoke-test it, then merge:
>
> ```bash
> git push origin feat/crockery-seed
> git push origin feat/storefront-api-client
> git push origin feat/admin-panel
> git push origin feat/local-run-docs
> ```
>
> This runbook describes the system **after all four branches are
> merged**. On `main` alone the storefront still uses sample data and
> there is no crockery seed, no live API client and no admin area.

## When it counts as working

All of these must be true at the same time:

1. Backend answers on :4000 and Postgres is migrated.
2. The crockery store (`table-and-clay`) is seeded with 12 products.
3. The storefront on :3000 shows those **real** products (not the
   sample catalogue), and search / category filter work.
4. Add-to-cart persists through the server cart cookie, and a COD
   checkout returns a real order number (`ORD-…`).
5. The owner can log in at http://localhost:3000/admin, sees the
   store, and can create a product and change an order status.

Until you have run the database steps below, the system is **not yet
proven working live** — the code builds, but no live database run has
been verified in this workspace.

## Prerequisites

- Node.js 22+ and npm (CI uses Node 22).
- Docker + Docker Compose **or** your own local Postgres 16.
- Git.

## 1. Start Postgres

```bash
docker compose up -d
docker compose ps   # postgres should be (healthy)
```

Without Docker, create a local database and point `DATABASE_URL` at it
instead. The database used for local runs must **not** be named `*test*`
unless you intend to run the real-database tests (see the backend
README — those tests refuse any other database name).

## 2. Backend — install, configure, migrate, seed

```bash
cd crockery-backend
npm ci
cp .env.example .env
```

Edit `.env` (placeholders only in `.env.example` — never commit `.env`):

- `DATABASE_URL=postgresql://crockery:crockery@localhost:5432/crockery_shop`
  (must match `docker-compose.yml`).
- `JWT_SECRET_KEY` — a long random string of your own.
- `JWT_EXPIRES_IN=15m`
- `CORS_ORIGINS=http://localhost:3000` — the exact frontend origin.
  Without it the browser blocks the cookie-based cart, checkout and
  admin calls.
- `DEFAULT_USER_EMAIL` / `DEFAULT_USER_PASSWORD` — the owner login.
- `DEMO_OWNER_EMAILS` — include the same email, so that user owns the
  seeded crockery store.

Then:

```bash
npx prisma generate
npx prisma migrate deploy
npm run seed            # roles/permissions + default user (idempotent)
npm run seed:crockery   # ONE store: slug `table-and-clay`, 5 categories,
                        # 12 crockery products. Skips if the slug exists.
npm run start:dev       # backend on http://localhost:4000
```

Check http://localhost:4000/docs (Swagger) loads. Keep this terminal
running.

> `npm run seed:demo` seeds unrelated fashion/tech/bakery demo stores.
> You do not need it for the crockery shop.

## 3. Frontend — install, configure, start

In a second terminal:

```bash
cd crockery-web
npm ci
cp .env.example .env.local
npm run dev             # storefront on http://localhost:3000
```

`.env.local` should contain:

```
NEXT_PUBLIC_API_URL=http://localhost:4000
NEXT_PUBLIC_STORE_SLUG=table-and-clay
NEXT_PUBLIC_WHATSAPP_NUMBER=923001234567
```

The WhatsApp number is a **sample** — replace it with the client's
real number before presenting. Restart `npm run dev` after changing
any `NEXT_PUBLIC_*` value (they are inlined at startup).

## 4. Smoke checklist (do this before merging)

### In the browser

1. http://localhost:3000 loads the Table & Clay storefront with the
   seeded products. Search for e.g. `porcelain`; filter by a category
   chip; open a product and pick a piece-count variant.
2. Add to cart, change the quantity in the cart drawer, refresh the
   page — the cart is still there (server cart cookie).
3. Check out with Cash on Delivery: first/last name, phone, address
   line 1, city, country Pakistan. You must get a real order number
   (`ORD-…`). If the store required an advance payment, checkout asks
   for the transfer method + reference first.
4. Go to http://localhost:3000/admin and log in with
   `DEFAULT_USER_EMAIL` / `DEFAULT_USER_PASSWORD`. Pick the
   `table-and-clay` store, open Orders, open the order you just placed
   and move it to `CONFIRMED`.
5. In Products, create a product (with one variant), then open it,
   adjust its stock, and confirm it appears on the storefront.

### With curl (optional, same checks without a browser)

```bash
API=http://localhost:4000

# Store + products + categories
curl -s $API/storefront/table-and-clay | head -c 400; echo
curl -s "$API/storefront/table-and-clay/products?limit=3&search=porcelain"
curl -s "$API/storefront/table-and-clay/categories"

# Cart (cookie jar keeps the guest-cart cookie)
curl -s -c /tmp/cart.jar -b /tmp/cart.jar \
  -H 'Content-Type: application/json' \
  -d '{"productVariantId":"<VARIANT_ID_FROM_PRODUCTS>","quantity":1}' \
  $API/storefront/table-and-clay/cart
curl -s -b /tmp/cart.jar $API/storefront/table-and-clay/cart

# COD checkout (items come from the server cart, not the body)
curl -s -b /tmp/cart.jar -H 'Content-Type: application/json' -d '{
  "firstName": "Test", "lastName": "Buyer", "phone": "03001234567",
  "shippingAddress": {"addressLine1": "1 Test Street", "city": "Lahore", "country": "PK"},
  "paymentMethod": "COD", "checkoutKey": "smoke-test-0001"
}' $API/storefront/table-and-clay/checkout

# Admin login + identity (cookies hold the session; no token is returned)
curl -s -c /tmp/admin.jar -H 'Content-Type: application/json' \
  -d '{"email":"<DEFAULT_USER_EMAIL>","password":"<DEFAULT_USER_PASSWORD>"}' \
  $API/auth/login
curl -s -b /tmp/admin.jar $API/auth/me
```

Replace `<…>` placeholders with real values. Do not paste real
passwords into shared logs.

## Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Storefront shows an error / "could not load products" | Backend not running, wrong `NEXT_PUBLIC_API_URL`, or the store slug was never seeded. Check `npm run start:dev` output and re-run `npm run seed:crockery`. |
| Cart/checkout/admin calls fail in the browser but curl works | `CORS_ORIGINS` in the backend `.env` does not list `http://localhost:3000` exactly. Fix it and restart the backend. |
| Admin login says "not signed in" right after logging in | Cookies are blocked (third-party/cross-site context) or the backend origin differs. Use `http://localhost:3000` + `http://localhost:4000` as documented; do not mix `127.0.0.1` and `localhost`. |
| `P1001` / connection refused from Prisma | Postgres is not up: `docker compose up -d`, then check `docker compose ps`. |
| Seed says the store already exists | `seed:crockery` is idempotent and skips. To re-seed from scratch, delete the `table-and-clay` store's data in the database first. |
| `npx prisma generate` fails with a network error | Prisma downloads its engines on first run. Retry with network access; the build (`npm run build`) also runs `prisma generate` for you. |
| Prices look "double discounted" | Backend `price` is the base price and `discount` is a % off it. Never seed `price` = sale price *and* a discount. The crockery seed stores base prices. |

## Known mismatches (not hidden — still open)

- **Shipping/fees:** the frontend cart displays fragile delivery
  (Rs 350, free over Rs 15,000) and gift packaging (Rs 499) as sample
  rules. The backend checkout charges `shippingAmount` 0. Backend
  totals are authoritative; agree the real delivery charges with the
  client before presenting.
- **Product details:** the backend has no rating, set-contents or
  care-instructions fields, and no per-product material field (material
  comes from a variant `Material` attribute when present). The demo
  storefront's richer detail text is sample content.
- **Images:** product images are URLs only. There is no file-upload
  flow in the admin panel; add image URLs per product.
- **Advance payment / pre-booking:** only active when the store's
  settings set them (admin → Settings). Checkout then requires the
  transfer method + reference, reviewed in admin → Orders.
- **Contact/WhatsApp/branding:** not editable through the store
  settings endpoint — they come from the seeded store data. Change
  them in the seed / store data, not in the admin Settings page.
- **No wholesale, no customer order tracking:** deliberately not
  included, per the demo requirements. The admin Orders list is for
  the owner only.
- **Stock:** variant `stock` is the recorded stock; live inventory
  quantity comes from the inventory ledger. Adjust stock from the
  product page in the admin panel — variant edit has no stock field
  on purpose.

## Useful commands

```bash
# Backend
cd crockery-backend
npm run typecheck && npm test && npm run build   # same as: npm run verify
npm run lint:check
npx prisma studio                                # inspect the DB in a browser

# Frontend
cd crockery-web
npm run build

# Stop Postgres (keeps data)
docker compose down
```
