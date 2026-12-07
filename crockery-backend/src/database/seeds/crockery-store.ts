/**
 * Seeds the ONE crockery demo store for the Irfan Crockery storefront.
 *
 *   DEMO_OWNER_EMAILS=owner@example.com \
 *     npm run seed:crockery
 *
 * Converges on every run, like basant-kites.ts:
 *  - no store yet: creates it, its settings, categories and products, and
 *    makes each listed user (must already exist — run `npm run seed` first)
 *    an OWNER member, mirroring how StoreService.create provisions a store;
 *  - store exists: categories are upserted by slug, listed products are
 *    updated in place (ids, stock and cart/order references kept) or
 *    created, and any other product/category in the store is retired
 *    (soft delete / inactive) so order history stays intact.
 *
 * CATALOGUE: the range, category structure and pricing style (round prices,
 * mostly 25% off) follow a typical Pakistani home-and-kitchen store. Names
 * and descriptions are our own, and every image is a free-licensed Unsplash
 * photo — no other store's photos or copy are used. Prices, stock and the
 * contact details are SAMPLE data: replace them with the client's real ones
 * before presenting to a real customer.
 *
 * Canonical store slug: 'irfan-crockery'. The frontend defaults to this
 * slug (NEXT_PUBLIC_STORE_SLUG). Do not rename it without updating the
 * frontend env var.
 *
 * NOTE on the seed shape: SeedProduct variants carry one `size` and one
 * optional `color` each. For sets, size is the piece count ('24 pcs') and
 * the storefront shows a per-piece price; any other size ('28 cm',
 * '750 ml') is shown as written. Additional colours need separate variants.
 * syncSeedProduct cannot add or remove variants on an existing product, so
 * keep a product's variant count unchanged once it is live.
 */
import 'dotenv/config';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, StoreRole } from '@prisma/client';
import { createSeedProduct, img, syncSeedProduct, type SeedCategory, type SeedProduct } from './catalog';

const connectionString = `${process.env.DATABASE_URL}`;
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const STORE_SLUG = 'irfan-crockery';
const STORE_DESCRIPTION =
  'Crockery for every home: tea sets, dinner sets, mugs, cookware, serveware, drinkware and cutlery, delivered across Pakistan.';

const CATEGORIES: SeedCategory[] = [
  { name: 'Tea Sets', slug: 'tea-sets', description: 'Teapots, cups and saucers in porcelain, bone china and ceramic', imageUrl: img('1592304502437-178c9adcf9ca') },
  { name: 'Dinner Sets', slug: 'dinner-sets', description: 'Complete dinner sets, from everyday melamine to fine porcelain', imageUrl: img('1631008788127-57317667a0d2') },
  { name: 'Mug Sets', slug: 'mug-sets', description: 'Ceramic and stoneware mug sets for chai and coffee', imageUrl: img('1563696629964-8c3ce077cf3e') },
  { name: 'Cookware', slug: 'cookware', description: 'Karahi, frying pans, daikhchi and stainless steel pots', imageUrl: img('1604414499020-f9ac575bc5ec') },
  { name: 'Serveware', slug: 'serveware', description: 'Bowls and serving plates for everyday meals and dawat', imageUrl: img('1510035618584-c442b241abe7') },
  { name: 'Drinkware', slug: 'drinkware', description: 'Glasses, pitchers and insulated bottles', imageUrl: img('1554140426-5e830b73a5e8') },
  { name: 'Cutlery & Knives', slug: 'cutlery', description: 'Stainless steel and gold-finish cutlery, kitchen knives', imageUrl: img('1678097338862-7f682d54a421') },
];

