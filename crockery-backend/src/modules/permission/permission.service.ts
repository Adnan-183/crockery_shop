import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { CreatePermissionDto } from './dto/create-permission.dto';
import { UpdatePermissionDto } from './dto/update-permission.dto';
import { Prisma } from '@prisma/client';

@Injectable()
export class PermissionService {
  constructor(private prisma: PrismaService) {}

  async create(createPermissionDto: CreatePermissionDto) {
    try {
      const permissions = createPermissionDto.name.map((name) => ({
        name,
      }));

      await this.prisma.permission.createMany({
        data: permissions,
        skipDuplicates: true,
      });

      return {
        message: 'Permissions created successfully',
      };
    } catch (error) {
      this.handlePrismaError(error, 'Failed to create permission');
    }
  }

  async findAll() {
    const permissions = await this.prisma.permission.findMany({
      orderBy: { createdAt: 'desc' },
    });

    return {
      message: 'Permissions retrieved successfully',
      data: permissions,
    };
  }

  async findOne(permissionId: string) {
    const permission = await this.prisma.permission.findUnique({
      where: {
        id: permissionId,
      },
    });

    if (!permission) {
      throw new NotFoundException('Permission not found');
    }

    return {
      message: 'Permission retrieved successfully',
      data: permission,
    };
  }

  async update(id: string, updatePermissionDto: UpdatePermissionDto) {
    try {
      const permission = await this.prisma.permission.update({
        where: { id },
        data: {
          name: updatePermissionDto.name,
        },
      });

      return {
        message: 'Permission updated successfully',
        data: permission,
      };
    } catch (error) {
      this.handlePrismaError(error, 'Failed to update permission');
    }
  }

  async remove(id: string) {
    try {
      await this.prisma.permission.delete({
        where: { id },
      });

      return {
        message: 'Permission deleted successfully',
      };
    } catch (error) {
      this.handlePrismaError(error, 'Failed to delete permission');
    }
  }

  private handlePrismaError(error: unknown, fallbackMessage: string): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        throw new ConflictException('Permission already exists');
      }

      if (error.code === 'P2025') {
        throw new NotFoundException('Permission not found');
      }
    }

    throw new InternalServerErrorException(fallbackMessage);
  }
}
