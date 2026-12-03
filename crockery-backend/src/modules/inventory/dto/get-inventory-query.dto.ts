import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class GetInventoryQueryDto {
  @ApiProperty({ example: 1, required: false, description: 'Page number' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiProperty({ example: 10, required: false, description: 'Items per page' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiProperty({
    required: false,
    description: 'Search term matched against the variant SKU or name',
  })
  @IsOptional()
  @IsString()
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search?: string;

  @ApiProperty({
    required: false,
    enum: ['low', 'out'],
    description: 'low = 1..LOW_STOCK_THRESHOLD available, out = nothing available',
  })
  @IsOptional()
  @IsIn(['low', 'out'])
  stock?: 'low' | 'out';
}
