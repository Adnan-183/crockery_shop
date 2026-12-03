/**
 * Keeps the `basant-2027` store's catalogue in line with the Lahore Basant rules
 * (Punjab Regulation of Kite Flying Act/Rules 2025 and the Basant 2027 notices):
 *  - patang max 35" x 30", gudda max 40" x 34" (sizes stated on every kite);
 *  - cotton string only: no nylon, metal, glass, chemical or sharp manjha;
 *  - charkhi is banned, so none is sold;
 *  - flying only in Lahore district on 12-14 March 2027, adults (18+) only.
 *
 *   npx tsx src/database/seeds/basant-kites.ts      (or: npm run seed:basant)
 *
 * Converges on every run: categories are upserted by slug, listed products are
 * updated in place (ids, stock and cart references kept) or created, and any
 * other product/category in the store is retired (soft delete / inactive).
 */
import 'dotenv/config';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { img, syncSeedProduct, type SeedCategory, type SeedProduct } from './catalog';

const connectionString = `${process.env.DATABASE_URL}`;
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const STORE_SLUG = 'basant-2027';

/**
 * Public sales open 10 Feb 2027 (proposed Lahore DC notification); until then the store takes
 * pre-bookings, delivered and paid (COD) from this date. 10 Feb 00:00 in Lahore (UTC+5).
 */
const PREORDER_SHIPS_FROM = new Date('2027-02-09T19:00:00.000Z');

const STORE_DESCRIPTION =
  'Patang, gudda and cotton dor for Basant Lahore, 12–14 March 2027. Legal sizes, cotton string only, no charkhi. Delivery within Lahore.';

/** Appended to every product so the key rules travel with each listing. */
const RULES =
  '\n\nBasant rules: kite flying is allowed only in Lahore district on 12–14 March 2027, for adults (18+). Fly only from a rooftop with a boundary wall of at least 3.5 ft. Charkhi, nylon, metal and glass-coated string are banned.';

const CATEGORIES: SeedCategory[] = [
  { name: 'Kites', slug: 'kites', description: 'Patang and gudda within the legal size limits', imageUrl: img('1641792113723-667c35b6766b') },
  { name: 'Cotton Dor', slug: 'dor', description: 'Pure cotton string only, no coating of any kind', imageUrl: img('1572140857887-c4324122ff1e') },
  { name: 'Basant Bundles', slug: 'basant-bundles', description: 'Kites and cotton dor together for less', imageUrl: img('1641792113665-dfe333697d52') },
];

/** Slugs a product had before, so a rename updates it instead of creating a duplicate. */
const PREVIOUS_SLUGS: Record<string, string[]> = {
  'rooftop-basant-bundle': ['rooftop-family-bundle'],
};

