import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Property } from '../../modules/properties/entities/property.entity';
import { CoHost } from '../../modules/cohosts/entities/co-host.entity';
import { DISALLOW_COHOST_KEY } from '../decorators/disallow-cohost.decorator';

@Injectable()
export class CanManagePropertyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(CoHost)
    private readonly coHostRepo: Repository<CoHost>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    const propertyId = request.params.propertyId || request.body.propertyId;

    if (!user) {
      throw new ForbiddenException('User not authenticated');
    }

    if (!propertyId) {
      throw new ForbiddenException('Property ID is required');
    }

    // Check if this endpoint disallows co-hosts
    const disallowCoHost = this.reflector.getAllAndOverride<boolean>(
      DISALLOW_COHOST_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Check ownership first (avoids loading the full property row unnecessarily)
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    // Owner always has access
    if (property.ownerId === user.id) {
      return true;
    }

    // If endpoint disallows co-hosts, deny access
    if (disallowCoHost) {
      throw new ForbiddenException(
        'Co-hosts do not have access to this endpoint',
      );
    }

    // Check if user is an accepted co-host of the business that owns this property
    if (!property.businessId) {
      throw new ForbiddenException(
        'You do not have permission to manage this property',
      );
    }

    const coHost = await this.coHostRepo.findOne({
      where: {
        businessId: property.businessId,
        coHostUserId: user.id,
        status: 'ACCEPTED',
      },
    });

    if (!coHost) {
      throw new ForbiddenException(
        'You do not have permission to manage this property',
      );
    }

    return true;
  }
}
