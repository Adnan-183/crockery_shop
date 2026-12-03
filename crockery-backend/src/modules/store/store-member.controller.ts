import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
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
import { AddStoreMemberDto, InviteStoreMemberDto, UpdateStoreMemberDto } from './dto';
import { StoreMemberService } from './store-member.service';

@ApiTags('store-members')
@UseGuards(JwtGuard, StoreContextGuard, StoreMemberGuard)
@Controller('stores/:storeId/members')
export class StoreMemberController {
  constructor(private readonly storeMemberService: StoreMemberService) {}

  @Get()
  @HttpCode(200)
  findAll(@GetStore() store: Store) {
    return this.storeMemberService.findAll(store);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER)
  @Post()
  @HttpCode(201)
  addMember(@GetStore() store: Store, @Body() dto: AddStoreMemberDto) {
    return this.storeMemberService.addMember(store, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER)
  @Post('invite')
  @HttpCode(201)
  inviteMember(@GetStore() store: Store, @Body() dto: InviteStoreMemberDto) {
    return this.storeMemberService.inviteMember(store, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER)
  @Post(':userId/invitation')
  @HttpCode(201)
  regenerateInvitation(@GetStore() store: Store, @Param('userId') userId: string) {
    return this.storeMemberService.regenerateInvitation(store, userId);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER)
  @Patch(':userId')
  @HttpCode(200)
  updateMember(
    @GetStore() store: Store,
    @Param('userId') userId: string,
    @Body() dto: UpdateStoreMemberDto,
  ) {
    return this.storeMemberService.updateMember(store, userId, dto);
  }

  @UseGuards(StoreRoleGuard)
  @StoreRoles(StoreRole.OWNER)
  @Delete(':userId')
  @HttpCode(200)
  removeMember(@GetStore() store: Store, @Param('userId') userId: string) {
    return this.storeMemberService.removeMember(store, userId);
  }
}
