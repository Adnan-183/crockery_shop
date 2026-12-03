import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsNotEmpty, IsString } from 'class-validator';
export class UpdateRoleDto {
  @ApiProperty({ example: 'roleId' })
  @IsNotEmpty()
  @IsString()
  roleId!: string;

  @ApiProperty({ example: ['permissionId1', 'permissionId2'] })
  @IsNotEmpty()
  @IsArray()
  @IsString({ each: true })
  permissionIds!: string[];
}
