# Table & Clay — Crockery Storefront (Next.js)

Demo storefront for a crockery client. Light theme, no wholesale
section, no order-tracking section, no "Shop by category" tiles.
Collection filtering, product variants, cart, wishlist, COD checkout
and a sample owner view are included.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000

Build for production:

```bash
npm run build
npm start
```

## Connect your backend

> Full local run (backend + Postgres + seed + admin): see `../RUNBOOK.md`.

1. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_API_URL`,
   e.g. `NEXT_PUBLIC_API_URL=http://localhost:4000` (no `/api` suffix —
   the backend listens on port 4000 with no global prefix), plus
   `NEXT_PUBLIC_STORE_SLUG=table-and-clay`.
2. See `lib/api.js` for the expected endpoints:
   - `GET /products` → array of products in the shape in `lib/products.js`
   - `POST /orders` → `{ orderNumber }`
3. Until `NEXT_PUBLIC_API_URL` is set, the app uses the sample data
   in `lib/products.js` so it works standalone for the demo.

## Structure

```
app/
  layout.js      Metadata + global CSS
  page.js        Storefront: header, hero, collection, cart, checkout
  globals.css    Light theme, padding/alignment, animations
components/
  ProductCard.js   Equal-height card, per-piece price, quick add
  ProductModal.js  Variants, colours, set contents, stock warning
  CartDrawer.js    Quantities, gift packaging, fragile delivery
  OwnerView.js     Sample daily sales + low-stock alerts
lib/
  products.js    12 sample products, categories, materials
  api.js         Backend layer with sample-data fallback
```

## Notes

- Brand name, prices and the WhatsApp number are sample data.
  Replace them with the client's real details.
- Fragile delivery is Rs 350, free over Rs 15,000.
  Gift packaging is Rs 499. Change these in `components/CartDrawer.js`.
- Animations respect `prefers-reduced-motion`.
