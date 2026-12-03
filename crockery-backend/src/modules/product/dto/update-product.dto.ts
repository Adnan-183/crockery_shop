import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { Trim, TrimToNull, ValidateWhenPresent } from '../../../core/validation';

/**
 * PATCH semantics: omitted = unchanged. Only description accepts an explicit null (clears it);
 * name and categoryId must be valid non-blank values if sent.
 */
export class UpdateProductDto {
  @ApiProperty({ required: false, example: 'iPhone 13' })
  @ValidateWhenPresent()
  @IsString({ message: 'Product name must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Product name cannot be empty' })
  name?: string;

  @ApiProperty({ required: false, nullable: true, example: 'Latest model of iPhone', description: 'null or blank clears the description' })
  @IsOptional()
  @IsString({ message: 'Description must be a string' })
  @TrimToNull()
  description?: string | null;

  @ApiProperty({
    required: false,
    description: 'Category ID. Must belong to the same store.',
  })
  @ValidateWhenPresent()
  @IsString({ message: 'Category ID must be a string' })
  @Trim()
  @IsNotEmpty({ message: 'Category ID cannot be empty' })
  categoryId?: string;
}
