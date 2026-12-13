import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { TravelerProfile } from './entities/traveler-profile.entity';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { Role } from '../../users/entities/role.entity';
import { IdVerification } from '../../verifications/entities/id-verification.entity';
import { CloudinaryService } from '../../services/cloudinary/cloudinary.service';
import { SubmitTravelerProfileDto } from './dto/submit-traveler-profile.dto';
import { UpdateTravelerProfileDto } from './dto/update-traveler-profile.dto';
import {
  TravelerProfileResponseDto,
  PublicTravelerProfileDto,
  TravelerOnboardingStatusDto,
} from './dto/traveler-profile-response.dto';
import { HorseDetailResponseDto } from './dto/horse-detail-response.dto';
import { SavedHorseDto } from './dto/saved-horses.dto';
import { CoHostsService } from '../cohosts/cohosts.service';
import {
  extraHorseKeys,
  loadHorsesByIds,
  normalizeHorse,
} from '../../utils/horse.util';

const TERMS_VERSION = '1.0';
const PRIVACY_VERSION = '1.0';

@Injectable()
export class TravelerProfileService {
  private readonly logger = new Logger(TravelerProfileService.name);

  constructor(
    @InjectRepository(TravelerProfile)
    private readonly travelerProfileRepo: Repository<TravelerProfile>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(UserRole)
    private readonly userRoleRepo: Repository<UserRole>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(IdVerification)
    private readonly idVerifRepo: Repository<IdVerification>,
    private readonly cloudinaryService: CloudinaryService,
    private readonly coHostsService: CoHostsService,
    private readonly dataSource: DataSource,
  ) {}

  async submitProfile(
    userId: string,
    dto: SubmitTravelerProfileDto,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<TravelerProfileResponseDto> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    if (!dto.agreeToTerms || !dto.agreeToPrivacy) {
      throw new BadRequestException(
        'You must agree to Terms and Privacy Policy',
      );
    }

    const now = new Date();

    if (dto.phone && dto.phone !== user.phone) {
      const phoneOwner = await this.userRepo.findOne({
        where: { phone: dto.phone },
        withDeleted: true,
      });
      if (phoneOwner && phoneOwner.id !== userId) {
        throw new BadRequestException(
          'Phone number is already in use by another account',
        );
      }
    }

    // Update user basic info
    await this.userRepo.update(userId, {
      firstName: dto.firstName,
      lastName: dto.lastName,
      preferredName: dto.preferredName ?? user.preferredName,
      ...(dto.phone ? { phone: dto.phone } : {}),
      ...(dto.latitude !== undefined ? { addressLatitude: dto.latitude } : {}),
      ...(dto.longitude !== undefined
        ? { addressLongitude: dto.longitude }
        : {}),
    });

    // Assign traveler role if not already present
    const travelerRole = await this.roleRepo.findOne({
      where: { name: 'traveler' },
    });
    if (travelerRole) {
      const existing = await this.userRoleRepo.findOne({
        where: { userId, roleId: travelerRole.id },
      });
      if (!existing) {
        await this.userRoleRepo.save(
          this.userRoleRepo.create({ userId, roleId: travelerRole.id }),
        );
      }
    }

    // Upsert TravelerProfile
    let profile = await this.travelerProfileRepo.findOne({ where: { userId } });
    const profileData: Partial<TravelerProfile> = {
      userId,
      preferredName: dto.preferredName ?? null,
      addressStreet1: dto.addressStreet1,
      addressStreet2: dto.addressStreet2 ?? null,
      addressCity: dto.addressCity,
      addressState: dto.addressState,
      addressZipcode: dto.addressZipcode,
      emergencyContacts: dto.emergencyContacts,
      termsAcceptedAt: now,
      termsVersion: TERMS_VERSION,
      privacyAcceptedAt: now,
      privacyVersion: PRIVACY_VERSION,
      backgroundCheckConsentedAt: dto.agreeToBackgroundCheck ? now : null,
      profileSubmittedAt: now,
    };

    if (profile) {
      Object.assign(profile, profileData);
      await this.travelerProfileRepo.save(profile);
    } else {
      profile = this.travelerProfileRepo.create(profileData);
      await this.travelerProfileRepo.save(profile);
    }

    return this.getProfile(userId);
  }

