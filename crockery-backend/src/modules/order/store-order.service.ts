import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AdvancePaymentStatus, OrderStatus, Prisma } from '@prisma/client';
import { escapeLikePattern } from '../../core/validation';
import { PrismaService } from '../../database/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import {
  CancelOrderDto,
  GetStoreOrdersQueryDto,
  ReviewAdvancePaymentDto,
  UpdateOrderStatusDto,
} from './dto';
import {
  findUnprovenSaleItems,
  restoreOrderInventory,
} from './order-inventory';
import { ORDER_STATUS_TRANSITIONS, canTransition } from './order-status';

// Checkout secrets (checkoutKey, payload hashes, guest cart token hash) are
// deliberately never selected.
const ORDER_SUMMARY_SELECT = {
  id: true,
  orderNumber: true,
  orderStatus: true,
  source: true,
  note: true,
  paymentMethod: true,
  paymentStatus: true,
  customerFirstName: true,
  customerLastName: true,
  customerEmail: true,
  customerPhone: true,
  currency: true,
  totalAmount: true,
  isPreorder: true,
  preorderShipsFrom: true,
  advancePaymentStatus: true,
  advancePaymentMethod: true,
  advancePaymentAmount: true,
  advancePaymentReference: true,
  advancePaymentSubmittedAt: true,
  advancePaymentReviewedAt: true,
  advancePaymentReviewNote: true,
  checkoutKey: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.OrderSelect;

const ORDER_DETAIL_SELECT = {
  ...ORDER_SUMMARY_SELECT,
  storeId: true,
  customerId: true,
  shippingAddressLine1: true,
  shippingAddressLine2: true,
  shippingCity: true,
  shippingStateProvince: true,
  shippingPostalCode: true,
  shippingCountry: true,
  subtotal: true,
  discountAmount: true,
  shippingAmount: true,
  cancellationReason: true,
  cancelledAt: true,
  orderItems: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      productVariantId: true,
      productName: true,
      variantName: true,
      sku: true,
      attributes: true,
      imageUrl: true,
      price: true,
      discount: true,
      baseUnitPrice: true,
      discountPercent: true,
      discountAmount: true,
      effectiveUnitPrice: true,
      lineTotal: true,
      quantity: true,
    },
  },
} satisfies Prisma.OrderSelect;

type OrderSummary = Prisma.OrderGetPayload<{
  select: typeof ORDER_SUMMARY_SELECT;
}>;
type OrderDetail = Prisma.OrderGetPayload<{
  select: typeof ORDER_DETAIL_SELECT;
}>;
type Tx = Prisma.TransactionClient;

/** The cancel claim lost a race or a restock was already recorded. */
class CancellationRaceError extends Error {}

const money = (value: Prisma.Decimal | null) => value?.toFixed(2) ?? null;

