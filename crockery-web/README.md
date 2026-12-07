# Irfan Crockery — Crockery Storefront (Next.js)

Storefront for a crockery client, connected to the real NestJS backend
in `crockery-backend`. Light theme, no wholesale section, no
order-tracking section, no "Shop by category" tiles. Collection
filtering, product variants, server cart, wishlist, COD checkout and
an owner admin area (`/admin`) are included.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. The backend must be running first — see
`RUNBOOK.md` at the repo root for the full ordered setup (Postgres,
migrations, seeding, backend on :4000).

Build for production:

```bash
npm run build
npm start
```

> Full local run (backend + Postgres + seed + admin): see `../RUNBOOK.md`.

## Connect the backend

Copy `.env.example` to `.env.local` (and restart `npm run dev`):

```bash
NEXT_PUBLIC_API_URL=http://localhost:4000
NEXT_PUBLIC_STORE_SLUG=irfan-crockery
NEXT_PUBLIC_WHATSAPP_NUMBER=923001234567
```

There is NO `/api` prefix and the backend defaults to port 4000.
`NEXT_PUBLIC_STORE_SLUG` is the canonical slug seeded by
`npm run seed:crockery` in the backend.

Real endpoints used (see `lib/api.js` for the verified list):

- `GET /storefront/:storeSlug` — store identity/settings
- `GET /storefront/:storeSlug/categories`
- `GET /storefront/:storeSlug/products?page&limit&search&categorySlug`
- `GET /storefront/:storeSlug/cart` and `POST/PATCH/DELETE`
  `/storefront/:storeSlug/cart/items[/:itemId]` — server-side guest
  cart in an httpOnly cookie; every fetch uses `credentials:'include'`
  and the backend must list `http://localhost:3000` in `CORS_ORIGINS`
- `POST /storefront/:storeSlug/checkout` — COD only, `CheckoutDto`
  fields only (items come from the server cart, not the body)

If `NEXT_PUBLIC_API_URL` is unset, the app runs in labelled offline
demo mode with the sample catalogue in `lib/products.js` and places
no orders. In live mode a failed fetch shows an error state — sample
products are never shown as if live.

## Structure

```
app/
  layout.js      Metadata + global CSS
  page.js        Storefront: header, hero, collection, cart, checkout
  globals.css    Light theme, padding/alignment, animations
  admin/         Owner admin (login, dashboard, products, categories,
                 orders, settings) — added in feat/admin-panel
components/
  ProductCard.js   Equal-height card, per-piece price, quick add
  ProductModal.js  Variant (size + colour) selection, stock warning
  CartDrawer.js    Server-cart quantities, gift/fragile display fees
  OwnerView.js     Legacy sample owner view (not rendered on the
                   storefront; the live dashboard is /admin)
lib/
  products.js    Sample catalogue — offline demo only
  api.js         Real storefront API client + mapping + demo mode
```

## Notes

- Brand name, prices and the WhatsApp number are sample data.
  Replace them with the client's real details.
- Fragile delivery Rs 350 (free over Rs 15,000) and gift packaging
  Rs 499 are display-only in the frontend cart. The backend charges
  `shippingAmount` 0 at checkout, so backend totals are authoritative.
  Do not treat the frontend display total as the charged total.
- The backend has no product-level material/rating/contents/care
  fields and no Material attribute is seeded, so the material filter
  only appears when live products actually carry a Material attribute.
  Colour is per variant, not per product.
- Animations respect `prefers-reduced-motion`.