  async updateProfile(
    userId: string,
    dto: UpdateTravelerProfileDto,
  ): Promise<TravelerProfileResponseDto> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const updateUserData: Partial<User> = {};
    if (dto.firstName !== undefined) updateUserData.firstName = dto.firstName;
    if (dto.lastName !== undefined) updateUserData.lastName = dto.lastName;
    if (dto.preferredName !== undefined)
      updateUserData.preferredName = dto.preferredName;
    if (dto.profilePhotoUrl !== undefined)
      updateUserData.profilePhotoUrl = dto.profilePhotoUrl ?? null;
    if (dto.latitude !== undefined)
      updateUserData.addressLatitude = dto.latitude;
    if (dto.longitude !== undefined)
      updateUserData.addressLongitude = dto.longitude;
    if (dto.phone !== undefined) {
      if (dto.phone !== user.phone) {
        const phoneOwner = await this.userRepo.findOne({
          where: { phone: dto.phone },
          withDeleted: true,
        });
        if (phoneOwner && phoneOwner.id !== userId) {
          throw new BadRequestException(
            'Phone number is already in use by another account',
          );
        }
      }
      updateUserData.phone = dto.phone;
    }

    if (Object.keys(updateUserData).length > 0) {
      await this.userRepo.update(userId, updateUserData);
    }

    // Upsert TravelerProfile
    let profile = await this.travelerProfileRepo.findOne({ where: { userId } });
    if (!profile) {
      profile = this.travelerProfileRepo.create({ userId });
    }

    // Basic profile fields
    if (dto.preferredName !== undefined)
      profile.preferredName = dto.preferredName ?? null;
    if (dto.addressStreet1 !== undefined)
      profile.addressStreet1 = dto.addressStreet1;
    if (dto.addressStreet2 !== undefined)
      profile.addressStreet2 = dto.addressStreet2 ?? null;
    if (dto.addressCity !== undefined) profile.addressCity = dto.addressCity;
    if (dto.addressState !== undefined) profile.addressState = dto.addressState;
    if (dto.addressZipcode !== undefined)
      profile.addressZipcode = dto.addressZipcode;
    if (dto.emergencyContacts !== undefined)
      profile.emergencyContacts = dto.emergencyContacts;

    if (dto.agreeToTerms !== undefined && dto.agreeToTerms) {
      profile.termsAcceptedAt = new Date();
      profile.termsVersion = TERMS_VERSION;
    }
    if (dto.agreeToPrivacy !== undefined && dto.agreeToPrivacy) {
      profile.privacyAcceptedAt = new Date();
      profile.privacyVersion = PRIVACY_VERSION;
    }
    if (dto.agreeToBackgroundCheck !== undefined) {
      profile.backgroundCheckConsentedAt = dto.agreeToBackgroundCheck
        ? new Date()
        : null;
    }

    // Preference form fields (steps 1-6)
    if (dto.gender !== undefined) profile.gender = dto.gender ?? null;
    if (dto.pronounPreference !== undefined)
      profile.pronounPreference = dto.pronounPreference ?? null;
    if (dto.communityPreference !== undefined)
      profile.communityPreference = dto.communityPreference ?? null;
    if (dto.accessibilityNeeds !== undefined)
      profile.accessibilityNeeds = dto.accessibilityNeeds ?? null;
    if (dto.isProfessionalRider !== undefined)
      profile.isProfessionalRider = dto.isProfessionalRider ?? null;
    if (dto.professionalCredentials !== undefined)
      profile.professionalCredentials = dto.professionalCredentials ?? null;
    if (dto.ridingVibe !== undefined)
      profile.ridingVibe = dto.ridingVibe ?? null;
    if (dto.ridingStyles !== undefined)
      profile.ridingStyles = dto.ridingStyles ?? null;
    if (dto.terrainInterests !== undefined)
      profile.terrainInterests = dto.terrainInterests ?? null;
    if (dto.unmountedActivities !== undefined)
      profile.unmountedActivities = dto.unmountedActivities ?? null;
    if (dto.usagePattern !== undefined)
      profile.usagePattern = dto.usagePattern ?? null;
    if (dto.travelStyles !== undefined)
      profile.travelStyles = dto.travelStyles ?? null;
    if (dto.travelsWithHorses !== undefined)
      profile.travelsWithHorses = dto.travelsWithHorses ?? null;
    if (dto.horses !== undefined) profile.horses = dto.horses ?? null;
    if (dto.trailerSize !== undefined)
      profile.trailerSize = dto.trailerSize ?? null;
    if (dto.truckTrailerLength !== undefined)
      profile.truckTrailerLength = dto.truckTrailerLength ?? null;
    if (dto.hookupNeeds !== undefined)
      profile.hookupNeeds = dto.hookupNeeds ?? null;

