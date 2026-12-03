import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  Min,
} from 'class-validator';
import { MEDIA_URL_OPTIONS, trimString } from './create-product-media.dto';

export class UpdateProductMediaDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString({ message: 'Media URL must be a string' })
  @Transform(trimString)
  @IsNotEmpty({ message: 'Media URL cannot be empty' })
  @MaxLength(2048)
  @IsUrl(MEDIA_URL_OPTIONS, { message: 'Media URL must be a valid http(s) URL' })
  url?: string;

  @ApiProperty({ required: false, nullable: true, description: 'Send null or "" to clear' })
  @IsOptional()
  @IsString({ message: 'Alt text must be a string' })
  @Transform(trimString)
  @MaxLength(255)
  altText?: string | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt({ message: 'Sort order must be an integer' })
  @Min(0, { message: 'Sort order must be 0 or greater' })
  sortOrder?: number;

  @ApiProperty({
    required: false,
    description:
      'true makes this the primary image (the previous primary is unset). false is rejected — promote another image instead.',
  })
  @IsOptional()
  @IsBoolean({ message: 'isPrimary must be a boolean' })
  isPrimary?: boolean;
}
