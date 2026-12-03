import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches } from 'class-validator';

export class CreateAttributeDto {
  @ApiProperty({ example: 'Size' })
  @IsNotEmpty({ message: 'Attribute name is required' })
  @IsString({ message: 'Attribute name must be a string' })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name!: string;

  @ApiProperty({
    example: 'size',
    description: 'Unique (per store) URL slug — lowercase alphanumeric and hyphens',
  })
  @IsNotEmpty({ message: 'Attribute slug is required' })
  @IsString({ message: 'Attribute slug must be a string' })
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'Slug must contain only lowercase alphanumeric characters and hyphens',
  })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  slug!: string;
}
