import { Injectable } from "@nestjs/common";
import { Stripe } from "node_modules/stripe/cjs/stripe.core";
import { PrismaService } from "../../database/prisma.service";

@Injectable()
export class StripeService {
    private stripe: Stripe;
    constructor(
        private prisma : PrismaService
    ) {
        this.stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
    
    });
    }




  async createCheckoutSession(order: any) {
    return await this.stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',

      line_items: order.items.map((item: any) => ({
        price_data: {
          currency: 'usd',
          product_data: {
            name: item.name,
          },
          unit_amount: item.price * 100,
        },
        quantity: item.quantity,
      })),

      success_url: process.env.STRIPE_SUCCESS_URL!,
      cancel_url: process.env.STRIPE_CANCEL_URL!,
    });
  }


}