const PRODUCTS: SeedProduct[] = [
  {
    name: 'Classic Paper Patang',
    slug: 'classic-paper-patang',
    category: 'kites',
    description: 'Light tissue-paper patang on a bamboo frame, 22" x 20" (within the 35" x 30" patang limit). Balanced for easy launch on light winds.' + RULES,
    image: img('1641792112150-2f21f790b58a'),
    variants: [
      { size: 'Single', price: 80, stock: 400 },
      { size: 'Pack of 10', price: 750, stock: 120 },
      { size: 'Pack of 25', price: 1800, discount: 10, stock: 60 },
    ],
  },
  {
    name: 'Tukkal Patang',
    slug: 'tukkal-patang',
    category: 'kites',
    description: 'Larger, sturdier patang, 32" x 28" (within the 35" x 30" patang limit), for stronger winds.' + RULES,
    image: img('1641792112180-998e4a9b9843'),
    variants: [
      { size: 'Single', price: 150, stock: 200 },
      { size: 'Pack of 5', price: 700, stock: 60 },
    ],
  },
  {
    name: 'Gudda with Tail',
    slug: 'gudda-with-tail',
    category: 'kites',
    description: 'Gudda with a paper tail for steady, stable flying. Both sizes are within the 40" x 34" gudda limit.' + RULES,
    image: img('1641792114141-f49b0bf9ab55'),
    variants: [
      { size: '34" x 30"', price: 250, stock: 80 },
      { size: '40" x 34"', price: 400, stock: 40 },
    ],
  },
  {
    name: 'Dil Patang',
    slug: 'dil-patang',
    category: 'kites',
    description: 'Patang with a bold heart design, 22" x 20". Decorative print only.' + RULES,
    image: img('1641792112158-0aaa3d75da32'),
    variants: [
      { size: 'Single', price: 120, discount: 10, stock: 150 },
      { size: 'Pack of 10', price: 1100, discount: 10, stock: 40 },
    ],
  },
  {
    name: 'Printed Patang Assorted',
    slug: 'printed-patang-assorted',
    category: 'kites',
    description: 'Pack of 10 patang, 22" x 20", in mixed decorative prints (no political or religious imagery). Pick a colour family.' + RULES,
    image: img('1641792113723-667c35b6766b'),
    variants: [
      { size: 'Pack of 10', color: 'Mixed', price: 900, stock: 80 },
      { size: 'Pack of 10', color: 'Red & Yellow', price: 900, stock: 50 },
      { size: 'Pack of 10', color: 'Green & Blue', price: 900, stock: 4 },
    ],
  },
  {
    name: 'White Heart Patang',
    slug: 'white-heart-patang',
    category: 'kites',
    description: 'White patang printed with coloured hearts, 22" x 20". Stands out against a blue sky.' + RULES,
    image: img('1641792113695-92056b1110a7'),
    variants: [
      { size: 'Single', price: 100, stock: 120 },
      { size: 'Pack of 10', price: 950, stock: 30 },
    ],
  },
  {
    name: 'Pure Cotton Dor',
    slug: 'plain-cotton-dor',
    category: 'dor',
    description: 'Soft, strong pure cotton kite string with no glass, metal, nylon or chemical coating, as the Basant rules require. Supplied wound on a card spool (no charkhi).' + RULES,
    image: img('1572140857887-c4324122ff1e'),
    variants: [
      { size: '500 m', price: 600, stock: 100 },
      { size: '1000 m', price: 1100, stock: 70 },
      { size: '2500 m', price: 2500, discount: 10, stock: 25 },
    ],
  },
  {
    name: 'Basant Starter Pack',
    slug: 'basant-starter-pack',
    category: 'basant-bundles',
    description: '10 classic paper patang (22" x 20") and 500 m pure cotton dor. Everything for a first rooftop flight.' + RULES,
    image: img('1571849291280-89f81a772893'),
    variants: [{ size: 'Standard', price: 1250, discount: 10, stock: 40 }],
  },
  {
    name: 'Rooftop Basant Bundle',
    slug: 'rooftop-basant-bundle',
    category: 'basant-bundles',
    description: '25 assorted patang, 2 gudda (34" x 30") and 2500 m pure cotton dor for a rooftop of adult flyers.' + RULES,
    image: img('1641792113665-dfe333697d52'),
    variants: [{ size: 'Standard', price: 4500, discount: 15, stock: 15 }],
  },
];

async function main() {
  const store = await prisma.store.findUnique({ where: { slug: STORE_SLUG } });
  if (!store) throw new Error(`Store '${STORE_SLUG}' not found`);

  await prisma.$transaction(
    async (tx) => {
      const meta = {
        metaTitle: 'Basant 2027 Lahore | Kites & Cotton Dor',
        metaDescription: STORE_DESCRIPTION,
        preorderShipsFrom: PREORDER_SHIPS_FROM,
      };
      await tx.store.update({ where: { id: store.id }, data: { description: STORE_DESCRIPTION } });
      await tx.storeSettings.upsert({
        where: { storeId: store.id },
        create: { storeId: store.id, currency: 'PKR', timezone: 'Asia/Karachi', ...meta },
        update: meta,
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
        counts[await syncSeedProduct(tx, store.id, categoryIds.get(p.category)!, p, PREVIOUS_SLUGS[p.slug])]++;
      }

      // Retire everything not in the compliant catalogue (e.g. charkhi). Soft delete keeps order history intact.
      const retiredProducts = await tx.product.updateMany({
        where: { storeId: store.id, isDeleted: false, slug: { notIn: PRODUCTS.map((p) => p.slug) } },
        data: { isDeleted: true },
      });
      const retiredCategories = await tx.category.updateMany({
        where: { storeId: store.id, isActive: true, slug: { notIn: CATEGORIES.map((c) => c.slug) } },
        data: { isActive: false },
      });

      console.log(
        `${STORE_SLUG}: ${CATEGORIES.length} categories; products ${counts.created} created, ${counts.updated} updated, ` +
          `${retiredProducts.count} retired; ${retiredCategories.count} categories retired`,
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