    if (dto.markFormCompleted)
      profile.formCompletedAt = profile.formCompletedAt ?? new Date();

    await this.travelerProfileRepo.save(profile);

    return this.getProfile(userId);
  }

  async getProfile(userId: string): Promise<TravelerProfileResponseDto> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const profile = await this.travelerProfileRepo.findOne({
      where: { userId },
    });

    return {
      id: profile?.id ?? userId,
      userId,
      firstName: user.firstName,
      lastName: user.lastName,
      preferredName: profile?.preferredName ?? user.preferredName ?? null,
      email: user.email,
      phone: user.phone,
      profilePhotoUrl: user.profilePhotoUrl,
      addressStreet1: profile?.addressStreet1 ?? null,
      addressStreet2: profile?.addressStreet2 ?? null,
      addressCity: profile?.addressCity ?? null,
      addressState: profile?.addressState ?? null,
      addressZipcode: profile?.addressZipcode ?? null,
      latitude: user.addressLatitude ?? null,
      longitude: user.addressLongitude ?? null,
      emergencyContacts: profile?.emergencyContacts ?? null,
      idDocumentsUploaded: !!(
        user.idDocumentFrontUrl && user.idDocumentBackUrl
      ),
      idVerified: user.idVerified,
      termsAcceptedAt: profile?.termsAcceptedAt?.toISOString() ?? null,
      privacyAcceptedAt: profile?.privacyAcceptedAt?.toISOString() ?? null,
      backgroundCheckConsentedAt:
        profile?.backgroundCheckConsentedAt?.toISOString() ?? null,
      profileSubmittedAt: profile?.profileSubmittedAt?.toISOString() ?? null,
      formCompletedAt: profile?.formCompletedAt?.toISOString() ?? null,
    };
  }

  async getPublicProfile(
    travelerId: string,
  ): Promise<PublicTravelerProfileDto> {
    const user = await this.userRepo.findOne({ where: { id: travelerId } });
    if (!user) throw new NotFoundException('Traveler not found');

    const profile = await this.travelerProfileRepo.findOne({
      where: { userId: travelerId },
    });

    return {
      id: user.id,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      preferredName: profile?.preferredName ?? user.preferredName ?? null,
      profilePhotoUrl: user.profilePhotoUrl ?? null,
      idVerified: user.idVerified,
      memberSince: user.createdAt?.toISOString() ?? null,
    };
  }

  async uploadIdDocs(
    userId: string,
    frontFile: Buffer | null,
    backFile: Buffer | null,
    frontMime: string,
    backMime: string,
    idNumber?: string,
    idType?: string,
  ) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const now = new Date();
    const updateData: Partial<User> = {
      idDocumentsUploadedAt: now,
      idVerified: false,
      idVerifiedAt: null,
    };

    if (idNumber) updateData.idNumber = idNumber;
    if (idType) updateData.idType = idType;

    if (frontFile) {
      if (user.idDocumentFrontKey) {
        try {
          await this.cloudinaryService.deleteImage(user.idDocumentFrontKey);
        } catch {}
      }
      const result = await this.cloudinaryService.uploadImage(
        frontFile,
        `ridejoy/id-docs/${userId}`,
        { allowedFormats: ['jpg', 'jpeg', 'png'] },
      );
      updateData.idDocumentFrontKey = result.publicId;
      updateData.idDocumentFrontUrl = result.secureUrl;
    }

    if (backFile) {
      if (user.idDocumentBackKey) {
        try {
          await this.cloudinaryService.deleteImage(user.idDocumentBackKey);
        } catch {}
      }
      const result = await this.cloudinaryService.uploadImage(
        backFile,
        `ridejoy/id-docs/${userId}`,
        { allowedFormats: ['jpg', 'jpeg', 'png'] },
      );
      updateData.idDocumentBackKey = result.publicId;
      updateData.idDocumentBackUrl = result.secureUrl;
    }

    await this.userRepo.update(userId, updateData);

    // Upsert IdVerification record for admin review queue
    const frontUrl = updateData.idDocumentFrontUrl ?? user.idDocumentFrontUrl;
    if (frontUrl) {
      const existing = await this.idVerifRepo.findOne({ where: { userId } });
      if (existing) {
        await this.idVerifRepo.update(
          { id: existing.id },
          {
            imageUrl: frontUrl,
            status: 'pending',
            uploadedAt: now,
            reviewedAt: null,
            reviewedByAdminId: null,
            rejectionReason: null,
          },
        );
      } else {
        await this.idVerifRepo.save(
          this.idVerifRepo.create({
            userId,
            imageUrl: frontUrl,
            status: 'pending',
            uploadedAt: now,
          }),
        );
      }
    }

    return {
      frontUploaded: !!frontFile,
      backUploaded: !!backFile,
      uploadedAt: now.toISOString(),
    };
  }

  async getOnboardingStatus(
    userId: string,
  ): Promise<TravelerOnboardingStatusDto> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const profile = await this.travelerProfileRepo.findOne({
      where: { userId },
    });

    const basicProfileSubmitted = !!profile?.profileSubmittedAt;
    const idDocumentsUploaded = !!(
      user.idDocumentFrontUrl && user.idDocumentBackUrl
    );
    const idVerified = user.idVerified;
    const agreementsAccepted = !!(
      profile?.termsAcceptedAt && profile?.privacyAcceptedAt
    );
    const formCompleted = !!profile?.formCompletedAt;

    const steps = [
      user.emailVerified,
      user.phoneVerified,
      basicProfileSubmitted,
      idDocumentsUploaded,
      idVerified,
      agreementsAccepted,
      formCompleted,
    ];
    const percentComplete = Math.round(
      (steps.filter(Boolean).length / steps.length) * 100,
    );

    let nextStep: string | null = null;
    if (!user.emailVerified) nextStep = 'verify_email';
    else if (!user.phoneVerified) nextStep = 'verify_phone';
    else if (!basicProfileSubmitted) nextStep = 'submit_profile';
    else if (!idDocumentsUploaded) nextStep = 'upload_id_docs';
    else if (!idVerified) nextStep = 'await_id_verification';
    else if (!agreementsAccepted) nextStep = 'accept_agreements';
    else if (!formCompleted) nextStep = 'complete_preferences_form';

    return {
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneVerified,
      basicProfileSubmitted,
      idDocumentsUploaded,
      idVerified,
      agreementsAccepted,
      formCompleted,
      percentComplete,
      nextStep,
    };
  }
  /**
   * Resolves a single saved horse by its id.
   *
   * Horses have no table of their own — each one is an element of the untyped
   * `traveler_profiles.horses` jsonb array, carrying an id the app generates
   * client-side. Bookings reference those ids through `saved_horse_id`, which
   * until now a host could read but never resolve into anything.
   *
   * Visibility follows that reference: the owning traveler always sees their
   * own horse, and a host (or an accepted co-host acting for them) sees it only
   * while it is attached to a booking on their own property. Everyone else gets
   * a 404 rather than a 403, so the endpoint can't be used to probe which horse
   * ids exist.
   */
  async getHorseById(
    requesterId: string,
    horseId: string,
  ): Promise<HorseDetailResponseDto> {
    const found = await loadHorsesByIds(this.dataSource, [horseId]);
    const row = found.get(horseId);
    if (!row) throw new NotFoundException('Horse not found');

    if (row.ownerUserId !== requesterId) {
      await this.assertCanViewGuestHorse(requesterId, horseId);
    }

    return this.toHorseDetail(row.ownerUserId, row.horse);
  }

  /**
   * Passes when the requester hosts (or co-hosts) a booking that selected this
   * horse. Throws NotFound rather than Forbidden — see getHorseById.
   */
  private async assertCanViewGuestHorse(
    requesterId: string,
    horseId: string,
  ): Promise<void> {
    const hostRows: Array<{ host_id: string | null }> =
      await this.dataSource.query(
        // Both references count: `booking_horses` is the real list, and
        // `bookings.saved_horse_id` still carries the first horse.
        `SELECT DISTINCT b.host_id
         FROM bookings b
         LEFT JOIN booking_horses bh ON bh.booking_id = b.id
         WHERE b.saved_horse_id = $1 OR bh.horse_id = $1`,
        [horseId],
      );

    const hostIds = hostRows
      .map((r) => r.host_id)
      .filter((id): id is string => !!id);

    if (hostIds.includes(requesterId)) return;

    for (const hostId of hostIds) {
      if (await this.coHostsService.isActiveCoHostOf(requesterId, hostId)) {
        return;
      }
    }

    throw new NotFoundException('Horse not found');
  }

  /**
   * Maps one jsonb horse onto the response shape. The field-picking is shared
   * with the horse embedded in host booking responses (`horse.util.ts`) so the
   * two surfaces cannot describe the same animal differently; this adds only
   * what is specific to the by-id endpoint.
   */
  private toHorseDetail(
    ownerUserId: string,
    horse: Record<string, unknown>,
  ): HorseDetailResponseDto {
    return {
      ...normalizeHorse(horse),
      ownerUserId,
      extra: extraHorseKeys(horse),
    };
  }

  /** The traveler's saved horses, as the app reads them (form answer first, profile second). */
  async getSavedHorses(userId: string): Promise<{ horses: Array<Record<string, unknown>> }> {
    const rows = (await this.dataSource.query(
      `SELECT s.answers->'horses' AS horses
         FROM form_submissions s JOIN forms f ON f.id = s.form_id
        WHERE s.user_id = $1 AND f.profile_type = 'traveler'
          AND jsonb_typeof(s.answers->'horses') = 'array'
        ORDER BY s.updated_at DESC LIMIT 1`,
      [userId],
    )) as Array<{ horses: Array<Record<string, unknown>> }>;
    if (rows[0]?.horses?.length) return { horses: rows[0].horses };
    const profile = await this.travelerProfileRepo.findOne({ where: { userId } });
    return { horses: Array.isArray(profile?.horses) ? profile!.horses : [] };
  }

  /**
   * Replaces the saved horses in both places the app keeps them: the profile
   * column bookings resolve `savedHorseIds` against, and the onboarding form's
   * `horses` answer the app's My Horses screen reads first. Writing only one
   * would leave the app and the website showing different horses.
   */
  async replaceSavedHorses(
    userId: string,
    horses: SavedHorseDto[],
  ): Promise<{ horses: Array<Record<string, unknown>> }> {
    const clean = horses.map((h) => {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(h)) {
        if (typeof v === 'string' ? v.trim() !== '' : v !== undefined && v !== null) {
          out[k] = typeof v === 'string' ? v.trim() : v;
        }
      }
      return out;
    });
    await this.dataSource.transaction(async (em) => {
      const repo = em.getRepository(TravelerProfile);
      const existing = await repo.findOne({ where: { userId } });
      if (existing) {
        existing.horses = clean;
        await repo.save(existing);
      } else {
        await repo.save(repo.create({ userId, horses: clean }));
      }
      await em.query(
        `UPDATE form_submissions s
            SET answers = COALESCE(s.answers, '{}'::jsonb) || jsonb_build_object('horses', $2::jsonb)
           FROM forms f
          WHERE f.id = s.form_id AND f.profile_type = 'traveler' AND s.user_id = $1`,
        [userId, JSON.stringify(clean)],
      );
    });
    return { horses: clean };
  }
}
