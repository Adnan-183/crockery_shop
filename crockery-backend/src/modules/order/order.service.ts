import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CreateOrderDto } from './dto/create-order.dto';
import { PrismaService } from '../../database/prisma.service';
import { MailService } from '../mail/mail.services';
import {
  InventoryMovementType,
  OrderStatus,
  PaymentStatus,
} from '@prisma/client';
import { InventoryService } from '../inventory/inventory.service';
import {
  findUnprovenSaleItems,
  restoreOrderInventory,
} from './order-inventory';

interface RequestUser {
  id: string;
  role: string;
}

@Injectable()
export class OrderService {
  private readonly logger = new Logger(OrderService.name);
  constructor(
    private prisma: PrismaService,
    private mailService: MailService,
    private inventoryService: InventoryService,
  ) {}

  async create(createOrderDto: CreateOrderDto, userId: string) {
    const { cartId } = createOrderDto;

    const cart = await this.checkCartExists(cartId);

    // Another user's cart is reported exactly like a missing one.
    if (!cart || (cart.userId && cart.userId !== userId)) {
      throw new NotFoundException('Cart not found');
    }

    if (cart.items.length === 0) {
      throw new BadRequestException('Cart is empty');
    }

    if (!cart.userId || !cart.user) {
      throw new BadRequestException(
        'Guest cart checkout is not implemented in this phase',
      );
    }
    const legacyUserId = cart.userId;

    const order = await this.prisma.$transaction(async (tx) => {
      for (const item of cart.items) {
        const productVariant = await tx.productVariant.findUnique({
          where: {
            id: item.productVariantId,
          },
        });

        if (!productVariant) {
          throw new NotFoundException(`Product variant not found`);
        }

        // Fast-fail with a friendly message; the atomic decrement below is
        // what actually enforces availability under concurrency.
        const available = await this.inventoryService.getAvailableQuantity(
          tx,
          item.productVariantId,
        );

        if (available < item.quantity) {
          throw new BadRequestException(
            `Insufficient stock for ${productVariant.name}`,
          );
        }
      }

      const totalAmount = cart.items.reduce((total, item) => {
        return total + item.quantity * item.productVariant.price.toNumber();
      }, 0);

      const totalDiscount = cart.items.reduce((total, item) => {
        const productVariantDiscount =
          item.productVariant.discount.toNumber() ?? 0;
        return (
          total +
          (item.quantity *
            item.productVariant.price.toNumber() *
            productVariantDiscount) /
            100
        );
      }, 0);
      const finalAmount = totalAmount - totalDiscount;

      const createdOrder = await tx.order.create({
        data: {
          userId: legacyUserId,
          storeId: cart.storeId ?? cart.items[0].productVariant.storeId,
          totalAmount: finalAmount,
          totalDiscount: totalDiscount,
          orderStatus: 'PENDING',
        },
      });

      for (const item of cart.items) {
        await tx.orderItem.create({
          data: {
            orderId: createdOrder.id,
            productVariantId: item.productVariantId,
            quantity: item.quantity,
            price: item.productVariant.price,
            productName: item.productVariant.name,
            sku: item.productVariant.sku,
            discount: item.productVariant.discount,
          },
        });

        try {
          await this.inventoryService.decreaseStock(tx, {
            storeId: item.productVariant.storeId,
            productVariantId: item.productVariantId,
            quantity: item.quantity,
            type: InventoryMovementType.SALE,
            referenceType: 'ORDER',
            referenceId: createdOrder.id,
          });
        } catch (error) {
          if (error instanceof BadRequestException) {
            throw new BadRequestException(
              `Insufficient stock for ${item.productVariant.name}`,
            );
          }
          throw error;
        }
      }

      await tx.payment.create({
        data: {
          orderId: createdOrder.id,
          amount: finalAmount,
          paymentMethod: 'CARD',
          status: 'PENDING',
          attempts: 0,
        },
      });

      await tx.cartItem.deleteMany({
        where: {
          cartId: cart.id,
        },
      });

      return tx.order.findUniqueOrThrow({
        where: { id: createdOrder.id },
        include: {
          orderItems: true,
          payments: true,
          user: true,
        },
      });
    });
    const defaultEmail = process.env.DEFAULT_USER_EMAIL;
    const userEmail = process.env.MAIL_USER;
    const recipientEmail =
      cart.user.email === defaultEmail ? userEmail : cart.user.email;

    await this.mailService.sendOrderConfirmationEmail(
      recipientEmail || 'default@example.com',
      'Order Confirmation',
      {
        orderId: order.id,
        customerName:
          [cart.user.firstName, cart.user.lastName].filter(Boolean).join(' ') ||
          cart.user.email,
        items: order.orderItems.map((item) => ({
          name: item.productName,
          quantity: item.quantity,
          price: item.price.toNumber(),
          total: item.quantity * item.price.toNumber(),
        })),

        orderDate: new Date(order.createdAt).toDateString(),
        paymentMethod: 'Credit Card',
        shippingAddress: '123 Main St, Anytown, USA',

        subtotal: order.totalAmount.toNumber(),
        shipping: 10,
        tax: 5,
        total: order.totalAmount.toNumber() + 15,

        trackingUrl: `https://yourstore.com/track/${order.id}`,

        year: new Date().getFullYear(),
        storeName: 'My E-Commerce Store',
      },
    );

    return {
      message: 'Order created successfully',
      order,
    };
  }

