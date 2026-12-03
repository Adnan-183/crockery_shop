/**
 * Seeds the ONE crockery demo store for the Table & Clay storefront.
 * Idempotent: if a store with slug 'table-and-clay' already exists it is
 * skipped entirely, so re-running never duplicates data.
 *
 *   DEMO_OWNER_EMAILS=owner@example.com \
 *     npm run seed:crockery
 *
 * Each listed user (must already exist — run `npm run seed` first to create
 * the default user) becomes an OWNER member, mirroring how
 * StoreService.create provisions a store and how demo-stores.ts works.
 *
 * SAMPLE DATA: the contact details, prices and images below are the same
 * sample catalogue the demo storefront shipped with. Replace them with the
 * client's real details before presenting to a real customer.
 *
 * Canonical store slug: 'table-and-clay'. The frontend defaults to this
 * slug (NEXT_PUBLIC_STORE_SLUG). Do not rename it without updating the
 * frontend env var.
 *
 * NOTE on the seed shape: SeedProduct variants carry one `size` and one
 * optional `color` each. Size encodes the piece count (e.g. '72 pcs');
 * colour is the variant's single colour. The demo frontend let a customer
 * pick any product colour for any set size — the backend does not model
 * that cross-product, so each variant is seeded with the product's first
 * colour. Additional colours need separate variants (see RUNBOOK).
 */
import 'dotenv/config';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, StoreRole } from '@prisma/client';
import { createSeedProduct, img, type SeedCategory, type SeedProduct } from './catalog';

const connectionString = `${process.env.DATABASE_URL}`;
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const STORE_SLUG = 'table-and-clay';

const CATEGORIES: SeedCategory[] = [
  { name: 'Dinner Sets', slug: 'dinner-sets', description: 'Complete dinner sets, from everyday melamine to bone china', imageUrl: img('1610701596007-11502861dcfa') },
  { name: 'Tea Sets', slug: 'tea-sets', description: 'Teapots, cups and saucers in bone china, ceramic and porcelain', imageUrl: img('1544787219-7f47ccb76574') },
  { name: 'Glassware', slug: 'glassware', description: 'Crystal and glass tumblers and stemware', imageUrl: img('1514362545857-3bc16c4c7d1b') },
  { name: 'Cutlery', slug: 'cutlery', description: 'Stainless steel cutlery sets, plain and gold finish', imageUrl: img('1584735422189-b0b0c1a1b0e1') },
  { name: 'Serveware', slug: 'serveware', description: 'Bowls, platters and trays for serving', imageUrl: img('1519710164239-da123dc03ef4') },
];

