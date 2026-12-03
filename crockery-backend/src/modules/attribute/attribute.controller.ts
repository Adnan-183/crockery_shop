import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { StoreRole } from '@prisma/client';
import type { Store } from '@prisma/client';
import { GetStore, StoreRoles } from '../../config/decorators';
import {
  JwtGuard,
  StoreContextGuard,
  StoreMemberGuard,
  StoreRoleGuard,
} from '../../core/guards';
import { AttributeService } from './attribute.service';
import {
  CreateAttributeDto,
  CreateAttributeValueDto,
  GetAttributesQueryDto,
  UpdateAttributeDto,
  UpdateAttributeValueDto,
} from './dto';

@ApiTags('store-attributes')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/attributes')
export class AttributeController {
  constructor(private readonly attributeService: AttributeService) {}

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post()
  @HttpCode(201)
  create(@GetStore() store: Store, @Body() dto: CreateAttributeDto) {
    return this.attributeService.create(store.id, dto);
  }

  @Get()
  @HttpCode(200)
  findAll(@GetStore() store: Store, @Query() query: GetAttributesQueryDto) {
    return this.attributeService.findAll(store.id, query);
  }

  @Get(':attributeId')
  @HttpCode(200)
  findOne(@GetStore() store: Store, @Param('attributeId') attributeId: string) {
    return this.attributeService.findOne(store.id, attributeId);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Patch(':attributeId')
  @HttpCode(200)
  update(
    @GetStore() store: Store,
    @Param('attributeId') attributeId: string,
    @Body() dto: UpdateAttributeDto,
  ) {
    return this.attributeService.update(store.id, attributeId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Delete(':attributeId')
  @HttpCode(200)
  remove(@GetStore() store: Store, @Param('attributeId') attributeId: string) {
    return this.attributeService.remove(store.id, attributeId);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Post(':attributeId/values')
  @HttpCode(201)
  addValue(
    @GetStore() store: Store,
    @Param('attributeId') attributeId: string,
    @Body() dto: CreateAttributeValueDto,
  ) {
    return this.attributeService.addValue(store.id, attributeId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Patch(':attributeId/values/:valueId')
  @HttpCode(200)
  updateValue(
    @GetStore() store: Store,
    @Param('attributeId') attributeId: string,
    @Param('valueId') valueId: string,
    @Body() dto: UpdateAttributeValueDto,
  ) {
    return this.attributeService.updateValue(store.id, attributeId, valueId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER, StoreRole.ADMIN)
  @Delete(':attributeId/values/:valueId')
  @HttpCode(200)
  removeValue(
    @GetStore() store: Store,
    @Param('attributeId') attributeId: string,
    @Param('valueId') valueId: string,
  ) {
    return this.attributeService.removeValue(store.id, attributeId, valueId);
  }
}