  async checkCartExists(cartId: string) {
    return await this.prisma.cart.findUnique({
      where: {
        id: cartId,
      },
      include: {
        user: true,
        items: {
          include: {
            productVariant: true,
          },
        },
      },
    });
  }

  async confirmOrder(
    orderId: string,
    paymentStatus: PaymentStatus,
    requester: RequestUser,
  ) {
    const validStatuses: PaymentStatus[] = ['SUCCESS', 'FAILED', 'PENDING'];

    if (!validStatuses.includes(paymentStatus)) {
      throw new BadRequestException('Invalid payment status');
    }

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const payment = await tx.payment.findUnique({
          where: {
            orderId,
          },
          include: {
            order: {
              include: {
                user: true,
                orderItems: true,
              },
            },
          },
        });

        // Only the buyer (or the platform admin) may report a payment result
        // for an Order; anyone else gets the same answer as a missing payment.
        if (
          !payment ||
          (requester.role !== 'SuperAdmin' &&
            payment.order.userId !== requester.id)
        ) {
          throw new NotFoundException('Payment not found');
        }

        if (payment.order.orderStatus === 'PAID') {
          throw new BadRequestException('Order is already confirmed');
        }

        if (payment.order.orderStatus === 'CANCELLED') {
          throw new BadRequestException('Order already cancelled');
        }

        // Once a merchant has moved the Order into fulfilment, a late payment
        // callback must not rewind it to PAID or cancel it.
        if (payment.order.orderStatus !== OrderStatus.PENDING) {
          throw new ConflictException(
            'Payment can only be confirmed while the order is pending',
          );
        }

        const updatedAttempts =
          paymentStatus === 'FAILED'
            ? payment.attempts + 1
            : paymentStatus === 'SUCCESS'
              ? 0
              : payment.attempts;

        const updatedPayment = await tx.payment.update({
          where: {
            id: payment.id,
          },
          data: {
            status: paymentStatus,
            attempts: updatedAttempts,
          },
        });

        let updatedOrder = payment.order;

        // Conditional on PENDING so a concurrent merchant status change is
        // never overwritten.
        const moveFromPending = async (data: {
          orderStatus: OrderStatus;
          cancellationReason?: string;
          cancelledAt?: Date;
        }) => {
          const { count } = await tx.order.updateMany({
            where: { id: orderId, orderStatus: OrderStatus.PENDING },
            data,
          });
          if (count === 0) {
            throw new ConflictException(
              'Order was changed by another request; refresh and try again',
            );
          }
          return tx.order.findUniqueOrThrow({
            where: { id: orderId },
            include: { user: true, orderItems: true },
          });
        };

        if (paymentStatus === 'SUCCESS') {
          updatedOrder = await moveFromPending({
            orderStatus: OrderStatus.PAID,
          });
        }

        if (paymentStatus === 'FAILED' && updatedAttempts >= 3) {
          updatedOrder = await moveFromPending({
            orderStatus: OrderStatus.CANCELLED,
            cancellationReason: 'Payment failed 3 times',
            cancelledAt: new Date(),
          });

          // ProductVariant.sku is unique per store, not globally, so only the
          // recorded productVariantId identifies the variant to restock, and
          // only items whose SALE deduction is in the ledger are restored.
          const unproven = await findUnprovenSaleItems(tx, updatedOrder);
          for (const item of updatedOrder.orderItems) {
            if (unproven.includes(item.id)) {
              this.logger.warn(
                `Skipping stock restoration for order item ${item.id} (sku: ${item.sku}): no matching SALE movement in the inventory ledger.`,
              );
            }
          }
          await restoreOrderInventory(tx, this.inventoryService, updatedOrder, {
            itemIds: updatedOrder.orderItems
              .map((item) => item.id)
              .filter((id) => !unproven.includes(id)),
            reason: 'Payment failed 3 times',
          });

          return {
            message: 'Payment failed 3 times. Order cancelled.',
            paymentStatus: updatedPayment.status,
            order: updatedOrder,
          };
        }

        return {
          message:
            paymentStatus === 'SUCCESS'
              ? 'Order confirmed successfully'
              : paymentStatus === 'FAILED'
                ? `Payment failed. Attempts left: ${3 - updatedAttempts}`
                : 'Payment pending',
          paymentStatus: updatedPayment.status,
          order: updatedOrder,
        };
      });
      try {
        const legacyUser = result.order.user;
        if (!legacyUser) {
          throw new BadRequestException(
            'Legacy payment order has no associated user',
          );
        }
        if (paymentStatus === 'SUCCESS') {
          await this.mailService.sendOrderConfirmationEmail(
            legacyUser.email,
            'Order Confirmed',
            {
              orderId: result.order.id,

              customerName:
                [legacyUser.firstName, legacyUser.lastName]
                  .filter(Boolean)
                  .join(' ') || legacyUser.email,

              items: result.order.orderItems.map((item) => ({
                name: item.productName,
                quantity: item.quantity,
                price: item.price.toNumber(),
                total: item.quantity * item.price.toNumber(),
              })),

              total: result.order.totalAmount.toNumber(),
              tax: 5,
              shipping: 10,
              subtotal: result.order.totalAmount.toNumber(),

              shippingAddress: '123 Main St, Anytown, USA',

              paymentMethod: 'Credit Card',

              orderDate: new Date(result.order.createdAt).toDateString(),

              trackingUrl: `https://yourstore.com/track/${result.order.id}`,

              year: new Date().getFullYear(),

              storeName: 'My E-Commerce Store',
            },
          );
        }

        if (
          paymentStatus === 'FAILED' &&
          result.order.orderStatus !== 'CANCELLED'
        ) {
          await this.mailService.sendCompleteOrderReminderMail({
            email: legacyUser.email,

            customerName: legacyUser.firstName || 'Customer',

            orderId: result.order.id,

            orderDate: new Date(result.order.createdAt).toDateString(),

            paymentMethod: paymentStatus,

            shippingAddress: '123 Main St, Anytown, USA',

            products: result.order.orderItems.map((item) => ({
              name: item.productName,
              quantity: item.quantity,
              price: item.price.toNumber(),
              total: item.quantity * item.price.toNumber(),
            })),

            subtotal: result.order.totalAmount.toNumber(),

            shipping: 10,

            tax: 5,

            total: result.order.totalAmount.toNumber() + 15,

            paymentUrl: `https://yourstore.com/payment/${result.order.id}`,
          });
        }
      } catch (emailError) {
        this.logger.error('Email sending failed', emailError);
      }

      return result;
    } catch (error) {
      throw error;
    }
  }

  getAllOrders(userId: string) {
    try {
      const orders = this.prisma.order.findMany({
        where: {
          userId,
        },
        include: {
          orderItems: true,
          payments: true,
        },
      });

      return orders;
    } catch (error) {
      throw error;
    }
  }
}
