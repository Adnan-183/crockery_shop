import { Body, Controller, Post } from "@nestjs/common";
import { StripeService } from "./stripe.service";


@Controller('payment')
export class PaymentController {

    constructor(private readonly stripeService: StripeService) {}


    @Post('checkout')
    async checkout(@Body() order: any) {
         const session =
      await this.stripeService.createCheckoutSession(order);

    return {
      url: session.url,
    };
    }

}