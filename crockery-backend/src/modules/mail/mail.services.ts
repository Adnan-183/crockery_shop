import { MailerService } from '@nestjs-modules/mailer';
import { Injectable } from '@nestjs/common';
import Handlebars from 'handlebars';
import { MAIL_TEMPLATES, type MailTemplateName } from './mail-templates';

// Templates are embedded at build time (scripts/embed-mail-templates.mjs) so they
// ship inside serverless bundles; compiled once, with the same strict mode the
// mailer's Handlebars adapter used.
const compiled = new Map<MailTemplateName, Handlebars.TemplateDelegate>();
export function renderMailTemplate(name: MailTemplateName, context: Record<string, unknown>): string {
  let template = compiled.get(name);
  if (!template) {
    template = Handlebars.compile(MAIL_TEMPLATES[name], { strict: true });
    compiled.set(name, template);
  }
  return template(context);
}


export interface ProductItem{
  name: string;
  quantity: number;
  price: number;
  total: number;
}
export interface PaymentReminderMailData {
  email: string;
  customerName: string;
  orderId: string;
  orderDate: string;
  paymentMethod: string;
  shippingAddress: string;

  products: any[];

  subtotal: number;
  shipping: number;
  tax: number;
  total: number;

  paymentUrl: string;
}

export interface OrderConfirmationMailData {
  customerName: string;
  orderId: string;
  orderDate: string;
  paymentMethod: string;
  shippingAddress: string;

  items: ProductItem[];

  subtotal: number;
  shipping: number;
  tax: number;
  total: number;

  trackingUrl: string;

  year: number;
  storeName: string;
}



@Injectable()
export class MailService {
  constructor(private mailerService: MailerService) {}

  async sendEmail(to: string, subject: string, otp: string) {
    console.log(`Sending OTP email with subject "${subject}"`);
    await this.mailerService.sendMail({
      to: to,
      subject: subject,
      html: renderMailTemplate('otp', {
        otp: otp,
      }),
    });
  }

  async sendStoreOwnerInvitationEmail(
    to: string,
    storeName: string,
    invitationUrl: string,
    expiresInDays = 7,
  ) {
    await this.sendStoreInvitationEmail(to, storeName, invitationUrl, expiresInDays, 'OWNER');
  }

  /** Invitation to join a store in any role (owners are invited by a platform admin, the team by an owner). */
  async sendStoreInvitationEmail(
    to: string,
    storeName: string,
    invitationUrl: string,
    expiresInDays: number,
    role: 'OWNER' | 'ADMIN' | 'STAFF',
  ) {
    const owner = role === 'OWNER';
    console.log(`Sending store ${role.toLowerCase()} invitation email to ${to} for store "${storeName}"`);
    await this.mailerService.sendMail({
      to,
      subject: owner ? `You've been invited to manage ${storeName}` : `You've been invited to join ${storeName}`,
      html: renderMailTemplate('store-owner-invitation', {
        storeName,
        invitationUrl,
        expiresInDays,
        roleLabel: owner ? 'the Owner' : role === 'ADMIN' ? 'an Admin' : 'Staff',
        invitedBy: owner ? 'A platform administrator' : 'The store owner',
      }),
    });
  }

  async sendOrderConfirmationEmail(
    to: string,
    subject: string,
    orderDetails: OrderConfirmationMailData,
  ) {
    console.log(
      `Sending order confirmation email to ${to} with subject ${subject} and order details ${JSON.stringify(orderDetails)}`,
    );
    await this.mailerService.sendMail({
      to: to,
      subject: `Order Confirmation #${orderDetails.orderId}`,
      html: renderMailTemplate('send-order-confirmation', {
        customerName: orderDetails.customerName,
        orderId: orderDetails.orderId,
        orderDate: orderDetails.orderDate,
        paymentMethod: orderDetails.paymentMethod,
        shippingAddress: orderDetails.shippingAddress,

        subtotal: orderDetails.subtotal,
        shipping: orderDetails.shipping,
        tax: orderDetails.tax,
        total: orderDetails.total,

        trackingUrl: orderDetails.trackingUrl,

        year: new Date().getFullYear(),
        storeName: 'My Store',

        products: [
          ...orderDetails.items.map((item) => ({
            name: item.name,
            quantity: item.quantity,
            price: item.price,
            total: item.total,
          })),
        ],
      }),
    });
  }

  async sendCompleteOrderReminderMail(
    data: PaymentReminderMailData,
  ): Promise<void> {
    const {
      email,
      customerName,
      orderId,
      orderDate,
      paymentMethod,
      shippingAddress,
      products,
      subtotal,
      shipping,
      tax,
      total,
      paymentUrl,
    } = data;

    await this.mailerService.sendMail({
      to: email,

      subject: `Complete Your Order - #${orderId}`,

      html: renderMailTemplate('complete-order', {
        customerName,
        orderId,
        orderDate,
        paymentMethod,
        shippingAddress,

        products,

        subtotal,
        shipping,
        tax,
        total,

        paymentUrl,

        year: new Date().getFullYear(),
        storeName: 'E Commerce Store',
      }),
    });
  }
}
