import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches } from 'class-validator';

export class UpdateAttributeDto {
  @ApiProperty({ required: false, example: 'Size' })
  @IsOptional()
  @IsString({ message: 'Attribute name must be a string' })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name?: string;

  @ApiProperty({
    required: false,
    example: 'size',
    description: 'Unique (per store) URL slug — lowercase alphanumeric and hyphens',
  })
  @IsOptional()
  @IsString({ message: 'Attribute slug must be a string' })
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'Slug must contain only lowercase alphanumeric characters and hyphens',
  })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  slug?: string;
}
