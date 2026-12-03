import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsArray, IsNotEmpty, IsString } from 'class-validator';

export class CreatePermissionDto {
  @IsNotEmpty()
  @IsArray()
  @IsString({ each: true })
  @ApiProperty({ example: ['permissionName1', 'permissionName2'] })
  @Transform(({ value }: { value: string | string[] }) => {
    if (typeof value === 'string') {
      return value.split(',').map((item: string) => item.toLowerCase().trim());
    }
    return value.map((item) => item.toLowerCase().trim());
  })
  name!: string[];
}