// Backend pricing model (IMPORTANT): a variant's `price` is the BASE
// price and `discount` is a percent off it; the backend charges
// effective = price * (1 - discount/100) in the cart/checkout. The demo
// catalogue's `price` was the SELLING price and `oldPrice` the struck-
// through price, so discounted variants are seeded here with
// price = oldPrice (base) and discount = 100 * (1 - selling/base),
// rounded to 2dp (effective price lands within ~Rs 1 of the demo price).
// Variants without an oldPrice in the demo have no discount here.
const PRODUCTS: SeedProduct[] = [
  {
    name: 'Royal Porcelain Dinner Set',
    slug: 'royal-porcelain-dinner-set',
    category: 'dinner-sets',
    description: 'Classic white porcelain set for everyday dining and guests. Chip-resistant glaze, dishwasher safe.',
    image: img('1610701596007-11502861dcfa'),
    variants: [
      { size: '24 pcs', price: 18999, stock: 8 },
      { size: '48 pcs', price: 32999, stock: 8 },
      { size: '72 pcs', price: 54999, discount: 16.36, stock: 8 },
      { size: '108 pcs', price: 64999, stock: 8 },
    ],
  },
  {
    name: 'Gold Rim Bone China Set',
    slug: 'gold-rim-bone-china-set',
    category: 'dinner-sets',
    description: 'Fine bone china with a gold rim. Light, elegant and made for special occasions.',
    image: img('1610701596061-2ecf227e85b2'),
    variants: [
      { size: '32 pcs', price: 38999, color: 'White / Gold', stock: 5 },
      { size: '48 pcs', price: 52999, color: 'White / Gold', stock: 5 },
      { size: '72 pcs', price: 84999, discount: 11.76, color: 'White / Gold', stock: 5 },
    ],
  },
  {
    name: 'Everyday Melamine Dinner Set',
    slug: 'everyday-melamine-dinner-set',
    category: 'dinner-sets',
    description: 'Unbreakable everyday melamine set. Ideal for families and daily use.',
    image: img('1578749556568-bc2c40e68b61'),
    variants: [
      { size: '25 pcs', price: 8999, color: 'Blue Floral', stock: 22 },
      { size: '48 pcs', price: 14999, color: 'Blue Floral', stock: 22 },
      { size: '72 pcs', price: 25999, discount: 15.39, color: 'Blue Floral', stock: 22 },
    ],
  },
  {
    name: 'Morning Tea Set — 17 Piece',
    slug: 'morning-tea-set',
    category: 'tea-sets',
    description: 'Teapot, cups, saucers and sugar bowl in fine bone china.',
    image: img('1544787219-7f47ccb76574'),
    variants: [
      { size: '17 pcs', price: 12999, color: 'White', stock: 11 },
      { size: '24 pcs', price: 19999, discount: 15, color: 'White', stock: 11 },
    ],
  },
  {
    name: 'Rustic Ceramic Tea Set',
    slug: 'rustic-ceramic-tea-set',
    category: 'tea-sets',
    description: 'Hand-finished ceramic tea set with a warm, rustic glaze.',
    image: img('1567922045116-2a00fae2e7e1'),
    variants: [
      { size: '10 pcs', price: 9499, color: 'Speckled Cream', stock: 14 },
      { size: '17 pcs', price: 13499, color: 'Speckled Cream', stock: 14 },
    ],
  },
  {
    name: 'Porcelain Coffee Set',
    slug: 'porcelain-coffee-set',
    category: 'tea-sets',
    description: 'Espresso cups and saucers with a coffee pot for 6 people.',
    image: img('1495474472287-4d71bcdd2085'),
    variants: [
      { size: '13 pcs', price: 10999, color: 'White', stock: 9 },
      { size: '19 pcs', price: 16999, discount: 14.71, color: 'White', stock: 9 },
    ],
  },
  {
    name: 'Crystal Drinking Glasses — Set of 6',
    slug: 'crystal-drinking-glasses',
    category: 'glassware',
    description: 'Clear crystal glasses with a heavy base. Packed fragile-safe.',
    image: img('1514362545857-3bc16c4c7d1b'),
    variants: [
      { size: '6 pcs', price: 4999, color: 'Clear', stock: 30 },
      { size: '12 pcs', price: 9999, discount: 10, color: 'Clear', stock: 30 },
    ],
  },
  {
    name: 'Wine Glasses — Set of 6',
    slug: 'wine-glasses',
    category: 'glassware',
    description: 'Elegant stemmed glasses for dinner parties.',
    image: img('1510812431401-41d2bd2722f3'),
    variants: [
      { size: '6 pcs', price: 6499, color: 'Clear', stock: 18 },
      { size: '12 pcs', price: 11999, color: 'Clear', stock: 18 },
    ],
  },
  {
    name: 'Stainless Steel Cutlery Set',
    slug: 'stainless-steel-cutlery-set',
    category: 'cutlery',
    description: 'Mirror-polish cutlery for 6 people. Rust resistant.',
    image: img('1584735422189-b0b0c1a1b0e1'),
    variants: [
      { size: '24 pcs', price: 7999, color: 'Silver', stock: 26 },
      { size: '48 pcs', price: 15999, discount: 12.5, color: 'Silver', stock: 26 },
    ],
  },
  {
    name: 'Gold Finish Cutlery Set',
    slug: 'gold-finish-cutlery-set',
    category: 'cutlery',
    description: 'Gold finish cutlery set for festive and wedding tables.',
    image: img('1610701596007-11502861dcfa'),
    variants: [
      { size: '25 pcs', price: 12999, color: 'Gold', stock: 7 },
      { size: '48 pcs', price: 21999, color: 'Gold', stock: 7 },
    ],
  },
  {
    name: 'Ceramic Serving Bowls — Set of 4',
    slug: 'ceramic-serving-bowls',
    category: 'serveware',
    description: 'Deep serving bowls for salan, rice and salads.',
    image: img('1610701596061-2ecf227e85b2'),
    variants: [
      { size: '4 pcs', price: 5999, color: 'Cream', stock: 16 },
      { size: '6 pcs', price: 8499, color: 'Cream', stock: 16 },
    ],
  },
  {
    name: 'Serving Platters & Trays Set',
    slug: 'serving-platters-trays-set',
    category: 'serveware',
    description: 'Oval platters and a serving tray for guests and dawat.',
    image: img('1519710164239-da123dc03ef4'),
    variants: [
      { size: '5 pcs', price: 11999, discount: 16.67, color: 'White', stock: 12 },
      { size: '8 pcs', price: 14999, color: 'White', stock: 12 },
    ],
  },
];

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

  if (await prisma.store.findUnique({ where: { slug: STORE_SLUG } })) {
    console.log(`- ${STORE_SLUG}: already exists, skipped`);
    return;
  }

  await prisma.$transaction(
    async (tx) => {
      const store = await tx.store.create({
        data: {
          name: 'Table & Clay',
          slug: STORE_SLUG,
          description: 'Crockery for every home: dinner sets, tea sets, glassware, cutlery and serveware, delivered across Pakistan.',
          ownerId: owners[0].id,
        },
      });
      await tx.storeUser.createMany({
        data: owners.map((o) => ({
          storeId: store.id,
          userId: o.id,
          storeRole: StoreRole.OWNER,
        })),
      });
      await tx.storeSettings.create({
        data: {
          storeId: store.id,
          currency: 'PKR',
          timezone: 'Asia/Karachi',
          // SAMPLE contact details — replace with the client's real ones.
          contactEmail: 'hello@tableandclay.pk',
          contactPhone: '+92 300 1234567',
          whatsapp: '+92 300 1234567',
          address: 'Lahore, Pakistan',
          metaTitle: 'Table & Clay | Crockery for Every Home',
          metaDescription: 'Dinner sets, tea sets, glassware, cutlery and serveware.',
        },
      });

      const categoryIds = new Map<string, string>();
      for (const [i, c] of CATEGORIES.entries()) {
        const category = await tx.category.create({
          data: { ...c, storeId: store.id, sortOrder: i + 1 },
        });
        categoryIds.set(c.slug, category.id);
      }

      for (const p of PRODUCTS) {
        await createSeedProduct(tx, store.id, categoryIds.get(p.category)!, p);
      }
    },
    { timeout: 60_000 },
  );

  const variantCount = PRODUCTS.reduce((n, p) => n + p.variants.length, 0);
  console.log(
    `+ ${STORE_SLUG}: ${CATEGORIES.length} categories, ${PRODUCTS.length} products, ${variantCount} variants`,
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