// Backend pricing model (IMPORTANT): a variant's `price` is the BASE
// (struck-through) price and `discount` is a percent off it; the backend
// charges price * (1 - discount/100) in the cart/checkout. Base prices are
// multiples of 100 with whole-number discounts, so every sale price is an
// exact rupee amount — the storefront never shows paise like
// "Rs 9,998.77". Keep that property when changing these values.
const PRODUCTS: SeedProduct[] = [
  // ── Tea Sets ──
  {
    name: 'Blue Floral Porcelain Tea Set',
    slug: 'blue-floral-tea-set',
    category: 'tea-sets',
    description: 'Teapot, cups, saucers, sugar pot and milk jug in white porcelain with a hand-drawn blue floral pattern.',
    image: img('1592304502437-178c9adcf9ca'),
    variants: [
      { size: '15 pcs', price: 24000, discount: 25, color: 'Blue / White', stock: 11 },
      { size: '21 pcs', price: 32000, discount: 25, color: 'Blue / White', stock: 11 },
    ],
  },
  {
    name: 'Charcoal Matte Tea Set with Teapot',
    slug: 'charcoal-tea-set',
    category: 'tea-sets',
    description: 'Matte charcoal ceramic teapot with six handleless cups and a serving tray. Modern, minimal and great for green tea or kahwa.',
    image: img('1470162656305-6f429ba817bf'),
    variants: [{ size: '8 pcs', price: 30000, discount: 25, color: 'Charcoal', stock: 6 }],
  },
  {
    name: 'Vintage Floral Bone China Tea Set',
    slug: 'vintage-floral-tea-set',
    category: 'tea-sets',
    description: 'Fine bone china with soft pink florals and a scalloped rim. Teapot, six cups and saucers, cake plates, sugar pot and milk jug.',
    image: img('1768254043707-001b33c01198'),
    variants: [{ size: '21 pcs', price: 42000, discount: 25, color: 'White / Pink', stock: 4 }],
  },
  {
    name: 'Rustic Ceramic Tea Set',
    slug: 'rustic-ceramic-tea-set',
    category: 'tea-sets',
    description: 'Hand-finished ceramic tea set with a warm, earthy glaze.',
    image: img('1532136868905-8094ef8ef5f2'),
    variants: [
      { size: '10 pcs', price: 9500, color: 'Speckled Cream', stock: 14 },
      { size: '17 pcs', price: 13500, color: 'Speckled Cream', stock: 14 },
    ],
  },
  {
    name: 'Porcelain Coffee Set',
    slug: 'porcelain-coffee-set',
    category: 'tea-sets',
    description: 'Coffee cups and saucers with a coffee pot, for six people.',
    image: img('1495474472287-4d71bcdd2085'),
    variants: [
      { size: '13 pcs', price: 11000, color: 'White', stock: 9 },
      { size: '19 pcs', price: 17000, discount: 15, color: 'White', stock: 9 },
    ],
  },
  // ── Dinner Sets ──
  {
    name: 'Royal Porcelain Dinner Set',
    slug: 'royal-porcelain-dinner-set',
    category: 'dinner-sets',
    description: 'Classic white porcelain set for everyday dining and guests. Chip-resistant glaze, dishwasher safe.',
    image: img('1631008788127-57317667a0d2'),
    variants: [
      { size: '24 pcs', price: 19000, stock: 8 },
      { size: '48 pcs', price: 33000, stock: 8 },
      { size: '72 pcs', price: 55000, discount: 16, stock: 8 },
      { size: '108 pcs', price: 65000, stock: 8 },
    ],
  },
  {
    name: 'Beaded Rim Porcelain Dinner Set',
    slug: 'beaded-rim-dinner-set',
    category: 'dinner-sets',
    description: 'White porcelain with a fine beaded rim. Elegant enough for dawat, sturdy enough for every day.',
    image: img('1782803519106-ee079a1cb137'),
    variants: [
      { size: '32 pcs', price: 40000, color: 'White', stock: 5 },
      { size: '48 pcs', price: 54000, color: 'White', stock: 5 },
      { size: '72 pcs', price: 85000, discount: 20, color: 'White', stock: 5 },
    ],
  },
  {
    name: 'Patterned Stoneware Dinner Set',
    slug: 'patterned-stoneware-dinner-set',
    category: 'dinner-sets',
    description: 'Mix-and-match stoneware plates and bowls with hand-painted rims in earthy tones.',
    image: img('1631008789162-950869f41805'),
    variants: [
      { size: '18 pcs', price: 28000, discount: 25, color: 'Earth Tones', stock: 7 },
      { size: '30 pcs', price: 44000, discount: 25, color: 'Earth Tones', stock: 7 },
    ],
  },
  {
    name: 'Everyday Melamine Dinner Set',
    slug: 'everyday-melamine-dinner-set',
    category: 'dinner-sets',
    description: 'Unbreakable everyday melamine set. Ideal for families and daily use.',
    image: img('1578749556568-bc2c40e68b61'),
    variants: [
      { size: '25 pcs', price: 9000, color: 'Blue', stock: 22 },
      { size: '48 pcs', price: 15000, color: 'Blue', stock: 22 },
      { size: '72 pcs', price: 26000, discount: 15, color: 'Blue', stock: 22 },
    ],
  },
  // ── Mug Sets ──
  {
    name: 'Speckled Stoneware Mug Set',
    slug: 'speckled-stoneware-mug-set',
    category: 'mug-sets',
    description: 'Cream stoneware mugs with a speckled glaze and a raw clay base. Holds 350 ml.',
    image: img('1536936812504-0e77dc3f0b40'),
    variants: [
      { size: '4 pcs', price: 4400, discount: 25, color: 'Speckled Cream', stock: 20 },
      { size: '6 pcs', price: 6400, discount: 25, color: 'Speckled Cream', stock: 20 },
    ],
  },
  {
    name: 'Hand-Painted Ceramic Mug Set',
    slug: 'hand-painted-mug-set',
    category: 'mug-sets',
    description: 'Six ceramic mugs, each with its own hand-painted pattern. A colourful set for chai time.',
    image: img('1563696629964-8c3ce077cf3e'),
    variants: [{ size: '6 pcs', price: 8400, discount: 25, color: 'Assorted', stock: 12 }],
  },
  {
    name: 'Earthy Glaze Mug Set',
    slug: 'earthy-glaze-mug-set',
    category: 'mug-sets',
    description: 'Reactive-glaze ceramic mugs in green, brown and blue. No two are exactly alike.',
    image: img('1544443830-22675fff7986'),
    variants: [
      { size: '4 pcs', price: 3600, discount: 25, color: 'Assorted', stock: 18 },
      { size: '6 pcs', price: 5200, discount: 25, color: 'Assorted', stock: 18 },
    ],
  },
  // ── Cookware ──
  {
    name: 'Granite Non-Stick Frying Pan',
    slug: 'granite-nonstick-frying-pan',
    category: 'cookware',
    description: 'Granite-coated non-stick frying pan with a wood-effect handle. Works on gas and induction.',
    image: img('1592156328697-079f6ee0cfa5'),
    variants: [
      { size: '24 cm', price: 4800, discount: 20, color: 'Grey', stock: 25 },
      { size: '28 cm', price: 5800, discount: 20, color: 'Grey', stock: 25 },
    ],
  },
  {
    name: 'Carbon Steel Wok / Karahi',
    slug: 'carbon-steel-wok-karahi',
    category: 'cookware',
    description: 'Deep carbon steel wok for karahi, stir-fries and high-heat cooking. Season once and it gets better with use.',
    image: img('1464500542410-1396074bf230'),
    variants: [
      { size: '30 cm', price: 5600, discount: 25, color: 'Black', stock: 15 },
      { size: '34 cm', price: 6800, discount: 25, color: 'Black', stock: 15 },
    ],
  },
  {
    name: 'Stainless Steel Cookware Set',
    slug: 'stainless-steel-cookware-set',
    category: 'cookware',
    description: 'Tri-ply stainless steel pots and saucepans with lids. Even heating, dishwasher safe.',
    image: img('1604414499020-f9ac575bc5ec'),
    variants: [
      { size: '6 pcs', price: 18000, discount: 25, color: 'Steel', stock: 8 },
      { size: '10 pcs', price: 26000, discount: 25, color: 'Steel', stock: 8 },
    ],
  },
  {
    name: 'Stainless Steel Daikhchi with Glass Lid',
    slug: 'stainless-steel-daikhchi',
    category: 'cookware',
    description: 'Heavy-base daikhchi with a tempered glass lid, for salan, rice and slow cooking.',
    image: img('1612156514704-478bcd8734a3'),
    variants: [
      { size: '3 L', price: 6000, color: 'Steel', stock: 14 },
      { size: '5 L', price: 7600, discount: 25, color: 'Steel', stock: 14 },
    ],
  },
  {
    name: 'Stainless Steel Saucepan with Lid',
    slug: 'stainless-steel-saucepan',
    category: 'cookware',
    description: 'Everyday saucepan for chai, milk and sauces. Fits gas and induction.',
    image: img('1693038603562-bb6191269ecc'),
    variants: [{ size: '18 cm', price: 3600, discount: 25, color: 'Steel', stock: 30 }],
  },
  // ── Serveware ──
  {
    name: 'Ceramic Serving Bowls',
    slug: 'ceramic-serving-bowls',
    category: 'serveware',
    description: 'Deep white serving bowls for salan, rice and salads.',
    image: img('1510035618584-c442b241abe7'),
    variants: [
      { size: '4 pcs', price: 6000, color: 'White', stock: 16 },
      { size: '6 pcs', price: 8500, color: 'White', stock: 16 },
    ],
  },
  {
    name: 'Blue Glaze Serving Plates',
    slug: 'blue-glaze-serving-plates',
    category: 'serveware',
    description: 'Stoneware serving and quarter plates in a reactive blue glaze. Each plate is slightly different.',
    image: img('1577576308052-4c4f724ce7cd'),
    variants: [
      { size: '4 pcs', price: 9600, discount: 25, color: 'Blue', stock: 12 },
      { size: '8 pcs', price: 16000, color: 'Blue', stock: 12 },
    ],
  },
  {
    name: 'Hand-Painted Dessert Bowls',
    slug: 'hand-painted-dessert-bowls',
    category: 'serveware',
    description: 'Small ceramic bowls with painted florals, for kheer, raita and desserts.',
    image: img('1778925971875-e36bcf9221c2'),
    variants: [{ size: '6 pcs', price: 4800, discount: 25, color: 'Cream', stock: 20 }],
  },
  // ── Drinkware ──
  {
    name: 'Ribbed Glass Tumblers',
    slug: 'ribbed-glass-tumblers',
    category: 'drinkware',
    description: 'Clear ribbed tumblers for water and juice. Packed fragile-safe.',
    image: img('1610821165540-80c084d50fd3'),
    variants: [
      { size: '6 pcs', price: 5000, color: 'Clear', stock: 30 },
      { size: '12 pcs', price: 10000, discount: 10, color: 'Clear', stock: 30 },
    ],
  },
  {
    name: 'Clear Drinking Glasses',
    slug: 'clear-drinking-glasses',
    category: 'drinkware',
    description: 'Simple, heavy-base everyday glasses that stack neatly.',
    image: img('1554140426-5e830b73a5e8'),
    variants: [
      { size: '6 pcs', price: 2800, color: 'Clear', stock: 40 },
      { size: '12 pcs', price: 5200, discount: 25, color: 'Clear', stock: 40 },
    ],
  },
  {
    name: 'Stemmed Glasses',
    slug: 'wine-glasses',
    category: 'drinkware',
    description: 'Elegant stemmed glasses for juice, mocktails and dinner parties.',
    image: img('1510812431401-41d2bd2722f3'),
    variants: [
      { size: '6 pcs', price: 6500, color: 'Clear', stock: 18 },
      { size: '12 pcs', price: 12000, color: 'Clear', stock: 18 },
    ],
  },
  {
    name: 'Glass Water Pitcher',
    slug: 'glass-water-pitcher',
    category: 'drinkware',
    description: 'Clear glass pitcher with a sturdy handle and a drip-free spout.',
    image: img('1620877138710-e086a5f24b46'),
    variants: [{ size: '1.5 L', price: 3200, discount: 25, color: 'Clear', stock: 24 }],
  },
  {
    name: 'Stainless Steel Water Bottle',
    slug: 'stainless-steel-water-bottle',
    category: 'drinkware',
    description: 'Double-wall vacuum insulated bottle. Keeps drinks cold for 24 hours and hot for 12.',
    image: img('1616170919057-5946e5f0c9f6'),
    variants: [{ size: '750 ml', price: 5600, discount: 25, color: 'Steel', stock: 26 }],
  },
  {
    name: 'Pastel Insulated Bottles — Set of 3',
    slug: 'pastel-insulated-bottles',
    category: 'drinkware',
    description: 'Three insulated steel bottles in peach, mint and lilac. One for everyone in the family.',
    image: img('1625708458528-802ec79b1ed8'),
    variants: [{ size: '3 pcs', price: 9600, discount: 25, color: 'Pastel Mix', stock: 10 }],
  },
  // ── Cutlery & Knives ──
  {
    name: 'Stainless Steel Cutlery Set',
    slug: 'stainless-steel-cutlery-set',
    category: 'cutlery',
    description: 'Mirror-polish cutlery for 6 people. Rust resistant.',
    image: img('1678097338862-7f682d54a421'),
    variants: [
      { size: '24 pcs', price: 8000, color: 'Silver', stock: 26 },
      { size: '48 pcs', price: 16000, discount: 12.5, color: 'Silver', stock: 26 },
    ],
  },
  {
    name: 'Gold Finish Cutlery Set',
    slug: 'gold-finish-cutlery-set',
    category: 'cutlery',
    description: 'Gold finish cutlery set for festive and wedding tables.',
    image: img('1552755626-e820b5d95031'),
    variants: [
      { size: '24 pcs', price: 13000, color: 'Gold', stock: 7 },
      { size: '48 pcs', price: 22000, color: 'Gold', stock: 7 },
    ],
  },
  {
    name: 'Stainless Steel Knife Block Set',
    slug: 'knife-block-set',
    category: 'cutlery',
    description: "Chef's, bread, carving, utility and paring knives with kitchen scissors in a wooden block.",
    image: img('1636412191749-53d84f5f3eb0'),
    variants: [{ size: '7 pcs', price: 10000, discount: 25, color: 'Steel', stock: 9 }],
  },
];

