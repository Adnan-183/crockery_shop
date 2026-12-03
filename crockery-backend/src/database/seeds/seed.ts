import 'dotenv/config';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';

const connectionString = `${process.env.DATABASE_URL}`;
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('🌱 Seeding...');

  const allPermissions = [
    'create_user',
    'read_user',
    'update_user',
    'delete_user',
    'create_product',
    'read_product',
    'update_product',
    'delete_product',
    'create_role',
    'read_role',
    'update_role',
    'delete_role',
    'create_order',
    'read_order',
    'update_order',
    'delete_order',
    'create_category',
    'read_category',
    'update_category',
    'delete_category'
  ];

  const userRolePermissions = [
    'read_product',
    'create_order',
    'read_order',
    'update_order',
    'delete_order'
  ];



  // 1. Permissions
 await Promise.all(
  allPermissions.map((name) =>
    prisma.permission.upsert({
      where: { name },
      update: {},
      create: { name },
    }),
  ),
);

  // 2. Roles
  const superAdmin = 'SuperAdmin';
  const user = 'user';

  await prisma.role.upsert({
    where: { name: superAdmin },
    update: {
      permissions: {
        connect: allPermissions.map((name) => ({ name })),
      },
    },
    create: {
      name: superAdmin,
      permissions: {
        connect: allPermissions.map((name) => ({ name })),
      },
    },
  });
  await prisma.role.upsert({
    where: { name: user },
    update: {
      permissions: {
        connect: userRolePermissions.map((name) => ({ name })),
      },
    },
    create: {
      name: user,
      permissions: {
        connect: userRolePermissions.map((name) => ({ name })),
      },
    },
  });
  
  // 3. Get role
  const role = await prisma.role.findUnique({
    where: { name: superAdmin },
  });

  if (!role) throw new Error('Role not found');

  // 4. Default user
  const hashedPassword = await bcrypt.hash(
    process.env.DEFAULT_USER_PASSWORD!,
    10,
  );

  await prisma.user.upsert({
    where: { email: process.env.DEFAULT_USER_EMAIL! },
    update: {},
    create: {
      email: process.env.DEFAULT_USER_EMAIL!,
      passwordHash: hashedPassword,
      roleId: role.id,
      isProfileCompleted: true,
      isVerified: true,
    },
  });

  console.log('✅ Data seeded successfully');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
