import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, NotEquals } from 'class-validator';

export class AdjustInventoryDto {
  @ApiProperty({
    example: 10,
    description:
      'Signed delta to apply to the current quantity. Positive adds stock, negative removes it.',
  })
  @IsNotEmpty({ message: 'quantity is required' })
  @IsInt({ message: 'quantity must be an integer' })
  @NotEquals(0, { message: 'quantity must not be zero' })
  quantity!: number;

  @ApiProperty({ required: false, example: 'New stock received from supplier' })
  @IsOptional()
  @IsString({ message: 'reason must be a string' })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  reason?: string;
}
