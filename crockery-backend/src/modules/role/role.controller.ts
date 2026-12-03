import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { RoleService } from './role.service';

import { CreateRoleDto, UpdateRoleDto } from './dto';

import { JwtGuard } from '../../core/guards';
import { RolePermissionGuard } from '../../core/guards/role-permissions.guard';
import { GetUser, Permissions } from '../../config/decorators';

@Controller('role')
export class RoleController {
  constructor(private roleService: RoleService) {}

  @UseGuards(JwtGuard, RolePermissionGuard)
  @Permissions('create_role')
  @Post()
  async createRole(@Body() createRoleDto: CreateRoleDto) {
    return this.roleService.createRole(createRoleDto);
  }

  @UseGuards(JwtGuard, RolePermissionGuard)
  @Permissions('update_role')
  @Patch()
  async updateRole(@Body() dto: UpdateRoleDto) {
    console.log('update role data:', dto);

    return await this.roleService.updateRole(dto);
  }

  @UseGuards(JwtGuard, RolePermissionGuard)
  @Permissions('read_role')
  @Get()
  async getAllRoles() {
    return await this.roleService.allRoles();
  }

  @UseGuards(JwtGuard, RolePermissionGuard)
  @Permissions('delete_role')
  @Delete(':id')
  async deleteRole(
    @Param('id') roleId: string,
    @GetUser() user: { roleId: string },
  ) {
    return this.roleService.deleteRole(roleId, user);
  }
}