/** Products that were seeded under another slug: renamed in place so ids, carts and orders are kept. */
const PREVIOUS_SLUGS: Record<string, string[]> = {
  'blue-floral-tea-set': ['morning-tea-set'],
  'beaded-rim-dinner-set': ['gold-rim-bone-china-set'],
  'ribbed-glass-tumblers': ['crystal-drinking-glasses'],
  'blue-glaze-serving-plates': ['serving-platters-trays-set'],
};

const SETTINGS = {
  currency: 'PKR',
  timezone: 'Asia/Karachi',
  // SAMPLE contact details — replace with the client's real ones.
  contactEmail: 'hello@tableandclay.pk',
  contactPhone: '+92 300 1234567',
  whatsapp: '+92 300 1234567',
  address: 'Lahore, Pakistan',
  metaTitle: 'Irfan Crockery | Crockery & Kitchenware for Every Home',
  metaDescription: 'Tea sets, dinner sets, mugs, cookware, serveware, drinkware and cutlery.',
};

async function main() {
  const emails = (process.env.DEMO_OWNER_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (emails.length === 0) {
    throw new Error('Set DEMO_OWNER_EMAILS to one or more existing user emails.');
  }
  const owners = await prisma.user.findMany({ where: { email: { in: emails } } });
  const missing = emails.filter((e) => !owners.some((o) => o.email.toLowerCase() === e));
  if (missing.length > 0) {
    throw new Error(`Unknown user(s): ${missing.join(', ')}`);
  }

  await prisma.$transaction(
    async (tx) => {
      let store = await tx.store.findUnique({ where: { slug: STORE_SLUG } });
      const isNew = !store;
      if (!store) {
        store = await tx.store.create({
          data: { name: 'Irfan Crockery', slug: STORE_SLUG, description: STORE_DESCRIPTION, ownerId: owners[0].id },
        });
        await tx.storeUser.createMany({
          data: owners.map((o) => ({ storeId: store!.id, userId: o.id, storeRole: StoreRole.OWNER })),
        });
      } else {
        await tx.store.update({ where: { id: store.id }, data: { description: STORE_DESCRIPTION } });
      }
      const { currency, timezone, metaTitle, metaDescription } = SETTINGS;
      await tx.storeSettings.upsert({
        where: { storeId: store.id },
        create: { storeId: store.id, ...SETTINGS },
        // Contact details are left as the merchant has set them.
        update: { currency, timezone, metaTitle, metaDescription },
      });

      const categoryIds = new Map<string, string>();
      for (const [i, c] of CATEGORIES.entries()) {
        const existing = await tx.category.findFirst({ where: { storeId: store.id, slug: c.slug } });
        const data = { name: c.name, description: c.description, imageUrl: c.imageUrl, sortOrder: i + 1, isActive: true };
        const category = existing
          ? await tx.category.update({ where: { id: existing.id }, data })
          : await tx.category.create({ data: { ...data, slug: c.slug, storeId: store.id } });
        categoryIds.set(c.slug, category.id);
      }

      const counts = { created: 0, updated: 0 };
      for (const p of PRODUCTS) {
        const categoryId = categoryIds.get(p.category)!;
        if (isNew) {
          await createSeedProduct(tx, store.id, categoryId, p);
          counts.created++;
        } else {
          counts[await syncSeedProduct(tx, store.id, categoryId, p, PREVIOUS_SLUGS[p.slug])]++;
        }
      }

      // Retire anything no longer in the catalogue. Soft delete keeps order history intact.
      const retiredProducts = await tx.product.updateMany({
        where: { storeId: store.id, isDeleted: false, slug: { notIn: PRODUCTS.map((p) => p.slug) } },
        data: { isDeleted: true },
      });
      const retiredCategories = await tx.category.updateMany({
        where: { storeId: store.id, isActive: true, slug: { notIn: CATEGORIES.map((c) => c.slug) } },
        data: { isActive: false },
      });

      const variantCount = PRODUCTS.reduce((n, p) => n + p.variants.length, 0);
      console.log(
        `${isNew ? '+' : '~'} ${STORE_SLUG}: ${CATEGORIES.length} categories, ${PRODUCTS.length} products ` +
          `(${counts.created} created, ${counts.updated} updated, ${retiredProducts.count} retired), ` +
          `${variantCount} variants; ${retiredCategories.count} categories retired`,
      );
    },
    { timeout: 120_000 },
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
