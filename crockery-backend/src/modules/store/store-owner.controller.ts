import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import {
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Store } from '@prisma/client';
import { GetStore } from '../../config/decorators';
import { JwtGuard, PlatformAdminGuard, StoreContextGuard } from '../../core/guards';
import { AssignStoreOwnerDto } from './dto';
import { StoreOwnerService } from './store-owner.service';

/**
 * Platform-admin-only Store OWNER onboarding. Deliberately separate from
 * `StoreMemberController` (merchant-facing, OWNER-only, ADMIN/STAFF only) —
 * this is how the *first* OWNER gets onto a Store, so it cannot depend on a
 * Store membership existing yet. Always assigns OWNER; the caller cannot
 * choose another role.
 */
@ApiTags('store-owner-onboarding')
@UseGuards(JwtGuard, PlatformAdminGuard, StoreContextGuard)
@Controller('stores/:storeId/owner')
export class StoreOwnerController {
  constructor(private readonly storeOwnerService: StoreOwnerService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Assign (or invite) a merchant as Store OWNER. Platform SuperAdmin only.',
  })
  @ApiParam({ name: 'storeId', description: 'Store to assign the owner to' })
  @ApiResponse({
    status: 201,
    description:
      'Owner/invitation created. Always 201 even if the invitation email failed to send — DB state (User + StoreUser OWNER + invitation) is real either way. Check data.invitationDelivery ("SENT" | "FAILED" | "NOT_APPLICABLE") to know whether the email actually went out; never infer delivery from the HTTP status alone.',
  })
  @ApiResponse({ status: 400, description: 'Invalid request body' })
  @ApiResponse({ status: 401, description: 'Not authenticated' })
  @ApiResponse({ status: 403, description: 'Caller is not a Platform SuperAdmin' })
  @ApiResponse({ status: 404, description: 'Store not found' })
  @ApiResponse({
    status: 409,
    description: 'Email belongs to a platform administrator account',
  })
  assignOwner(@GetStore() store: Store, @Body() dto: AssignStoreOwnerDto) {
    return this.storeOwnerService.assignOwner(store, dto);
  }

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: "List the store's owners with ACTIVE / INVITED status. Platform SuperAdmin only." })
  listOwners(@GetStore() store: Store) {
    return this.storeOwnerService.listOwners(store);
  }

  @Delete(':userId')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Remove an owner (cancels any unused invitation). The last active owner cannot be removed.',
  })
  @ApiResponse({ status: 409, description: 'It is the last active owner' })
  removeOwner(@GetStore() store: Store, @Param('userId') userId: string) {
    return this.storeOwnerService.removeOwner(store, userId);
  }
}
