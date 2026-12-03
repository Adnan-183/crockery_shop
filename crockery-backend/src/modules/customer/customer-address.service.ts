import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { CreateCustomerAddressDto, UpdateCustomerAddressDto } from './dto';
import {
  ADDRESS_ORDER_BY,
  ADDRESS_PROMOTION_ORDER_BY,
  ADDRESS_SELECT,
} from './customer.constants';
import { trimOrNull } from './customer.utils';

@Injectable()
export class CustomerAddressService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(storeId: string, customerId: string) {
    await this.assertCustomerInStore(storeId, customerId);

    const addresses = await this.prisma.customerAddress.findMany({
      where: { customerId },
      select: ADDRESS_SELECT,
      orderBy: ADDRESS_ORDER_BY,
    });

    return { message: 'Customer addresses retrieved successfully', data: addresses };
  }

  /**
   * A customer's first address is always the default, even if `isDefault` is
   * omitted/false. Otherwise `isDefault: true` demotes the current default in
   * the same transaction.
   */
  async create(storeId: string, customerId: string, dto: CreateCustomerAddressDto) {
    const address = await this.prisma.$transaction(async (tx) => {
      await this.lockCustomerInStore(tx, storeId, customerId);

      const existingCount = await tx.customerAddress.count({ where: { customerId } });
      const makeDefault = existingCount === 0 || dto.isDefault === true;

      if (makeDefault) {
        await this.clearDefault(tx, customerId);
      }

      return tx.customerAddress.create({
        data: {
          customerId,
          label: trimOrNull(dto.label) ?? null,
          fullName: dto.fullName,
          phone: dto.phone,
          addressLine1: dto.addressLine1,
          addressLine2: trimOrNull(dto.addressLine2) ?? null,
          city: dto.city,
          stateProvince: trimOrNull(dto.stateProvince) ?? null,
          postalCode: trimOrNull(dto.postalCode) ?? null,
          country: dto.country,
          isDefault: makeDefault,
        },
        select: ADDRESS_SELECT,
      });
    });

    return { message: 'Customer address created successfully', data: address };
  }

  async update(
    storeId: string,
    customerId: string,
    addressId: string,
    dto: UpdateCustomerAddressDto,
  ) {
    const address = await this.prisma.$transaction(async (tx) => {
      await this.lockCustomerInStore(tx, storeId, customerId);
      const current = await this.findAddressOrThrow(tx, customerId, addressId);

      if (dto.isDefault === false && current.isDefault) {
        throw new BadRequestException(
          'A customer must keep a default address. Set another address as default instead.',
        );
      }

      const promote = dto.isDefault === true && !current.isDefault;
      if (promote) {
        await this.clearDefault(tx, customerId);
      }

      return tx.customerAddress.update({
        where: { id: addressId },
        data: {
          label: trimOrNull(dto.label),
          fullName: dto.fullName,
          phone: dto.phone,
          addressLine1: dto.addressLine1,
          addressLine2: trimOrNull(dto.addressLine2),
          city: dto.city,
          stateProvince: trimOrNull(dto.stateProvince),
          postalCode: trimOrNull(dto.postalCode),
          country: dto.country,
          ...(promote ? { isDefault: true } : {}),
        },
        select: ADDRESS_SELECT,
      });
    });

    return { message: 'Customer address updated successfully', data: address };
  }

  /**
   * Deleting the default promotes the oldest remaining address (createdAt, then id).
   * Safe for history: orders snapshot their shipping address rather than pointing here.
   */
  async remove(storeId: string, customerId: string, addressId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockCustomerInStore(tx, storeId, customerId);
      const current = await this.findAddressOrThrow(tx, customerId, addressId);

      await tx.customerAddress.delete({ where: { id: addressId } });

      if (current.isDefault) {
        const next = await tx.customerAddress.findFirst({
          where: { customerId },
          orderBy: ADDRESS_PROMOTION_ORDER_BY,
          select: { id: true },
        });
        if (next) {
          await tx.customerAddress.update({
            where: { id: next.id },
            data: { isDefault: true },
          });
        }
      }
    });

    return { message: 'Customer address deleted successfully' };
  }

  private async assertCustomerInStore(storeId: string, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, storeId },
      select: { id: true },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
  }

  /**
   * Row-locks the customer (scoped to the store) so concurrent address writes
   * for the same customer are serialized. This also establishes tenant
   * ownership: addresses have no storeId of their own, so every address
   * operation goes through this check first.
   */
  private async lockCustomerInStore(
    tx: Prisma.TransactionClient,
    storeId: string,
    customerId: string,
  ) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "customer"
      WHERE "id" = ${customerId} AND "storeId" = ${storeId}
      FOR UPDATE
    `;

    if (rows.length === 0) {
      throw new NotFoundException('Customer not found');
    }
  }

  private async findAddressOrThrow(
    tx: Prisma.TransactionClient,
    customerId: string,
    addressId: string,
  ) {
    const address = await tx.customerAddress.findFirst({
      where: { id: addressId, customerId },
    });

    if (!address) {
      throw new NotFoundException('Address not found');
    }

    return address;
  }

  private clearDefault(tx: Prisma.TransactionClient, customerId: string) {
    return tx.customerAddress.updateMany({
      where: { customerId, isDefault: true },
      data: { isDefault: false },
    });
  }
}
