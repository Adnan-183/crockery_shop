import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, Matches } from 'class-validator';

export class CreateStoreDto {
  @ApiProperty({ example: 'My Store', description: 'Name of the store' })
  @IsNotEmpty({ message: 'Store name is required' })
  @IsString({ message: 'Store name must be a string' })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name!: string;

  @ApiProperty({
    example: 'my-store',
    description: 'Unique store slug (lowercase alphanumeric and hyphens)',
  })
  @IsNotEmpty({ message: 'Store slug is required' })
  @IsString({ message: 'Store slug must be a string' })
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message:
      'Slug must contain only lowercase alphanumeric characters and hyphens',
  })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  slug!: string;

  @ApiProperty({
    example: 'Store description',
    required: false,
    description: 'Optional store description',
  })
  @IsOptional()
  @IsString({ message: 'Description must be a string' })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  description?: string;

  @ApiProperty({
    example: '123e4567-e89b-12d3-a456-426614174000',
    required: false,
    description:
      'Optional: an existing User ID to set as the initial merchant OWNER at creation time. Most Stores should be created without this and get their OWNER assigned separately via POST /stores/:storeId/owner — passing it here immediately grants that user a StoreUser(OWNER) membership.',
  })
  @IsOptional()
  @IsString({ message: 'Owner ID must be a string' })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  ownerId?: string;
}
