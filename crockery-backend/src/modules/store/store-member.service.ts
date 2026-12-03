import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Store, StoreRole } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AddStoreMemberDto, InviteStoreMemberDto, UpdateStoreMemberDto } from './dto';
import { StoreOwnerService } from './store-owner.service';

const SUPER_ADMIN_ROLE_NAME = 'SuperAdmin';

const MEMBER_USER_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
} as const;

/** Internal only: used to derive ACTIVE / INVITED, never returned. */
const MEMBER_USER_STATUS_SELECT = {
  ...MEMBER_USER_SELECT,
  isVerified: true,
  isProfileCompleted: true,
} as const;

type MemberRow = Prisma.StoreUserGetPayload<{ include: { user: { select: typeof MEMBER_USER_STATUS_SELECT } } }>;

/** The member as the API returns it: user details plus ACTIVE / INVITED. */
function toMember({ user, ...membership }: MemberRow) {
  const { isVerified, isProfileCompleted, ...publicUser } = user;
  return {
    ...membership,
    status: StoreOwnerService.memberStatus({ isVerified, isProfileCompleted }),
    user: publicUser,
  };
}

@Injectable()
export class StoreMemberService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeOwnerService: StoreOwnerService,
  ) {}

  async findAll(store: Store) {
    const members = await this.prisma.storeUser.findMany({
      where: { storeId: store.id },
      include: { user: { select: MEMBER_USER_STATUS_SELECT } },
      orderBy: { createdAt: 'asc' },
    });

    return {
      message: 'Store members retrieved successfully',
      data: members.map(toMember),
    };
  }

  /**
   * Owner invites a teammate (ADMIN/STAFF) by email. An existing active account is
   * added straight away; otherwise a pending account + single-use link is created,
   * emailed, and also returned so the owner can share it (e.g. on WhatsApp).
   * Existing members are changed through PATCH, never re-invited into a new role.
   */
  async inviteMember(store: Store, dto: InviteStoreMemberDto) {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: { role: true },
    });
    if (existingUser?.role.name === SUPER_ADMIN_ROLE_NAME) {
      throw new ConflictException('This email belongs to a platform administrator account and cannot join a store team');
    }
    if (existingUser) {
      const membership = await this.prisma.storeUser.findUnique({
        where: { storeId_userId: { storeId: store.id, userId: existingUser.id } },
      });
      if (membership) {
        throw new ConflictException(
          'This person is already on the team. Change their role, or send a new link if they are still invited.',
        );
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const user = existingUser ?? (await this.storeOwnerService.createPendingUser(tx, dto.email, dto.firstName, dto.lastName));
      await tx.storeUser.create({ data: { storeId: store.id, userId: user.id, storeRole: dto.storeRole } });
      const pending = StoreOwnerService.memberStatus(user) === 'INVITED';
      const invitation = pending ? await this.storeOwnerService.issueInvitation(tx, store.id, user.id) : null;
      const member = await tx.storeUser.findUniqueOrThrow({
        where: { storeId_userId: { storeId: store.id, userId: user.id } },
        include: { user: { select: MEMBER_USER_STATUS_SELECT } },
      });
      return { member, invitation };
    });

    return this.invitationResponse(store, result.member, result.invitation);
  }

  /** A fresh link for a member who hasn't accepted yet; older links stop working. */
  async regenerateInvitation(store: Store, userId: string) {
    const member = await this.prisma.storeUser.findUnique({
      where: { storeId_userId: { storeId: store.id, userId } },
      include: { user: { select: MEMBER_USER_STATUS_SELECT } },
    });
    if (!member) throw new NotFoundException('Store membership not found');
    if (member.storeRole === StoreRole.OWNER) {
      throw new ForbiddenException('Owner invitations are managed by a platform administrator');
    }
    if (StoreOwnerService.memberStatus(member.user) === 'ACTIVE') {
      throw new ConflictException('This person has already accepted and can sign in');
    }
    const invitation = await this.prisma.$transaction((tx) => this.storeOwnerService.issueInvitation(tx, store.id, userId));
    return this.invitationResponse(store, member, invitation);
  }

  private async invitationResponse(
    store: Store,
    member: MemberRow,
    invitation: { rawToken: string; expiresAt: Date } | null,
  ) {
    if (!invitation) {
      return {
        message: `${member.user.email} already has an account and now has access to ${store.name}`,
        data: { member: toMember(member), invitationUrl: null, invitationExpiresAt: null, invitationDelivery: 'NOT_APPLICABLE' },
      };
    }
    const delivery = await this.storeOwnerService.deliverInvitation(store, member.user.email, invitation.rawToken, member.storeRole);
    return {
      message:
        delivery === 'SENT'
          ? `Invitation emailed to ${member.user.email}`
          : `Invitation created for ${member.user.email}, but the email could not be sent; share the link instead`,
      data: {
        member: toMember(member),
        invitationUrl: this.storeOwnerService.invitationUrlFor(invitation.rawToken),
        invitationExpiresAt: invitation.expiresAt,
        invitationDelivery: delivery,
      },
    };
  }

  async addMember(store: Store, dto: AddStoreMemberDto) {
    const targetUser = await this.prisma.user.findUnique({
      where: { id: dto.userId },
    });
    if (!targetUser) {
      throw new NotFoundException(`User with ID '${dto.userId}' not found`);
    }

    const existingMembership = await this.prisma.storeUser.findUnique({
      where: { storeId_userId: { storeId: store.id, userId: dto.userId } },
    });
    if (existingMembership) {
      throw new ConflictException('User is already a member of this store');
    }

    const member = await this.prisma.storeUser.create({
      data: {
        storeId: store.id,
        userId: dto.userId,
        storeRole: dto.storeRole,
      },
      include: { user: { select: MEMBER_USER_STATUS_SELECT } },
    });

    return {
      message: 'Store member added successfully',
      data: toMember(member),
    };
  }

  async updateMember(store: Store, userId: string, dto: UpdateStoreMemberDto) {
    const membership = await this.prisma.storeUser.findUnique({
      where: { storeId_userId: { storeId: store.id, userId } },
    });
    if (!membership) {
      throw new NotFoundException('Store membership not found');
    }

    if (membership.storeRole === StoreRole.OWNER || userId === store.ownerId) {
      throw new ForbiddenException(
        'The store owner membership cannot be modified through this endpoint',
      );
    }

    const updated = await this.prisma.storeUser.update({
      where: { storeId_userId: { storeId: store.id, userId } },
      data: { storeRole: dto.storeRole },
      include: { user: { select: MEMBER_USER_STATUS_SELECT } },
    });

    return {
      message: 'Store member updated successfully',
      data: toMember(updated),
    };
  }

  async removeMember(store: Store, userId: string) {
    const membership = await this.prisma.storeUser.findUnique({
      where: { storeId_userId: { storeId: store.id, userId } },
    });
    if (!membership) {
      throw new NotFoundException('Store membership not found');
    }

    if (membership.storeRole === StoreRole.OWNER || userId === store.ownerId) {
      throw new ForbiddenException('The store owner membership cannot be removed');
    }

    // Removing someone also cancels any link they haven't used yet.
    await this.prisma.$transaction(async (tx) => {
      await this.storeOwnerService.cancelInvitations(tx, store.id, userId);
      await tx.storeUser.delete({ where: { storeId_userId: { storeId: store.id, userId } } });
    });

    return {
      message: 'Store member removed successfully',
    };
  }
}
