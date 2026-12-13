import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminCancellationPoliciesService } from './admin-cancellation-policies.service';
import { CancellationPoliciesService } from '../../modules/cancellation-policies/cancellation-policies.service';
import { CancellationPolicyScope } from '../../modules/cancellation-policies/entities/cancellation-policy.entity';
import { SetCancellationPresetDto } from '../../modules/cancellation-policies/dto/set-cancellation-preset.dto';
import { SubmitCancellationPolicyDto } from '../../modules/cancellation-policies/dto/submit-cancellation-policy.dto';
import { Property } from '../../modules/properties/entities/property.entity';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

/**
 * Cancellation policy authoring from the admin console, on a host's behalf.
 *
 * Admins already create host profiles and listings here, so they need to be
 * able to set the cancellation terms in the same place — otherwise an
 * admin-created listing inherits `flexible` by default and nobody notices
 * until a traveler cancels.
 *
 * Preset changes delegate straight to `CancellationPoliciesService`, the same
 * service the host's own routes use, so both doors write identical rows. A
 * custom ladder written here is approved on save: the author is the reviewer,
 * and sending it to the pending queue would only ask an admin to approve their
 * own work. Both are audited.
 *
 * Separate from `AdminCancellationPoliciesController` (the review queue) on
 * purpose: that one is about judging what hosts submitted, this one is about
 * acting for them.
 */
@ApiTags('Admin — Cancellation policy authoring')
@Controller('admin')
@UseGuards(AdminGuard)
export class AdminPolicyAuthoringController {
  constructor(
    private readonly adminPolicies: AdminCancellationPoliciesService,
    private readonly policies: CancellationPoliciesService,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
  ) {}

  // ── Host account default ──────────────────────────────────────────────────

  @Get('hosts/:userId/cancellation-policy')
  @ApiOperation({
    summary: "A host's account-wide default, with review state and history",
  })
  getForHost(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.policies.getForHost(userId);
  }

  @Put('hosts/:userId/cancellation-policy/preset')
  @ApiOperation({ summary: "Set a host's default to a RideJoy preset" })
  setHostPreset(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetCancellationPresetDto,
  ) {
    return this.policies.setHostPreset(userId, dto.preset);
  }

  @Post('hosts/:userId/cancellation-policy')
  @ApiOperation({
    summary: "Write a host's account-wide ladder and put it in force",
    description:
      'Approved on save — the admin writing it is the reviewer. Any submission ' +
      'the host had pending at this level is withdrawn. Existing listings stay ' +
      'frozen on the version they were created under; moving them is still the ' +
      "host's apply-to-listings action.",
  })
  authorHostPolicy(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SubmitCancellationPolicyDto,
    @Req() req: AuthedRequest,
  ) {
    return this.adminPolicies.authorPolicy(
      {
        scope: CancellationPolicyScope.host,
        hostId: userId,
        tiers: dto.tiers,
        notes: dto.notes ?? null,
        nonRefundableDepositCents: dto.nonRefundableDepositCents,
      },
      req.user.sub,
      req.ip ?? null,
    );
  }

  // ── Per-listing override ──────────────────────────────────────────────────

  @Get('properties/:propertyId/cancellation-policy')
  @ApiOperation({
    summary: "A listing's terms, what it inherits, and its own history",
  })
  async getForListing(@Param('propertyId', ParseUUIDPipe) propertyId: string) {
    const ownerId = await this.requireOwnerId(propertyId);
    // Acting as the owner satisfies the same ownership check the host route
    // runs, so there is one code path rather than an admin-only variant that
    // could drift from it.
    return this.policies.getForListing(propertyId, ownerId);
  }

  @Put('properties/:propertyId/cancellation-policy/preset')
  @ApiOperation({ summary: 'Override one listing with a RideJoy preset' })
  async setListingPreset(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: SetCancellationPresetDto,
  ) {
    const ownerId = await this.requireOwnerId(propertyId);
    return this.policies.setListingPreset(propertyId, ownerId, dto.preset);
  }

  @Delete('properties/:propertyId/cancellation-policy/override')
  @ApiOperation({
    summary: "Drop a listing's override and follow the host default again",
  })
  async clearListingOverride(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    const ownerId = await this.requireOwnerId(propertyId);
    return this.policies.clearListingOverride(propertyId, ownerId);
  }

  @Post('properties/:propertyId/cancellation-policy')
  @ApiOperation({
    summary: "Write one listing's ladder and put it in force",
    description:
      'Approved on save. If the listing is parked at `pending_review` waiting ' +
      'on a policy, this releases it and publishes it, exactly as approving a ' +
      'host submission would.',
  })
  async authorListingPolicy(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: SubmitCancellationPolicyDto,
    @Req() req: AuthedRequest,
  ) {
    const ownerId = await this.requireOwnerId(propertyId);
    return this.adminPolicies.authorPolicy(
      {
        scope: CancellationPolicyScope.listing,
        hostId: ownerId,
        propertyId,
        tiers: dto.tiers,
        notes: dto.notes ?? null,
        nonRefundableDepositCents: dto.nonRefundableDepositCents,
      },
      req.user.sub,
      req.ip ?? null,
    );
  }

  /**
   * A policy is always owned by a user. A listing with no owner cannot have
   * one attached, and silently writing a null `host_id` would violate the
   * table's NOT NULL rather than say so.
   */
  private async requireOwnerId(propertyId: string): Promise<string> {
    const property = await this.properties.findOne({
      where: { id: propertyId },
      select: ['id', 'ownerId'],
    });
    if (!property) {
      throw new NotFoundException(`Property ${propertyId} not found`);
    }
    if (!property.ownerId) {
      throw new NotFoundException(
        `Property ${propertyId} has no owner, so it cannot have a cancellation policy`,
      );
    }
    return property.ownerId;
  }
}
