import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  CreateAttributeDto,
  CreateAttributeValueDto,
  GetAttributesQueryDto,
  UpdateAttributeDto,
  UpdateAttributeValueDto,
} from './dto';

@Injectable()
export class AttributeService {
  constructor(private readonly prisma: PrismaService) {}

  async create(storeId: string, dto: CreateAttributeDto) {
    try {
      const attribute = await this.prisma.attribute.create({
        data: { storeId, name: dto.name, slug: dto.slug },
      });

      return { message: 'Attribute created successfully', data: attribute };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async findAll(storeId: string, query: GetAttributesQueryDto) {
    const { page = 1, limit = 10, search } = query;
    const skip = (page - 1) * limit;

    const where: any = { storeId };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [attributes, total] = await Promise.all([
      this.prisma.attribute.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: { values: { orderBy: { sortOrder: 'asc' } } },
      }),
      this.prisma.attribute.count({ where }),
    ]);

    return {
      message: 'Attributes retrieved successfully',
      data: attributes,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(storeId: string, attributeId: string) {
    const attribute = await this.findStoreAttributeOrThrow(storeId, attributeId, {
      values: { orderBy: { sortOrder: 'asc' } },
    });

    return { message: 'Attribute retrieved successfully', data: attribute };
  }

  async update(storeId: string, attributeId: string, dto: UpdateAttributeDto) {
    await this.findStoreAttributeOrThrow(storeId, attributeId);

    try {
      const updated = await this.prisma.attribute.update({
        where: { id: attributeId },
        data: { name: dto.name, slug: dto.slug },
      });

      return { message: 'Attribute updated successfully', data: updated };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async remove(storeId: string, attributeId: string) {
    await this.findStoreAttributeOrThrow(storeId, attributeId);

    const usedValueCount = await this.prisma.attributeValue.count({
      where: { attributeId, variants: { some: {} } },
    });

    if (usedValueCount > 0) {
      throw new ConflictException(
        'Cannot delete an attribute while one or more of its values are assigned to product variants',
      );
    }

    // Safe: no value of this attribute is referenced by any variant, so
    // cascading the (unused) values along with the attribute is safe.
    await this.prisma.attribute.delete({ where: { id: attributeId } });

    return { message: 'Attribute deleted successfully' };
  }

  // ---------------------------------------------------------------------
  // Attribute values
  // ---------------------------------------------------------------------

  async addValue(storeId: string, attributeId: string, dto: CreateAttributeValueDto) {
    await this.findStoreAttributeOrThrow(storeId, attributeId);

    try {
      const value = await this.prisma.attributeValue.create({
        data: {
          attributeId,
          value: dto.value,
          slug: dto.slug,
          sortOrder: dto.sortOrder ?? 0,
        },
      });

      return { message: 'Attribute value created successfully', data: value };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async updateValue(
    storeId: string,
    attributeId: string,
    valueId: string,
    dto: UpdateAttributeValueDto,
  ) {
    await this.findStoreAttributeOrThrow(storeId, attributeId);
    await this.findAttributeValueOrThrow(attributeId, valueId);

    try {
      const updated = await this.prisma.attributeValue.update({
        where: { id: valueId },
        data: { value: dto.value, slug: dto.slug, sortOrder: dto.sortOrder },
      });

      return { message: 'Attribute value updated successfully', data: updated };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async removeValue(storeId: string, attributeId: string, valueId: string) {
    await this.findStoreAttributeOrThrow(storeId, attributeId);
    await this.findAttributeValueOrThrow(attributeId, valueId);

    const usageCount = await this.prisma.productVariantAttribute.count({
      where: { attributeValueId: valueId },
    });

    if (usageCount > 0) {
      throw new ConflictException(
        'Cannot delete an attribute value that is assigned to a product variant',
      );
    }

    await this.prisma.attributeValue.delete({ where: { id: valueId } });

    return { message: 'Attribute value deleted successfully' };
  }

  // ---------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------

  private async findStoreAttributeOrThrow(
    storeId: string,
    attributeId: string,
    include?: Prisma.AttributeInclude,
  ) {
    const attribute = await this.prisma.attribute.findFirst({
      where: { id: attributeId, storeId },
      include,
    });

    if (!attribute) {
      throw new NotFoundException('Attribute not found');
    }

    return attribute;
  }

  private async findAttributeValueOrThrow(attributeId: string, valueId: string) {
    const value = await this.prisma.attributeValue.findFirst({
      where: { id: valueId, attributeId },
    });

    if (!value) {
      throw new NotFoundException('Attribute value not found');
    }

    return value;
  }

  private handlePrismaError(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'An attribute or value with this name/slug already exists in this scope',
      );
    }
    throw error;
  }
}
