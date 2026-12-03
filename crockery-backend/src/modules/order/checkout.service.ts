import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import {
  AdvancePaymentStatus,
  InventoryMovementType,
  OrderPaymentStatus,
  OrderStatus,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import {
  guestCartCookieName,
  guestCartCookieOptions,
  hashGuestCartToken,
  isPlausibleGuestCartToken,
  legacyGuestCartCookieOptions,
} from '../cart/guest-cart-cookie';
import {
  normalizeCheckoutPhone,
  normalizeEmail,
} from '../customer/customer.utils';
import { InventoryService } from '../inventory/inventory.service';
import { StoreService } from '../store/store.service';
import { CheckoutDto } from './dto';
import { activePreorderDate } from '../store/preorder';
import { activeAdvancePayment, advanceAmount } from '../store/advance-payment';

const CHECKOUT_CART_INCLUDE = {
  items: {
    orderBy: { createdAt: 'asc' },
    include: {
      productVariant: {
        include: {
          inventory: true,
          product: {
            include: {
              media: {
                orderBy: [
                  { isPrimary: 'desc' },
                  { sortOrder: 'asc' },
                  { createdAt: 'asc' },
                ],
                take: 1,
              },
            },
          },
          attributes: {
            include: {
              attributeValue: { include: { attribute: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.CartInclude;

const ORDER_CONFIRMATION_INCLUDE = {
  orderItems: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.OrderInclude;

type CheckoutCart = Prisma.CartGetPayload<{
  include: typeof CHECKOUT_CART_INCLUDE;
}>;
type CheckoutOrder = Prisma.OrderGetPayload<{
  include: typeof ORDER_CONFIRMATION_INCLUDE;
}>;
type Tx = Prisma.TransactionClient;

@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeService: StoreService,
    private readonly inventoryService: InventoryService,
  ) {}

  async checkout(
    storeSlug: string,
    cookies: Record<string, string> = {},
    dto: CheckoutDto,
  ) {
    const store = await this.storeService.findActiveBySlug(storeSlug);
    if (!store.settings) {
      throw new ConflictException('Store is not configured for checkout');
    }
    const currency = store.settings.currency;
    const preorderShipsFrom = activePreorderDate(store.settings);
    const advance = activeAdvancePayment(store.settings);

    const cookieName = guestCartCookieName(store.id);
    const rawToken = cookies[cookieName];
    if (!isPlausibleGuestCartToken(rawToken)) {
      throw new NotFoundException('Cart not found');
    }

    if (dto.paymentMethod !== PaymentMethod.COD) {
      throw new BadRequestException('Only cash on delivery is supported');
    }
    if (advance && !dto.advancePayment) {
      throw new BadRequestException('This store asks for an advance payment: add your transfer details');
    }
    if (!advance && dto.advancePayment) {
      throw new BadRequestException('This store does not take advance payments');
    }
    if (advance && !advance.accounts.some((a) => a.method === dto.advancePayment!.method)) {
      throw new BadRequestException('This store does not accept that payment method');
    }

    const normalized = this.normalizeIntent(dto);
    const guestCartTokenHash = hashGuestCartToken(rawToken);
    const payloadHash = this.hash(normalized);
    const existing = await this.findExistingOrder(store.id, dto.checkoutKey);
    if (existing) {
      return this.existingResult(
        existing,
        guestCartTokenHash,
        payloadHash,
        storeSlug,
        cookieName,
      );
    }

    try {
      const order = await this.prisma.$transaction(async (tx) => {
        const cart = await tx.cart.findFirst({
          where: { storeId: store.id, guestTokenHash: guestCartTokenHash },
          include: CHECKOUT_CART_INCLUDE,
        });
        if (!cart) throw new NotFoundException('Cart not found');
        if (cart.items.length === 0) {
          throw new BadRequestException('Cart is empty');
        }

        const snapshots = this.snapshotItems(cart, store.id);
        const checkoutFingerprint = this.hash({
          payload: normalized,
          items: snapshots
            .map((item) => ({
              productVariantId: item.productVariantId,
              quantity: item.quantity,
            }))
            .sort((a, b) =>
              a.productVariantId.localeCompare(b.productVariantId),
            ),
        });
        if (normalized.advancePayment) {
          const reused = await tx.order.findFirst({
            where: { storeId: store.id, advancePaymentReference: normalized.advancePayment.reference },
            select: { id: true },
          });
          if (reused) {
            throw new ConflictException('This transaction ID has already been used for another order');
          }
        }
        const customer = await this.resolveCustomer(tx, store.id, normalized);
        await this.resolveCustomerAddress(tx, customer.id, normalized);

        const subtotal = this.money(
          snapshots.reduce(
            (sum, item) => sum.plus(item.baseUnitPrice.mul(item.quantity)),
            new Prisma.Decimal(0),
          ),
        );
        const discountAmount = this.money(
          snapshots.reduce(
            (sum, item) => sum.plus(item.discountAmount.mul(item.quantity)),
            new Prisma.Decimal(0),
          ),
        );
        const shippingAmount = new Prisma.Decimal(0).toDecimalPlaces(2);
        const total = this.money(
          subtotal.minus(discountAmount).plus(shippingAmount),
        );

        const createdOrder = await tx.order.create({
          data: {
            storeId: store.id,
            customerId: customer.id,
            checkoutKey: dto.checkoutKey,
            checkoutPayloadHash: payloadHash,
            checkoutFingerprint,
            guestCartTokenHash,
            orderNumber: this.generateOrderNumber(),
            customerFirstName: normalized.firstName,
            customerLastName: normalized.lastName,
            customerEmail: normalized.email,
            customerPhone: normalized.phone,
            shippingAddressLine1: normalized.shippingAddress.addressLine1,
            shippingAddressLine2: normalized.shippingAddress.addressLine2,
            shippingCity: normalized.shippingAddress.city,
            shippingStateProvince: normalized.shippingAddress.stateProvince,
            shippingPostalCode: normalized.shippingAddress.postalCode,
            shippingCountry: normalized.shippingAddress.country,
            paymentMethod: PaymentMethod.COD,
            paymentStatus: OrderPaymentStatus.UNPAID,
            currency,
            subtotal,
            discountAmount,
            shippingAmount,
            totalAmount: total,
            totalDiscount: discountAmount,
            orderStatus: OrderStatus.PENDING,
            isPreorder: preorderShipsFrom !== null,
            preorderShipsFrom,
            ...(advance && normalized.advancePayment
              ? {
                  advancePaymentStatus: AdvancePaymentStatus.SUBMITTED,
                  advancePaymentMethod: normalized.advancePayment.method,
                  advancePaymentAmount: advanceAmount(total, advance.percent),
                  advancePaymentReference: normalized.advancePayment.reference,
                  advancePaymentSubmittedAt: new Date(),
                }
              : {}),
          },
        });

        for (const item of snapshots) {
          const orderItem = await tx.orderItem.create({
            data: {
              orderId: createdOrder.id,
              productVariantId: item.productVariantId,
              productName: item.productName,
              variantName: item.variantName,
              sku: item.sku,
              price: item.baseUnitPrice,
              discount: item.discountPercent,
              baseUnitPrice: item.baseUnitPrice,
              discountPercent: item.discountPercent,
              discountAmount: item.discountAmount,
              effectiveUnitPrice: item.effectiveUnitPrice,
              quantity: item.quantity,
              lineTotal: item.lineTotal,
              imageUrl: item.imageUrl,
              attributes: item.attributes,
            },
          });

          try {
            await this.inventoryService.decreaseStock(tx, {
              storeId: store.id,
              productVariantId: item.productVariantId,
              quantity: item.quantity,
              type: InventoryMovementType.SALE,
              referenceType: 'ORDER_ITEM',
              referenceId: orderItem.id,
              reason: 'Guest COD checkout',
            });
          } catch (error) {
            if (error instanceof BadRequestException) {
              throw new BadRequestException(
                `Insufficient stock for ${item.variantName}`,
              );
            }
            throw error;
          }
        }

        await tx.cart.delete({ where: { id: cart.id } });
        return tx.order.findUniqueOrThrow({
          where: { id: createdOrder.id },
          include: ORDER_CONFIRMATION_INCLUDE,
        });
      });

      return this.successResult(order, storeSlug, cookieName);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const racedOrder = await this.findExistingOrder(
          store.id,
          dto.checkoutKey,
        );
        if (racedOrder) {
          return this.existingResult(
            racedOrder,
            guestCartTokenHash,
            payloadHash,
            storeSlug,
            cookieName,
          );
        }
        throw new ConflictException('Checkout could not be completed');
      }
      if (error instanceof HttpException) throw error;
      throw new InternalServerErrorException('Checkout could not be completed');
    }
  }

  private normalizeIntent(dto: CheckoutDto) {
    const country = dto.shippingAddress.country.trim().toUpperCase();
    const phone = normalizeCheckoutPhone(dto.phone, country);
    if (!phone) {
      throw new BadRequestException('Phone is not valid for the country');
    }

    return {
      firstName: dto.firstName.trim(),
      lastName: dto.lastName?.trim() || null,
      phone,
      email: normalizeEmail(dto.email) ?? null,
      paymentMethod: PaymentMethod.COD,
      // Part of the idempotency hash: retrying a checkoutKey with another transfer is a conflict.
      advancePayment: dto.advancePayment
        ? { method: dto.advancePayment.method, reference: dto.advancePayment.reference.trim().toUpperCase() }
        : null,
      shippingAddress: {
        addressLine1: dto.shippingAddress.addressLine1.trim(),
        addressLine2: dto.shippingAddress.addressLine2?.trim() || null,
        city: dto.shippingAddress.city.trim(),
        stateProvince: dto.shippingAddress.stateProvince?.trim() || null,
        postalCode: dto.shippingAddress.postalCode?.trim() || null,
        country,
      },
    };
  }

  private snapshotItems(cart: CheckoutCart, storeId: string) {
    return cart.items.map((cartItem) => {
      if (!Number.isInteger(cartItem.quantity) || cartItem.quantity < 1) {
        throw new BadRequestException('Cart contains an invalid quantity');
      }
      const variant = cartItem.productVariant;
      const product = variant.product;
      if (
        variant.storeId !== storeId ||
        product.storeId !== storeId ||
        product.isDeleted
      ) {
        throw new BadRequestException('Cart contains an unavailable product');
      }
      if (!variant.inventory) {
        throw new BadRequestException('Cart item inventory is unavailable');
      }
      const available =
        variant.inventory.quantity - variant.inventory.reservedQuantity;
      if (available < cartItem.quantity) {
        throw new BadRequestException(`Insufficient stock for ${variant.name}`);
      }

      const baseUnitPrice = this.money(new Prisma.Decimal(variant.price));
      const discountPercent = new Prisma.Decimal(variant.discount ?? 0);
      if (
        baseUnitPrice.isNegative() ||
        discountPercent.isNegative() ||
        discountPercent.greaterThan(100)
      ) {
        throw new BadRequestException('Cart contains invalid pricing');
      }
      const discountAmount = this.money(
        baseUnitPrice.mul(discountPercent).div(100),
      );
      const effectiveUnitPrice = this.money(
        baseUnitPrice.minus(discountAmount),
      );
      const attributes = variant.attributes.map((entry) => ({
        name: entry.attributeValue.attribute.name,
        value: entry.attributeValue.value,
      }));
      if (
        variant.size &&
        !attributes.some((entry) => entry.name.toLowerCase() === 'size')
      ) {
        attributes.push({ name: 'Size', value: variant.size });
      }
      if (
        variant.color &&
        !attributes.some((entry) => entry.name.toLowerCase() === 'color')
      ) {
        attributes.push({ name: 'Color', value: variant.color });
      }

      return {
        productVariantId: variant.id,
        productName: product.name,
        variantName: variant.name,
        sku: variant.sku,
        quantity: cartItem.quantity,
        baseUnitPrice,
        discountPercent,
        discountAmount,
        effectiveUnitPrice,
        lineTotal: this.money(effectiveUnitPrice.mul(cartItem.quantity)),
        imageUrl: product.media[0]?.url ?? null,
        attributes: attributes as Prisma.InputJsonValue,
      };
    });
  }

  private async resolveCustomer(
    tx: Tx,
    storeId: string,
    intent: ReturnType<CheckoutService['normalizeIntent']>,
  ) {
    let customer = await tx.customer.findFirst({
      where: { storeId, phoneNormalized: intent.phone },
    });

    if (!customer) {
      const legacyCustomers = await tx.customer.findMany({
        where: { storeId, phoneNormalized: null, phone: { not: null } },
      });
      const matches = legacyCustomers.filter(
        (candidate) =>
          normalizeCheckoutPhone(
            candidate.phone!,
            intent.shippingAddress.country,
          ) === intent.phone,
      );
      if (matches.length > 1) {
        throw new ConflictException(
          'Customer contact data requires merchant review',
        );
      }
      customer = matches[0] ?? null;
    }

    const profile = {
      firstName: intent.firstName,
      ...(intent.lastName ? { lastName: intent.lastName } : {}),
      ...(intent.email ? { email: intent.email } : {}),
      phone: intent.phone,
      phoneNormalized: intent.phone,
    };
    if (customer) {
      return tx.customer.update({
        where: { id: customer.id },
        data: profile,
      });
    }

    return tx.customer.upsert({
      where: {
        storeId_phoneNormalized: {
          storeId,
          phoneNormalized: intent.phone,
        },
      },
      create: { storeId, ...profile },
      update: profile,
    });
  }

  private async resolveCustomerAddress(
    tx: Tx,
    customerId: string,
    intent: ReturnType<CheckoutService['normalizeIntent']>,
  ) {
    const fullName = [intent.firstName, intent.lastName]
      .filter(Boolean)
      .join(' ');
    const address = intent.shippingAddress;
    const existing = await tx.customerAddress.findFirst({
      where: {
        customerId,
        fullName,
        phone: intent.phone,
        addressLine1: address.addressLine1,
        addressLine2: address.addressLine2,
        city: address.city,
        stateProvince: address.stateProvince,
        postalCode: address.postalCode,
        country: address.country,
      },
    });
    if (existing) return existing;

    const addressCount = await tx.customerAddress.count({
      where: { customerId },
    });
    return tx.customerAddress.create({
      data: {
        customerId,
        fullName,
        phone: intent.phone,
        addressLine1: address.addressLine1,
        addressLine2: address.addressLine2,
        city: address.city,
        stateProvince: address.stateProvince,
        postalCode: address.postalCode,
        country: address.country,
        isDefault: addressCount === 0,
      },
    });
  }

  private findExistingOrder(storeId: string, checkoutKey: string) {
    return this.prisma.order.findFirst({
      where: { storeId, checkoutKey },
      include: ORDER_CONFIRMATION_INCLUDE,
    });
  }

  private existingResult(
    order: CheckoutOrder,
    guestCartTokenHash: string,
    payloadHash: string,
    storeSlug: string,
    cookieName: string,
  ) {
    if (order.guestCartTokenHash !== guestCartTokenHash) {
      throw new NotFoundException('Checkout session not found');
    }
    if (order.checkoutPayloadHash !== payloadHash) {
      throw new ConflictException(
        'Checkout key was already used with different details',
      );
    }
    return this.successResult(order, storeSlug, cookieName);
  }

  private successResult(
    order: CheckoutOrder,
    storeSlug: string,
    cookieName: string,
  ) {
    return {
      response: {
        message: 'Order placed successfully',
        data: this.formatConfirmation(order),
      },
      clearCookies: [
        { name: cookieName, options: guestCartCookieOptions(storeSlug) },
        { name: cookieName, options: legacyGuestCartCookieOptions(storeSlug) },
      ],
    };
  }

  private formatConfirmation(order: CheckoutOrder) {
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.orderStatus,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      currency: order.currency,
      customer: {
        firstName: order.customerFirstName,
        lastName: order.customerLastName,
        email: order.customerEmail,
        phone: order.customerPhone,
      },
      shippingAddress: {
        addressLine1: order.shippingAddressLine1,
        addressLine2: order.shippingAddressLine2,
        city: order.shippingCity,
        stateProvince: order.shippingStateProvince,
        postalCode: order.shippingPostalCode,
        country: order.shippingCountry,
      },
      items: order.orderItems.map((item) => ({
        productName: item.productName,
        variantName: item.variantName,
        sku: item.sku,
        quantity: item.quantity,
        baseUnitPrice: item.baseUnitPrice?.toFixed(2),
        discountPercent: item.discountPercent?.toString(),
        discountAmount: item.discountAmount?.toFixed(2),
        effectiveUnitPrice: item.effectiveUnitPrice?.toFixed(2),
        lineTotal: item.lineTotal?.toFixed(2),
        imageUrl: item.imageUrl,
        attributes: item.attributes,
      })),
      subtotal: order.subtotal?.toFixed(2),
      discountAmount: order.discountAmount?.toFixed(2),
      shippingAmount: order.shippingAmount?.toFixed(2),
      total: order.totalAmount.toFixed(2),
      isPreorder: order.isPreorder,
      preorderShipsFrom: order.preorderShipsFrom,
      advancePayment: order.advancePaymentStatus
        ? {
            status: order.advancePaymentStatus,
            method: order.advancePaymentMethod,
            amount: order.advancePaymentAmount?.toFixed(2) ?? null,
            reference: order.advancePaymentReference,
          }
        : null,
      createdAt: order.createdAt,
    };
  }

  private money(value: Prisma.Decimal) {
    return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  }

  private hash(value: unknown) {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
  }

  private generateOrderNumber() {
    const date = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    return `ORD-${date}-${randomBytes(6).toString('hex').toUpperCase()}`;
  }
}
