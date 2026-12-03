import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service';
import { MailService } from '../mail/mail.services';
import { OrderStatus } from '@prisma/client';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class TaskService {
  private readonly logger = new Logger(TaskService.name);

  constructor(
    private prisma: PrismaService,
    private mailService: MailService,
    private configService: ConfigService,
  ) {}

  async handleCron() {
    this.logger.log('Running task every hour from 3 PM to 10 PM');

    const now = new Date(Date.now());

    const defaultEmail =
      this.configService.get<string>('DEFAULT_USER_EMAIL') ?? '';

    const defaultSender = this.configService.get<string>('MAIL_USER') ?? '';

    const pendingOrders = await this.prisma.order.findMany({
      where: {
        orderStatus: OrderStatus.PENDING,
        userId: { not: null },
        payments: { isNot: null },
        createdAt: {
          lt: now,
        },
      },
      include: {
        user: true,
        orderItems: true,
      },
    });

    if (pendingOrders.length === 0) {
      this.logger.log('No pending orders found');
      return;
    }

    for (const order of pendingOrders) {
      if (!order.user) continue;
      await this.mailService.sendCompleteOrderReminderMail({
        email:
          order.user.email === defaultEmail ? defaultSender : order.user.email,
        customerName: order.user.firstName || 'User',
        orderId: order.id,

        orderDate: new Date(order.createdAt).toDateString(),

        paymentMethod: 'Stripe',
        shippingAddress: '123 Main St, Anytown, USA',

        products: order.orderItems.map((item) => ({
          name: item.productName,
          quantity: item.quantity,
          price: item.price,
          total: item.price.toNumber() * item.quantity,
        })),

        subtotal: order.totalAmount.toNumber(),
        shipping: 10,
        tax: 5,

        total: order.totalAmount.toNumber() + 15,

        paymentUrl: `https://yourstore.com/payment/${order.id}`,
      });
    }

    for (const order of pendingOrders) {
      await this.prisma.order.update({
        where: { id: order.id },
        data: { isReminderSent: true },
      });
    }
  }
}
