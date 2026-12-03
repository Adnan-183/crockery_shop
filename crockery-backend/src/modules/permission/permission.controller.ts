import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  UseGuards,
} from '@nestjs/common';
import { PermissionService } from './permission.service';
import { CreatePermissionDto } from './dto/create-permission.dto';
import { UpdatePermissionDto } from './dto/update-permission.dto';
import {  RolePermissionGuard } from '../../core/guards/role-permissions.guard';
import { JwtGuard } from '../../core/guards';
import { Permissions } from '../../config/decorators';

@Controller('permission')
export class PermissionController {
  constructor(private readonly permissionService: PermissionService) {}

  @UseGuards(JwtGuard, RolePermissionGuard)
  @Permissions('create_permission')
  @Post()
  @HttpCode(200)
  create(@Body() createPermissionDto: CreatePermissionDto) {
    return this.permissionService.create(createPermissionDto);
  }

  @UseGuards(JwtGuard, RolePermissionGuard)
  @Permissions('read_permission')
  @Get()
  @HttpCode(200)
  findAll() {
    return this.permissionService.findAll();
  }
  @UseGuards(JwtGuard, RolePermissionGuard)
  @Permissions('read_permission')
  @Get(':id')
  @HttpCode(200)
  findOne(@Param('id') id: string) {
    return this.permissionService.findOne(id);
  }

  @UseGuards(JwtGuard, RolePermissionGuard)
  @Permissions('update_permission')
  @Patch(':id')
  @HttpCode(200)
  update(
    @Param('id') id: string,
    @Body() updatePermissionDto: UpdatePermissionDto,
  ) {
    return this.permissionService.update(id, updatePermissionDto);
  }

  @UseGuards(JwtGuard, RolePermissionGuard)
  @Permissions('delete_permission')
  @Delete(':id')
  @HttpCode(200)
  remove(@Param('id') id: string) {
    return this.permissionService.remove(id);
  }
}