@Injectable()
export class StoreOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
  ) {}

  async findAll(storeId: string, query: GetStoreOrdersQueryDto) {
    const { page = 1, limit = 20 } = query;
    const where = this.buildWhere(storeId, query);

    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          ...ORDER_SUMMARY_SELECT,
          _count: { select: { orderItems: true } },
        },
      }),
      this.prisma.order.count({ where }),
    ]);

    const quantities = orders.length
      ? await this.prisma.orderItem.groupBy({
          by: ['orderId'],
          where: { orderId: { in: orders.map((order) => order.id) } },
          _sum: { quantity: true },
        })
      : [];
    const quantityByOrder = new Map(
      quantities.map((row) => [row.orderId, row._sum.quantity ?? 0]),
    );

    return {
      message: 'Orders retrieved successfully',
      data: orders.map(({ _count, ...order }) => ({
        ...this.formatSummary(order),
        itemCount: _count.orderItems,
        totalQuantity: quantityByOrder.get(order.id) ?? 0,
      })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(storeId: string, orderId: string) {
    return {
      message: 'Order retrieved successfully',
      data: await this.loadDetail(storeId, orderId),
    };
  }

  async updateStatus(
    storeId: string,
    orderId: string,
    dto: UpdateOrderStatusDto,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, storeId },
      select: { orderStatus: true },
    });
    if (!order) throw new NotFoundException('Order not found');

    if (order.orderStatus === dto.status) {
      return {
        message: 'Order status unchanged',
        data: await this.loadDetail(storeId, orderId),
      };
    }
    this.assertTransition(order.orderStatus, dto.status);

    // Conditional on the status we validated against, so a concurrent change
    // can never be overwritten by a transition that is no longer valid.
    const { count } = await this.prisma.order.updateMany({
      where: { id: orderId, storeId, orderStatus: order.orderStatus },
      data: { orderStatus: dto.status },
    });
    if (count === 0) {
      throw new ConflictException(
        'Order status was changed by another request; refresh and try again',
      );
    }

    return {
      message: 'Order status updated successfully',
      data: await this.loadDetail(storeId, orderId),
    };
  }

  /**
   * Staff decision on a customer's manual advance transfer. Only a SUBMITTED
   * advance can be reviewed, and the update is conditional on that state so two
   * staff members can't both decide.
   */
  async reviewAdvancePayment(storeId: string, orderId: string, dto: ReviewAdvancePaymentDto) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, storeId },
      select: { advancePaymentStatus: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.advancePaymentStatus === null) {
      throw new BadRequestException('This order has no advance payment to review');
    }
    if (order.advancePaymentStatus !== AdvancePaymentStatus.SUBMITTED) {
      throw new ConflictException(`Advance payment is already ${order.advancePaymentStatus.toLowerCase()}`);
    }

    const { count } = await this.prisma.order.updateMany({
      where: { id: orderId, storeId, advancePaymentStatus: AdvancePaymentStatus.SUBMITTED },
      data: {
        advancePaymentStatus: dto.decision,
        advancePaymentReviewedAt: new Date(),
        advancePaymentReviewNote: dto.note ?? null,
      },
    });
    if (count === 0) {
      throw new ConflictException('Advance payment was reviewed by another request; refresh and try again');
    }

    return {
      message: dto.decision === AdvancePaymentStatus.VERIFIED ? 'Advance payment verified' : 'Advance payment rejected',
      data: await this.loadDetail(storeId, orderId),
    };
  }

  async cancel(
    storeId: string,
    orderId: string,
    dto: CancelOrderDto,
    userId?: string,
  ) {
    let outcome: 'cancelled' | 'already-cancelled';
    try {
      outcome = await this.prisma.$transaction((tx) =>
        this.cancelInTransaction(tx, storeId, orderId, dto, userId),
      );
    } catch (error) {
      const raced =
        error instanceof CancellationRaceError ||
        (error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002');
      if (!raced) throw error;

      const current = await this.prisma.order.findFirst({
        where: { id: orderId, storeId },
        select: { orderStatus: true },
      });
      if (!current) throw new NotFoundException('Order not found');
      if (current.orderStatus !== OrderStatus.CANCELLED) {
        throw new ConflictException(
          'Order was changed by another request; refresh and try again',
        );
      }
      outcome = 'already-cancelled';
    }

    return {
      message:
        outcome === 'cancelled'
          ? 'Order cancelled successfully'
          : 'Order was already cancelled',
      data: await this.loadDetail(storeId, orderId),
    };
  }

  private async cancelInTransaction(
    tx: Tx,
    storeId: string,
    orderId: string,
    dto: CancelOrderDto,
    userId?: string,
  ) {
    const order = await tx.order.findFirst({
      where: { id: orderId, storeId },
      select: {
        id: true,
        storeId: true,
        orderStatus: true,
        orderItems: {
          select: { id: true, productVariantId: true, quantity: true },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.orderStatus === OrderStatus.CANCELLED) {
      return 'already-cancelled' as const;
    }
    this.assertTransition(order.orderStatus, OrderStatus.CANCELLED);

    const unproven = await findUnprovenSaleItems(tx, order);
    if (unproven.length > 0) {
      throw new ConflictException(
        'This order cannot be cancelled automatically: its stock deduction is not recorded in the inventory ledger',
      );
    }

    // The claim: only one transaction can move this row out of its current
    // status. A concurrent cancel blocks on the row lock and then matches 0.
    const { count } = await tx.order.updateMany({
      where: { id: order.id, storeId, orderStatus: order.orderStatus },
      data: {
        orderStatus: OrderStatus.CANCELLED,
        cancellationReason: dto.reason ?? null,
        cancelledAt: new Date(),
      },
    });
    if (count === 0) throw new CancellationRaceError();

    await restoreOrderInventory(tx, this.inventoryService, order, {
      reason: 'Order cancelled',
      createdById: userId,
    });
    return 'cancelled' as const;
  }

  private assertTransition(from: OrderStatus, to: OrderStatus) {
    if (canTransition(from, to)) return;
    if (to === OrderStatus.CANCELLED && from === OrderStatus.PAID) {
      throw new ConflictException(
        'A paid online order cannot be cancelled here because it requires a refund',
      );
    }
    throw new ConflictException(
      `Cannot change order status from ${from} to ${to}`,
    );
  }

  private buildWhere(storeId: string, query: GetStoreOrdersQueryDto) {
    // storeId is always the first, non-optional condition.
    const where: Prisma.OrderWhereInput = { storeId };
    if (query.status) where.orderStatus = query.status;
    if (query.source) where.source = query.source;
    if (query.paymentMethod) where.paymentMethod = query.paymentMethod;
    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
    if (query.advancePaymentStatus) where.advancePaymentStatus = query.advancePaymentStatus;
    // Scoped by storeId above, so another store's customerId just matches nothing.
    if (query.customerId) where.customerId = query.customerId;

    const createdAt = this.createdAtRange(query.dateFrom, query.dateTo);
    if (createdAt) where.createdAt = createdAt;

    const terms = (query.search ?? '').split(/\s+/).filter(Boolean);
    if (terms.length > 0) {
      where.AND = terms.map((term) => ({ OR: this.searchTerm(term) }));
    }
    return where;
  }

  private searchTerm(term: string): Prisma.OrderWhereInput[] {
    const contains = {
      contains: escapeLikePattern(term),
      mode: 'insensitive' as const,
    };
    const conditions: Prisma.OrderWhereInput[] = [
      { orderNumber: contains },
      { customerFirstName: contains },
      { customerLastName: contains },
      { customerEmail: contains },
      { customerPhone: contains },
    ];

    // Phone snapshots are E.164 (+923001234567). Let a merchant type the local
    // form (0300-1234567) by also matching its digits without leading zeros.
    if (/^[+\d\s().-]+$/.test(term)) {
      const digits = term.replace(/\D/g, '').replace(/^0+/, '');
      if (digits.length >= 4) {
        conditions.push({ customerPhone: { contains: digits } });
      }
    }
    return conditions;
  }

  private createdAtRange(dateFrom?: string, dateTo?: string) {
    if (!dateFrom && !dateTo) return undefined;
    const isDateOnly = (value: string) => value.length === 10;
    const range: Prisma.DateTimeFilter = {};

    if (dateFrom) {
      range.gte = new Date(
        isDateOnly(dateFrom) ? `${dateFrom}T00:00:00.000Z` : dateFrom,
      );
    }
    if (dateTo) {
      if (isDateOnly(dateTo)) {
        const nextDay = new Date(`${dateTo}T00:00:00.000Z`);
        nextDay.setUTCDate(nextDay.getUTCDate() + 1);
        range.lt = nextDay;
      } else {
        range.lte = new Date(dateTo);
      }
    }

    const from = range.gte as Date | undefined;
    const inverted =
      from &&
      ((range.lt && from >= (range.lt as Date)) ||
        (range.lte && from > (range.lte as Date)));
    if (inverted) {
      throw new BadRequestException('dateFrom must not be after dateTo');
    }
    return range;
  }

  private async loadDetail(storeId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, storeId },
      select: ORDER_DETAIL_SELECT,
    });
    if (!order) throw new NotFoundException('Order not found');

    const canCancel =
      canTransition(order.orderStatus, OrderStatus.CANCELLED) &&
      (await findUnprovenSaleItems(this.prisma, order)).length === 0;

    return this.formatDetail(order, canCancel);
  }

  private formatSummary(order: OrderSummary) {
    const name =
      [order.customerFirstName, order.customerLastName]
        .filter(Boolean)
        .join(' ') || null;
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.orderStatus,
      source: order.source,
      note: order.note,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      customer: {
        name,
        firstName: order.customerFirstName,
        lastName: order.customerLastName,
        phone: order.customerPhone,
        email: order.customerEmail,
      },
      currency: order.currency,
      total: money(order.totalAmount),
      // Orders placed before guest checkout carry no customer/address/price
      // snapshots; those fields are returned as null rather than invented.
      isLegacy: order.checkoutKey === null,
      preorderShipsFrom: order.isPreorder ? order.preorderShipsFrom : null,
      advancePayment: order.advancePaymentStatus
        ? {
            status: order.advancePaymentStatus,
            method: order.advancePaymentMethod,
            amount: money(order.advancePaymentAmount),
            reference: order.advancePaymentReference,
            submittedAt: order.advancePaymentSubmittedAt,
            reviewedAt: order.advancePaymentReviewedAt,
            reviewNote: order.advancePaymentReviewNote,
          }
        : null,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }

  private formatDetail(order: OrderDetail, canCancel: boolean) {
    return {
      ...this.formatSummary(order),
      customerId: order.customerId,
      shippingAddress: {
        addressLine1: order.shippingAddressLine1,
        addressLine2: order.shippingAddressLine2,
        city: order.shippingCity,
        stateProvince: order.shippingStateProvince,
        postalCode: order.shippingPostalCode,
        country: order.shippingCountry,
      },
      items: order.orderItems.map((item) => ({
        id: item.id,
        productVariantId: item.productVariantId,
        productName: item.productName,
        variantName: item.variantName,
        sku: item.sku,
        attributes: item.attributes,
        imageUrl: item.imageUrl,
        // Legacy items stored only price + discount percent; those columns are
        // the historical snapshot, so they back-fill the base/percent fields.
        baseUnitPrice: money(item.baseUnitPrice ?? item.price),
        discountPercent: (item.discountPercent ?? item.discount).toString(),
        discountAmount: money(item.discountAmount),
        effectiveUnitPrice: money(item.effectiveUnitPrice),
        quantity: item.quantity,
        lineTotal: money(item.lineTotal),
      })),
      totals: {
        subtotal: money(order.subtotal),
        discountAmount: money(order.discountAmount),
        shippingAmount: money(order.shippingAmount),
        total: money(order.totalAmount),
      },
      cancellationReason: order.cancellationReason,
      cancelledAt: order.cancelledAt,
      allowedTransitions: ORDER_STATUS_TRANSITIONS[order.orderStatus].filter(
        (status) => status !== OrderStatus.CANCELLED,
      ),
      canCancel,
    };
  }
}
