import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches } from 'class-validator';

export class UpdateStoreDto {
  @ApiProperty({
    example: 'My Store Updated',
    required: false,
    description: 'Name of the store',
  })
  @IsOptional()
  @IsString({ message: 'Store name must be a string' })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name?: string;

  @ApiProperty({
    example: 'my-store-updated',
    required: false,
    description: 'Unique store slug (lowercase alphanumeric and hyphens)',
  })
  @IsOptional()
  @IsString({ message: 'Store slug must be a string' })
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message:
      'Slug must contain only lowercase alphanumeric characters and hyphens',
  })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  slug?: string;

  @ApiProperty({
    example: 'Updated store description',
    required: false,
    description: 'Optional store description',
  })
  @IsOptional()
  @IsString({ message: 'Description must be a string' })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  description?: string;
}
