import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  CreateCustomerDto,
  GetCustomersQueryDto,
  UpdateCustomerDto,
} from './dto';
import {
  ADDRESS_ORDER_BY,
  ADDRESS_SELECT,
  CUSTOMER_SELECT,
} from './customer.constants';
import { normalizeEmail, trimOrNull } from './customer.utils';

@Injectable()
export class CustomerService {
  constructor(private readonly prisma: PrismaService) {}

  async create(storeId: string, dto: CreateCustomerDto) {
    const data = {
      firstName: trimOrNull(dto.firstName) ?? null,
      lastName: trimOrNull(dto.lastName) ?? null,
      email: normalizeEmail(dto.email) ?? null,
      phone: trimOrNull(dto.phone) ?? null,
    };

    if (!data.firstName && !data.lastName && !data.email && !data.phone) {
      throw new BadRequestException(
        'Provide at least one of firstName, lastName, email or phone',
      );
    }

    try {
      const customer = await this.prisma.customer.create({
        data: { ...data, storeId },
        select: CUSTOMER_SELECT,
      });

      return { message: 'Customer created successfully', data: customer };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async findAll(storeId: string, query: GetCustomersQueryDto) {
    const { page = 1, limit = 10, search, isActive } = query;
    const skip = (page - 1) * limit;

    // storeId is always the first, non-optional condition.
    const where: Prisma.CustomerWhereInput = { storeId };
    if (isActive !== undefined) where.isActive = isActive;

    const terms = (search ?? '').split(/\s+/).filter(Boolean);
    if (terms.length > 0) {
      where.AND = terms.map((term) => ({
        OR: [
          { firstName: { contains: term, mode: 'insensitive' } },
          { lastName: { contains: term, mode: 'insensitive' } },
          { email: { contains: term, mode: 'insensitive' } },
          { phone: { contains: term } },
        ],
      }));
    }

    const [customers, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: { ...CUSTOMER_SELECT, _count: { select: { addresses: true } } },
      }),
      this.prisma.customer.count({ where }),
    ]);

    return {
      message: 'Customers retrieved successfully',
      data: customers.map(({ _count, ...customer }) => ({
        ...customer,
        addressCount: _count.addresses,
      })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(storeId: string, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, storeId },
      select: {
        ...CUSTOMER_SELECT,
        addresses: { select: ADDRESS_SELECT, orderBy: ADDRESS_ORDER_BY },
      },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    return { message: 'Customer retrieved successfully', data: customer };
  }

  async update(storeId: string, customerId: string, dto: UpdateCustomerDto) {
    const existing = await this.prisma.customer.findFirst({
      where: { id: customerId, storeId },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Customer not found');
    }

    try {
      const customer = await this.prisma.customer.update({
        where: { id: customerId },
        data: {
          firstName: trimOrNull(dto.firstName),
          lastName: trimOrNull(dto.lastName),
          email: normalizeEmail(dto.email),
          phone: trimOrNull(dto.phone),
          ...(dto.phone !== undefined ? { phoneNormalized: null } : {}),
          isActive: dto.isActive,
        },
        select: CUSTOMER_SELECT,
      });

      return { message: 'Customer updated successfully', data: customer };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  private handlePrismaError(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      const detail = JSON.stringify(error.meta ?? {});
      const field = detail.includes('email')
        ? 'email'
        : detail.includes('phone')
          ? 'phone'
          : 'email or phone';
      throw new ConflictException(
        `A customer with this ${field} already exists in this store`,
      );
    }
    throw error;
  }
}
