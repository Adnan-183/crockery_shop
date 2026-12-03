import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsNotEmpty, IsString } from 'class-validator';

export class CreateRoleDto {
  @ApiProperty({ example: 'Role Name' })
  @IsNotEmpty()
  @IsString()
  name!: string;

  @ApiProperty({ example: ['permissionId1', 'permissionId2'] })
  @IsNotEmpty()
  @IsArray()
  @IsString({ each: true })
  permissionIds!: string[];
}
