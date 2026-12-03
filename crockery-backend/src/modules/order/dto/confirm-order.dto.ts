import { ApiProperty } from '@nestjs/swagger';
import { PaymentStatus } from '@prisma/client';
import { IsNotEmpty, IsUppercase } from 'class-validator';

export class ConfirmOrderDto {
  @ApiProperty({
    example: 'order_1234567890',
  })
  @IsNotEmpty({ message: 'Order ID is required' })
  orderId!: string;

  @ApiProperty({
    example: 'SUCCESS || FAILED || PENDING',
  })
  @IsNotEmpty({ message: 'Payment Status is required' })
  @IsUppercase({
    message: 'Payment Status must be SUCCESS || FAILED || PENDING',
  })
  paymentStatus!: PaymentStatus;
}
