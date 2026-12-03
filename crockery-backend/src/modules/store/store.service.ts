import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { CreateStoreDto, GetStoresQueryDto, UpdateStoreDto } from './dto';
import { StoreRole } from '@prisma/client';

@Injectable()
export class StoreService {
  constructor(private readonly prisma: PrismaService) {}

  async create(createStoreDto: CreateStoreDto) {
    const { name, slug, description, ownerId } = createStoreDto;

    // 1. Validate owner user exists, only if one was actually supplied.
    // ownerId is optional: a Store can exist with no merchant OWNER yet —
    // that's assigned separately via POST /stores/:storeId/owner, which is
    // what keeps the Platform SuperAdmin from ever needing a StoreUser
    // membership just to create a Store.
    if (ownerId) {
      const ownerUser = await this.prisma.user.findUnique({
        where: { id: ownerId },
      });
      if (!ownerUser) {
        throw new NotFoundException(`Owner user with ID '${ownerId}' not found`);
      }
    }

    // 2. Validate slug uniqueness
    const existingStore = await this.prisma.store.findUnique({
      where: { slug },
    });
    if (existingStore) {
      throw new ConflictException(`Store with slug '${slug}' already exists`);
    }

    // 3-6. Create Store, StoreUser (OWNER) if an owner was given, and
    // StoreSettings in ONE Prisma transaction
    const newStore = await this.prisma.$transaction(async (tx) => {
      const store = await tx.store.create({
        data: {
          name,
          slug,
          description,
          ownerId: ownerId ?? null,
        },
      });

      if (ownerId) {
        await tx.storeUser.create({
          data: {
            storeId: store.id,
            userId: ownerId,
            storeRole: StoreRole.OWNER,
          },
        });
      }

      await tx.storeSettings.create({
        data: {
          storeId: store.id,
          currency: 'PKR',
          timezone: 'Asia/Karachi',
        },
      });

      return tx.store.findUnique({
        where: { id: store.id },
        include: {
          owner: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          },
          settings: true,
          users: {
            include: {
              user: {
                select: {
                  id: true,
                  email: true,
                  firstName: true,
                  lastName: true,
                },
              },
            },
          },
        },
      });
    });

    return {
      message: 'Store created successfully',
      data: newStore,
    };
  }

  async findAll(query: GetStoresQueryDto) {
    const { page = 1, limit = 10, search, isActive } = query;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (isActive !== undefined) {
      where.isActive = isActive;
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [stores, total] = await Promise.all([
      this.prisma.store.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          owner: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          },
          settings: true,
          _count: {
            select: { users: true },
          },
        },
      }),
      this.prisma.store.count({ where }),
    ]);

    return {
      message: 'Stores retrieved successfully',
      data: stores,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findActiveBySlug(slug: string) {
    const store = await this.prisma.store.findUnique({
      where: { slug },
      include: { settings: true },
    });

    if (!store || !store.isActive) {
      throw new NotFoundException('Store not found');
    }

    return store;
  }

  async findOne(id: string) {
    const store = await this.prisma.store.findUnique({
      where: { id },
      include: {
        owner: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
          },
        },
        settings: true,
        users: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
              },
            },
          },
        },
      },
    });

    if (!store) {
      throw new NotFoundException(`Store with ID '${id}' not found`);
    }

    return {
      message: 'Store retrieved successfully',
      data: store,
    };
  }

  async update(id: string, updateStoreDto: UpdateStoreDto) {
    const existingStore = await this.prisma.store.findUnique({
      where: { id },
    });

    if (!existingStore) {
      throw new NotFoundException(`Store with ID '${id}' not found`);
    }

    const { name, slug, description } = updateStoreDto;

    if (slug && slug !== existingStore.slug) {
      const slugCheck = await this.prisma.store.findUnique({
        where: { slug },
      });
      if (slugCheck) {
        throw new ConflictException(`Store with slug '${slug}' already exists`);
      }
    }

    const updatedStore = await this.prisma.store.update({
      where: { id },
      data: {
        name: name ?? existingStore.name,
        slug: slug ?? existingStore.slug,
        description:
          description !== undefined ? description : existingStore.description,
      },
      include: {
        owner: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
          },
        },
        settings: true,
      },
    });

    return {
      message: 'Store updated successfully',
      data: updatedStore,
    };
  }

  async activate(id: string) {
    const existingStore = await this.prisma.store.findUnique({
      where: { id },
    });

    if (!existingStore) {
      throw new NotFoundException(`Store with ID '${id}' not found`);
    }

    const activatedStore = await this.prisma.store.update({
      where: { id },
      data: { isActive: true },
    });

    return {
      message: 'Store activated successfully',
      data: activatedStore,
    };
  }

  async deactivate(id: string) {
    const existingStore = await this.prisma.store.findUnique({
      where: { id },
    });

    if (!existingStore) {
      throw new NotFoundException(`Store with ID '${id}' not found`);
    }

    const deactivatedStore = await this.prisma.store.update({
      where: { id },
      data: { isActive: false },
    });

    return {
      message: 'Store deactivated successfully',
      data: deactivatedStore,
    };
  }
}
