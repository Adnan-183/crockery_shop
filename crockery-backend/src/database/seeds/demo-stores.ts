/**
 * Seeds demo stores (settings, categories, products, variants, inventory,
 * media) for client demos. Idempotent: a store whose slug already exists is
 * skipped entirely, so re-running never duplicates data.
 *
 *   DEMO_OWNER_EMAILS=owner@example.com,other@example.com \
 *     npx tsx src/database/seeds/demo-stores.ts
 *
 * Each listed user (must already exist) becomes an OWNER member of every
 * demo store, mirroring how StoreService.create provisions a store.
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

interface DemoStore {
  name: string;
  slug: string;
  description: string;
  settings: {
    contactEmail: string;
    contactPhone: string;
    whatsapp: string;
    address: string;
    instagramUrl?: string;
    facebookUrl?: string;
    metaTitle: string;
    metaDescription: string;
  };
  categories: SeedCategory[];
  products: SeedProduct[];
}

const DEMO_STORES: DemoStore[] = [
  {
    name: 'Urban Threads',
    slug: 'urban-threads',
    description:
      'Everyday fashion for men and women. Premium basics, denim and accessories delivered across Pakistan.',
    settings: {
      contactEmail: 'hello@urbanthreads.pk',
      contactPhone: '+92 300 1234567',
      whatsapp: '+92 300 1234567',
      address: 'MM Alam Road, Gulberg III, Lahore',
      instagramUrl: 'https://instagram.com/urbanthreads',
      metaTitle: 'Urban Threads | Everyday Fashion',
      metaDescription: 'Premium basics, denim and accessories.',
    },
    categories: [
      { name: 'Men', slug: 'men', description: 'Tees, hoodies and denim', imageUrl: img('1556821840-3a63f95609a7') },
      { name: 'Women', slug: 'women', description: 'Dresses and everyday wear', imageUrl: img('1595777457583-95e059d581b8') },
      { name: 'Accessories', slug: 'accessories', description: 'Bags, shoes and more', imageUrl: img('1584917865442-de89df76afd3') },
    ],
    products: [
      {
        name: 'Classic White Tee',
        slug: 'classic-white-tee',
        category: 'men',
        description: '100% combed cotton crew-neck tee with a relaxed fit. Soft, breathable and built for daily wear.',
        image: img('1521572163474-6864f9cf17ab'),
        variants: [
          { size: 'S', price: 1499, stock: 40 },
          { size: 'M', price: 1499, stock: 60 },
          { size: 'L', price: 1499, stock: 50 },
        ],
      },
      {
        name: 'Pullover Hoodie',
        slug: 'pullover-hoodie',
        category: 'men',
        description: 'Heavyweight fleece hoodie with a kangaroo pocket and ribbed cuffs. Perfect for winter evenings.',
        image: img('1556821840-3a63f95609a7'),
        variants: [
          { size: 'M', price: 3999, discount: 15, stock: 25 },
          { size: 'L', price: 3999, discount: 15, stock: 30 },
          { size: 'XL', price: 3999, discount: 15, stock: 20 },
        ],
      },
      {
        name: 'Slim Fit Denim',
        slug: 'slim-fit-denim',
        category: 'men',
        description: 'Stretch denim jeans with a modern slim fit and classic five-pocket styling.',
        image: img('1542272604-787c3835535d'),
        variants: [
          { size: '30', price: 4499, stock: 15 },
          { size: '32', price: 4499, stock: 25 },
          { size: '34', price: 4499, stock: 18 },
        ],
      },
      {
        name: 'Summer Floral Dress',
        slug: 'summer-floral-dress',
        category: 'women',
        description: 'Lightweight floral midi dress in breathable fabric, ideal for summer days.',
        image: img('1595777457583-95e059d581b8'),
        variants: [
          { size: 'S', price: 5499, discount: 10, stock: 12 },
          { size: 'M', price: 5499, discount: 10, stock: 20 },
          { size: 'L', price: 5499, discount: 10, stock: 10 },
        ],
      },
      {
        name: 'Leather Tote Bag',
        slug: 'leather-tote-bag',
        category: 'accessories',
        description: 'Spacious genuine-leather tote with an inner zip pocket. Fits a 14" laptop.',
        image: img('1584917865442-de89df76afd3'),
        variants: [{ size: 'Standard', color: 'Red', price: 6999, stock: 14 }],
      },
      {
        name: 'Running Sneakers',
        slug: 'running-sneakers',
        category: 'accessories',
        description: 'Cushioned everyday sneakers with a breathable mesh upper and grippy outsole.',
        image: img('1542291026-7eec264c27ff'),
        variants: [
          { size: '41', color: 'Red', price: 8999, stock: 10 },
          { size: '42', color: 'Red', price: 8999, stock: 12 },
          { size: '43', color: 'Red', price: 8999, stock: 8 },
        ],
      },
      {
        name: 'Polarized Sunglasses',
        slug: 'polarized-sunglasses',
        category: 'accessories',
        description: 'UV400 polarized lenses in a lightweight frame. Comes with a protective case.',
        image: img('1572635196237-14b3f281503f'),
        variants: [{ size: 'Standard', price: 3499, discount: 20, stock: 30 }],
      },
    ],
  },
  {
    name: 'Tech Haven',
    slug: 'tech-haven',
    description:
      'Genuine gadgets with official warranty: audio, wearables, cameras and computing gear.',
    settings: {
      contactEmail: 'support@techhaven.pk',
      contactPhone: '+92 321 7654321',
      whatsapp: '+92 321 7654321',
      address: 'Hafeez Centre, Gulberg, Lahore',
      facebookUrl: 'https://facebook.com/techhaven',
      metaTitle: 'Tech Haven | Genuine Gadgets',
      metaDescription: 'Audio, wearables, cameras and computing gear.',
    },
    categories: [
      { name: 'Audio', slug: 'audio', description: 'Headphones and sound', imageUrl: img('1505740420928-5e560c06d30e') },
      { name: 'Wearables & Cameras', slug: 'wearables-cameras', description: 'Watches and cameras', imageUrl: img('1526170375885-4d8ecf77b99f') },
      { name: 'Computing', slug: 'computing', description: 'Laptops, phones and peripherals', imageUrl: img('1496181133206-80ce9b88a853') },
    ],
    products: [
      {
        name: 'Wireless Headphones',
        slug: 'wireless-headphones',
        category: 'audio',
        description: 'Over-ear Bluetooth headphones with active noise cancellation and 30-hour battery life.',
        image: img('1505740420928-5e560c06d30e'),
        variants: [
          { size: 'Standard', color: 'Black', price: 12999, discount: 10, stock: 20 },
          { size: 'Standard', color: 'White', price: 12999, discount: 10, stock: 15 },
        ],
      },
      {
        name: 'Smart Watch',
        slug: 'smart-watch',
        category: 'wearables-cameras',
        description: 'Fitness and health tracking, heart-rate monitor, notifications and up to 7 days battery. Water resistant.',
        image: img('1523275335684-37898b6baf30'),
        variants: [{ size: '40mm', price: 9999, stock: 18 }],
      },
      {
        name: 'Instant Camera',
        slug: 'instant-camera',
        category: 'wearables-cameras',
        description: 'Retro instant camera that prints credit-card-sized photos in seconds.',
        image: img('1526170375885-4d8ecf77b99f'),
        variants: [{ size: 'Standard', price: 18999, stock: 9 }],
      },
      {
        name: 'Smartphone X',
        slug: 'smartphone-x',
        category: 'computing',
        description: '6.5" AMOLED display, triple camera and all-day battery. PTA approved.',
        image: img('1511707171634-5f897ff02aa9'),
        variants: [
          { size: '128GB', price: 89999, stock: 10 },
          { size: '256GB', price: 99999, stock: 6 },
        ],
      },
      {
        name: 'Mechanical Keyboard',
        slug: 'mechanical-keyboard',
        category: 'computing',
        description: 'Compact 75% mechanical keyboard with hot-swappable switches and RGB backlight.',
        image: img('1587829741301-dc798b83add3'),
        variants: [{ size: 'Standard', price: 14999, discount: 5, stock: 22 }],
      },
      {
        name: 'Ultrabook Laptop',
        slug: 'ultrabook-laptop',
        category: 'computing',
        description: '14" thin-and-light laptop, 16GB RAM, 512GB SSD, up to 12 hours battery.',
        image: img('1496181133206-80ce9b88a853'),
        variants: [{ size: '16GB / 512GB', price: 189999, stock: 5 }],
      },
    ],
  },
  {
    name: 'Chai & Crumbs',
    slug: 'chai-and-crumbs',
    description:
      'Fresh bakes, specialty coffee and premium teas, baked every morning in Islamabad.',
    settings: {
      contactEmail: 'orders@chaiandcrumbs.pk',
      contactPhone: '+92 333 5550101',
      whatsapp: '+92 333 5550101',
      address: 'F-7 Markaz, Islamabad',
      instagramUrl: 'https://instagram.com/chaiandcrumbs',
      metaTitle: 'Chai & Crumbs | Bakery & Coffee',
      metaDescription: 'Fresh bakes, specialty coffee and premium teas.',
    },
    categories: [
      { name: 'Bakery', slug: 'bakery', description: 'Baked fresh every morning', imageUrl: img('1555507036-ab1f4038808a') },
      { name: 'Coffee & Tea', slug: 'coffee-tea', description: 'Beans and loose-leaf teas', imageUrl: img('1509042239860-f550ce710b93') },
      { name: 'Pantry', slug: 'pantry', description: 'Honey and more', imageUrl: img('1587049352851-8d4e89133924') },
    ],
    products: [
      {
        name: 'Butter Croissant',
        slug: 'butter-croissant',
        category: 'bakery',
        description: 'Flaky, golden croissants made with pure butter and laminated by hand.',
        image: img('1555507036-ab1f4038808a'),
        variants: [
          { size: 'Single', price: 350, stock: 80 },
          { size: 'Box of 6', price: 1899, discount: 10, stock: 30 },
        ],
      },
      {
        name: 'Chocolate Fudge Cake',
        slug: 'chocolate-fudge-cake',
        category: 'bakery',
        description: 'Rich chocolate sponge layered with silky fudge frosting. Order a day ahead for custom messages.',
        image: img('1578985545062-69928b1d9587'),
        variants: [
          { size: '1 lb', price: 2499, stock: 12 },
          { size: '2 lb', price: 4499, stock: 8 },
        ],
      },
      {
        name: 'Chocolate Chip Cookies',
        slug: 'chocolate-chip-cookies',
        category: 'bakery',
        description: 'Chewy cookies loaded with Belgian chocolate chunks. Pack of 6.',
        image: img('1499636136210-6f4ee915583e'),
        variants: [{ size: 'Pack of 6', price: 899, stock: 50 }],
      },
      {
        name: 'Sourdough Loaf',
        slug: 'sourdough-loaf',
        category: 'bakery',
        description: 'Naturally leavened sourdough with a crisp crust and open crumb, fermented for 24 hours.',
        image: img('1509440159596-0249088772ff'),
        variants: [{ size: '800g', price: 799, stock: 25 }],
      },
      {
        name: 'Specialty Coffee Beans',
        slug: 'specialty-coffee-beans',
        category: 'coffee-tea',
        description: 'Medium-roast single-origin arabica with notes of chocolate and caramel.',
        image: img('1509042239860-f550ce710b93'),
        variants: [
          { size: '250g', price: 2499, stock: 35 },
          { size: '500g', price: 4499, discount: 5, stock: 20 },
        ],
      },
      {
        name: 'Premium Loose-Leaf Tea',
        slug: 'premium-loose-leaf-tea',
        category: 'coffee-tea',
        description: 'Hand-picked loose-leaf tea collection: jasmine green, chamomile and fresh mint. Slow-dried for full flavour.',
        image: img('1563822249548-9a72b6353cd1'),
        variants: [{ size: '100g', price: 1299, stock: 40 }],
      },
      {
        name: 'Pure Sidr Honey',
        slug: 'pure-sidr-honey',
        category: 'pantry',
        description: 'Raw, unprocessed Sidr honey sourced from the northern areas.',
        image: img('1587049352851-8d4e89133924'),
        variants: [
          { size: '500g', price: 1899, stock: 30 },
          { size: '1kg', price: 3499, stock: 15 },
        ],
      },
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

  for (const demo of DEMO_STORES) {
    if (await prisma.store.findUnique({ where: { slug: demo.slug } })) {
      console.log(`- ${demo.slug}: already exists, skipped`);
      continue;
    }

    await prisma.$transaction(
      async (tx) => {
        const store = await tx.store.create({
          data: {
            name: demo.name,
            slug: demo.slug,
            description: demo.description,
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
            ...demo.settings,
          },
        });

        const categoryIds = new Map<string, string>();
        for (const [i, c] of demo.categories.entries()) {
          const category = await tx.category.create({
            data: { ...c, storeId: store.id, sortOrder: i + 1 },
          });
          categoryIds.set(c.slug, category.id);
        }

        for (const p of demo.products) {
          await createSeedProduct(tx, store.id, categoryIds.get(p.category)!, p);
        }
      },
      { timeout: 60_000 },
    );

    const variantCount = demo.products.reduce((n, p) => n + p.variants.length, 0);
    console.log(
      `+ ${demo.slug}: ${demo.categories.length} categories, ${demo.products.length} products, ${variantCount} variants`,
    );
  }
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
