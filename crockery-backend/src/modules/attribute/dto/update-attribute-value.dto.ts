import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Min } from 'class-validator';

export class UpdateAttributeValueDto {
  @ApiProperty({ required: false, example: 'Medium' })
  @IsOptional()
  @IsString({ message: 'Value must be a string' })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  value?: string;

  @ApiProperty({
    required: false,
    example: 'medium',
    description: 'Unique (per attribute) URL slug — lowercase alphanumeric and hyphens',
  })
  @IsOptional()
  @IsString({ message: 'Slug must be a string' })
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'Slug must contain only lowercase alphanumeric characters and hyphens',
  })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  slug?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @Transform(({ value }: { value: any }) =>
    value === undefined || value === '' ? value : Number(value),
  )
  @IsInt({ message: 'sortOrder must be an integer' })
  @Min(0)
  sortOrder?: number;
}
