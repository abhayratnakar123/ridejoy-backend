import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Property } from '../../modules/properties/entities/property.entity';
import { PropertiesService } from '../../modules/properties/properties.service';
import { UpdatePropertyDto } from '../../modules/properties/dto/update-property.dto';
import { Listing } from '../../listings/entities/listing.entity';
import { User } from '../../users/entities/user.entity';
import { BusinessHost } from '../../modules/business-host/entities/business-host.entity';
import { BusinessProfile } from '../../modules/business-profile/entities/business-profile.entity';
import { CloudinaryService } from '../../services/cloudinary/cloudinary.service';
import { UpdateCalendarDto } from '../../modules/properties/dto/update-calendar.dto';
import { AuditLogService } from '../audit/audit-log.service';
import { AdminListingsService } from '../queues/admin-listings.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import {
  AdminPublishPropertyDto,
  ListAdminPropertiesQueryDto,
} from './dto/admin-hosts.dto';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
/** Custom cancellation policies may attach a PDF, as in the app. */
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

/**
 * The minimum a listing needs before travelers can see it. Deliberately small:
 * the category-specific fields vary by listing type and the editor warns about
 * those, but a listing with no name, type or place is not publishable at all.
 */
export function missingForPublish(
  p: Pick<Property, 'title' | 'listingCategory' | 'city' | 'state'>,
): string[] {
  const missing: string[] = [];
  if (!p.title?.trim() || p.title === 'Untitled Listing') missing.push('title');
  if (!p.listingCategory) missing.push('listing type');
  if (!p.city?.trim()) missing.push('city');
  if (!p.state?.trim()) missing.push('state');
  return missing;
}

/**
 * Admin-side property/listing authoring. Every read and write goes through
 * PropertiesService acting as the property's owner, so an admin-built listing
 * is stored exactly the way the host's own listing flow stores it.
 */
