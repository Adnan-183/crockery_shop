import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { StoreService } from '../store/store.service';
import { CreateCategoryDto, GetCategoriesQueryDto, UpdateCategoryDto } from './dto';

const PUBLIC_CATEGORY_SELECT = {
  id: true,
  name: true,
  slug: true,
  description: true,
  imageUrl: true,
  parentId: true,
  sortOrder: true,
} as const;

interface PublicCategoryQuery {
  page?: number;
  limit?: number;
  search?: string;
  parentId?: string;
}

@Injectable()
export class CategoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeService: StoreService,
  ) {}

  async create(storeId: string, dto: CreateCategoryDto) {
    if (dto.parentId) {
      await this.assertParentBelongsToStore(storeId, dto.parentId);
    }

    try {
      const category = await this.prisma.category.create({
        data: {
          storeId,
          name: dto.name,
          slug: dto.slug,
          description: dto.description,
          imageUrl: dto.imageUrl,
          parentId: dto.parentId,
          isActive: dto.isActive ?? true,
          sortOrder: dto.sortOrder ?? 0,
        },
      });

      return { message: 'Category created successfully', data: category };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async findAll(storeId: string, query: GetCategoriesQueryDto) {
    const { page = 1, limit = 10, search, isActive, parentId } = query;
    const skip = (page - 1) * limit;

    const where: any = { storeId };
    if (isActive !== undefined) where.isActive = isActive;
    if (parentId !== undefined) where.parentId = parentId;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [categories, total] = await Promise.all([
      this.prisma.category.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        include: { _count: { select: { products: true, children: true } } },
      }),
      this.prisma.category.count({ where }),
    ]);

    return {
      message: 'Categories retrieved successfully',
      data: categories,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(storeId: string, categoryId: string) {
    const category = await this.findStoreCategoryOrThrow(storeId, categoryId, {
      children: true,
      _count: { select: { products: true } },
    });

    return { message: 'Category retrieved successfully', data: category };
  }

  async update(storeId: string, categoryId: string, dto: UpdateCategoryDto) {
    await this.findStoreCategoryOrThrow(storeId, categoryId);

    if (dto.parentId !== undefined) {
      if (dto.parentId === categoryId) {
        throw new ConflictException('A category cannot be its own parent');
      }
      if (dto.parentId !== null) {
        await this.assertParentBelongsToStore(storeId, dto.parentId);
        await this.assertNoCircularHierarchy(categoryId, dto.parentId);
      }
    }

    try {
      const updated = await this.prisma.category.update({
        where: { id: categoryId },
        data: {
          name: dto.name,
          slug: dto.slug,
          description: dto.description,
          imageUrl: dto.imageUrl,
          parentId: dto.parentId,
          isActive: dto.isActive,
          sortOrder: dto.sortOrder,
        },
      });

      return { message: 'Category updated successfully', data: updated };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async remove(storeId: string, categoryId: string) {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, storeId },
      include: { _count: { select: { products: true, children: true } } },
    });

    if (!category) {
      throw new NotFoundException('Category not found');
    }

    if (category._count.products > 0) {
      throw new ConflictException(
        'Cannot delete a category that still has products assigned to it',
      );
    }

    if (category._count.children > 0) {
      throw new ConflictException(
        'Cannot delete a category that still has child categories',
      );
    }

    await this.prisma.category.delete({ where: { id: categoryId } });

    return { message: 'Category deleted successfully' };
  }

  // ---------------------------------------------------------------------
  // Public storefront
  // ---------------------------------------------------------------------

  async findAllPublic(storeSlug: string, query: PublicCategoryQuery) {
    const store = await this.storeService.findActiveBySlug(storeSlug);
    const { page = 1, limit = 20, search, parentId } = query;
    const skip = (page - 1) * limit;

    const where: any = { storeId: store.id, isActive: true };
    if (parentId !== undefined) where.parentId = parentId;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [categories, total] = await Promise.all([
      this.prisma.category.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        select: PUBLIC_CATEGORY_SELECT,
      }),
      this.prisma.category.count({ where }),
    ]);

    return {
      message: 'Categories retrieved successfully',
      data: categories,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOnePublicBySlug(storeSlug: string, categorySlug: string) {
    const store = await this.storeService.findActiveBySlug(storeSlug);

    const category = await this.prisma.category.findFirst({
      where: { storeId: store.id, slug: categorySlug, isActive: true },
      select: PUBLIC_CATEGORY_SELECT,
    });

    if (!category) {
      throw new NotFoundException('Category not found');
    }

    return { message: 'Category retrieved successfully', data: category };
  }

  // ---------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------

  private async findStoreCategoryOrThrow(
    storeId: string,
    categoryId: string,
    include?: Prisma.CategoryInclude,
  ) {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, storeId },
      include,
    });

    if (!category) {
      throw new NotFoundException('Category not found');
    }

    return category;
  }

  private async assertParentBelongsToStore(storeId: string, parentId: string) {
    const parent = await this.prisma.category.findFirst({
      where: { id: parentId, storeId },
    });

    if (!parent) {
      throw new NotFoundException('Parent category not found in this store');
    }
  }

  private async assertNoCircularHierarchy(categoryId: string, newParentId: string) {
    const visited = new Set<string>();
    let currentId: string | null = newParentId;

    while (currentId) {
      if (currentId === categoryId) {
        throw new ConflictException(
          'This change would create a circular category hierarchy',
        );
      }
      if (visited.has(currentId)) break;
      visited.add(currentId);

      const current: { parentId: string | null } | null =
        await this.prisma.category.findUnique({
          where: { id: currentId },
          select: { parentId: true },
        });
      currentId = current?.parentId ?? null;
    }
  }

  private handlePrismaError(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'A category with this name or slug already exists in this store',
      );
    }
    throw error;
  }
}