@Injectable()
export class AdminPropertiesService {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(Listing) private readonly listings: Repository<Listing>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(BusinessHost)
    private readonly businessHosts: Repository<BusinessHost>,
    @InjectRepository(BusinessProfile)
    private readonly businessProfiles: Repository<BusinessProfile>,
    private readonly propertiesSvc: PropertiesService,
    private readonly adminListings: AdminListingsService,
    private readonly cloudinary: CloudinaryService,
    private readonly audit: AuditLogService,
  ) {}

  // ── Listing wizard: the host route's calendar calls, made as the property's
  //    owner so the stored result is identical. ──

  async getCalendar(id: string) {
    const property = await this.requireProperty(id);
    return this.propertiesSvc.getCalendar(property.ownerId, id);
  }

  async updateCalendar(
    id: string,
    dto: UpdateCalendarDto,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ) {
    const property = await this.requireProperty(id);
    const result = await this.propertiesSvc.updateCalendar(property.ownerId, id, dto);
    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.property.update_calendar',
      targetType: 'property',
      targetId: id,
      payload: { fields: Object.keys(dto) },
      ipAddress: ipAddress ?? undefined,
    });
    return result;
  }

  async list(q: ListAdminPropertiesQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 25;

    const qb = this.properties
      .createQueryBuilder('p')
      .leftJoin('p.owner', 'o')
      .leftJoin('p.listing', 'l')
      .select([
        'p.id',
        'p.ownerId',
        'p.title',
        'p.status',
        'p.listingCategory',
        'p.listingSubType',
        'p.city',
        'p.state',
        'p.basePrice',
        'p.createdAt',
        'p.updatedAt',
        'o.id',
        'o.email',
        'o.firstName',
        'o.lastName',
        'l.id',
        'l.status',
      ])
      .orderBy('p.updatedAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (q.hostId) qb.andWhere('p.ownerId = :hostId', { hostId: q.hostId });
    if (q.status) qb.andWhere('p.status = :status', { status: q.status });
    if (q.q?.trim()) {
      const term = q.q.trim().replace(/[\\%_]/g, '\\$&');
      qb.andWhere('p.title ILIKE :term', { term: `%${term}%` });
    }

    const [rows, total] = await qb.getManyAndCount();
    return {
      data: rows.map((p) => ({
        id: p.id,
        title: p.title,
        status: p.status,
        listingCategory: p.listingCategory,
        listingSubType: p.listingSubType,
        city: p.city,
        state: p.state,
        basePrice: p.basePrice,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        host: p.owner
          ? {
              id: p.owner.id,
              email: p.owner.email,
              name:
                [p.owner.firstName, p.owner.lastName]
                  .filter(Boolean)
                  .join(' ') || null,
            }
          : null,
        listing: p.listing
          ? { id: p.listing.id, status: p.listing.status }
          : null,
      })),
      total,
      page,
      limit,
    };
  }

  async createDraft(
    hostId: string,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ) {
    const host = await this.users.findOne({
      where: { id: hostId },
      relations: ['userRoles', 'userRoles.role'],
    });
    if (!host) throw new NotFoundException('Host not found');
    if (!host.userRoles?.some((ur) => ur.role?.name === 'host')) {
      throw new BadRequestException(
        'Save a host profile for this user before adding a property.',
      );
    }

    const business = await this.businessHosts.findOne({
      where: { userId: hostId },
      select: ['id'],
    });
    const draft = await this.propertiesSvc.createDraft(hostId, business?.id);

    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.property.create_draft',
      targetType: 'property',
      targetId: draft.id,
      payload: { hostId },
      ipAddress: ipAddress ?? undefined,
    });
    return draft;
  }

  async detail(id: string) {
    const property = await this.requireProperty(id);
    const ownerId = property.ownerId;

    const [dto, completion, owner, insurance, listing, pendingPolicy] =
      await Promise.all([
        this.propertiesSvc.findOne(ownerId, id),
        this.propertiesSvc.calculateCompletion(ownerId, id),
        this.users.findOne({
          where: { id: ownerId },
          select: [
            'id',
            'email',
            'firstName',
            'lastName',
            'hostType',
            'idVerified',
            'stripeConnectStatus',
          ],
        }),
        this.businessProfiles.findOne({
          where: { userId: ownerId },
          select: ['id', 'insuranceVerificationStatus'],
        }),
        this.listings.findOne({ where: { propertyId: id } }),
        this.propertiesSvc.findPendingListingCancellationPolicy(id),
      ]);

    return {
      property: dto,
      completion,
      listing: listing
        ? {
            id: listing.id,
            status: listing.status,
            adminNotes: listing.adminNotes,
            submittedAt: listing.submittedAt,
          }
        : null,
      host: owner
        ? {
            id: owner.id,
            email: owner.email,
            name:
              [owner.firstName, owner.lastName].filter(Boolean).join(' ') ||
              null,
            hostType: owner.hostType,
          }
        : null,
      verification: {
        idVerified: Boolean(owner?.idVerified),
        insuranceStatus: insurance?.insuranceVerificationStatus ?? null,
        stripeConnectStatus: owner?.stripeConnectStatus ?? null,
        stripePayoutsEnabled: owner?.stripeConnectStatus === 'enabled',
        /**
         * A listing's OWN unreviewed ladder blocks publishing and parks the
         * listing at `pending_review`. Surfaced next to the other publish
         * preconditions so the console can say which one is outstanding rather
         * than letting the admin discover it from a 400.
         */
        cancellationPolicyPending: Boolean(pendingPolicy),
        pendingCancellationPolicyId: pendingPolicy?.id ?? null,
      },
    };
  }

  async update(
    id: string,
    dto: UpdatePropertyDto,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ) {
    const property = await this.requireProperty(id);

    // Status only moves through publish/unpublish, where the verification gate
    // and the audit reason live.
    const changes = { ...dto } as Record<string, unknown>;
    delete changes.status;

    const result = await this.propertiesSvc.update(
      property.ownerId,
      id,
      changes as UpdatePropertyDto,
    );

    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.property.update',
      targetType: 'property',
      targetId: id,
      payload: { fields: Object.keys(changes) },
      ipAddress: ipAddress ?? undefined,
    });
    return result;
  }

  async uploadMedia(
    file: Express.Multer.File | undefined,
  ): Promise<{ url: string }> {
    if (!file) throw new BadRequestException('File is required');
    const isImage = file.mimetype.startsWith('image/');
    const isVideo = file.mimetype.startsWith('video/');
    const isPdf = file.mimetype === 'application/pdf';
    if (!isImage && !isVideo && !isPdf) {
      throw new BadRequestException(
        'Only images, videos and PDFs can be added to a listing.',
      );
    }
    if (isPdf && file.size > MAX_DOCUMENT_BYTES) {
      throw new BadRequestException('PDFs must be 10 MB or less.');
    }
    if (isImage && file.size > MAX_IMAGE_BYTES) {
      throw new BadRequestException('Images must be 10 MB or less.');
    }
    if (isVideo && file.size > MAX_VIDEO_BYTES) {
      throw new BadRequestException('Videos must be 100 MB or less.');
    }

    const uploaded = await this.cloudinary.uploadImage(
      file.buffer,
      'ridejoy/listings',
      {
        resourceType: 'auto',
      },
    );
    return { url: uploaded.secureUrl || uploaded.url };
  }

  async publish(
    id: string,
    dto: AdminPublishPropertyDto,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ) {
    const property = await this.requireProperty(id);
    if (property.status === 'active') {
      throw new BadRequestException('This listing is already published.');
    }

    const missing = missingForPublish(property);
    if (missing.length > 0) {
      throw new BadRequestException(
        `Fill in the ${missing.join(', ')} before publishing.`,
      );
    }

    // Recorded for the audit trail only — hosts publish without verification
    // now; an unverified host just can't approve bookings until their ID is.
    const owner = await this.users.findOne({
      where: { id: property.ownerId },
      select: ['id', 'idVerified'],
    });
    const idVerified = Boolean(owner?.idVerified);

    const reason = dto.reason?.trim() || null;

    /*
     * Publishing over an unreviewed cancellation policy is allowed, but only deliberately and
     * only on the record. Without a reason the console is told to approve the
     * policy first — which, because approval releases a parked listing, is
     * usually the shorter path anyway.
     */
    const pendingPolicy =
      await this.propertiesSvc.findPendingListingCancellationPolicy(id);
    if (pendingPolicy && !reason) {
      throw new BadRequestException(
        'This listing has a custom cancellation policy awaiting review. Approve the policy — which publishes the listing — or give a reason to publish anyway, recorded in the audit log.',
      );
    }

    const result = await this.propertiesSvc.publish(
      property.ownerId,
      id,
      {},
      {
        // Only bypassed when the admin has justified it above.
        skipCancellationPolicyGate: Boolean(pendingPolicy),
      },
    );

    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.property.publish',
      targetType: 'property',
      targetId: id,
      reason: reason ?? undefined,
      payload: {
        hostId: property.ownerId,
        idVerified,
        cancellationPolicyBypassed: Boolean(pendingPolicy),
        pendingCancellationPolicyId: pendingPolicy?.id ?? null,
      },
      ipAddress: ipAddress ?? undefined,
    });
    return result;
  }

  /** Delegates to the moderation queue's unpublish so both paths stay identical. */
  async unpublish(
    id: string,
    reason: string,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ): Promise<void> {
    await this.requireProperty(id);
    const listing = await this.listings.findOne({ where: { propertyId: id } });
    if (!listing || listing.status !== 'published') {
      throw new BadRequestException('This listing is not published.');
    }
    await this.adminListings.unpublish(
      listing.id,
      reason,
      admin.sub,
      ipAddress,
    );
  }

  async removeDraft(
    id: string,
    admin: AdminJwtPayload,
    ipAddress: string | null,
  ) {
    const property = await this.requireProperty(id);
    if (property.status !== 'draft') {
      throw new BadRequestException(
        'Only drafts can be deleted. Unpublish a live listing instead.',
      );
    }
    await this.propertiesSvc.softDelete(property.ownerId, id);
    await this.audit.write({
      adminUserId: admin.sub,
      action: 'admin.property.delete_draft',
      targetType: 'property',
      targetId: id,
      payload: { hostId: property.ownerId },
      ipAddress: ipAddress ?? undefined,
    });
    return { success: true };
  }

  private async requireProperty(id: string): Promise<Property> {
    const property = await this.properties.findOne({ where: { id } });
    if (!property) throw new NotFoundException('Property not found');
    return property;
  }
}
