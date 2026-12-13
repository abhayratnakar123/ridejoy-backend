import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import {
  User,
  HostType,
  StripeConnectStatus,
} from '../../users/entities/user.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { Role } from '../../users/entities/role.entity';
import { TermsAcceptance } from '../auth/entities/terms-acceptance.entity';
import { CheckrReport } from '../../services/checkr/entities/checkr-report.entity';
import { BusinessHost } from '../business-host/entities/business-host.entity';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { IdVerification } from '../../verifications/entities/id-verification.entity';
import { CheckrService } from '../../services/checkr/checkr.service';
import { CloudinaryService } from '../../services/cloudinary/cloudinary.service';
import { AccountErasureService } from '../../account-deletion-log/account-erasure.service';
import { SubmitHostProfileDto } from './dto/submit-host-profile.dto';
import { UpdateHostProfileDto } from './dto/update-host-profile.dto';
import {
  HostProfileResponseDto,
  PublicHostProfileDto,
  PublicBusinessProfileDto,
  AddressDto,
  AgreementsDto,
  InsuranceDto,
  HostCancellationPolicyDto,
  PublicCancellationPolicyDto,
  CancellationPolicyDto,
} from './dto/host-profile-response.dto';
import {
  CancellationPolicy,
  CancellationPolicyScope,
  CancellationPolicyStatus,
} from '../cancellation-policies/entities/cancellation-policy.entity';
import {
  OnboardingStatusDto,
  OnboardingStepsDto,
} from './dto/onboarding-status.dto';
import { UploadIdDocsResponseDto } from './dto/upload-id-docs-response.dto';
import {
  TERMS_VERSION,
  PRIVACY_VERSION,
  BACKGROUND_CHECK_CONSENT_VERSION,
} from './constants/document-versions';
import { ErrorMessages } from '../../common/constants/error-messages.constants';
import {
  MessagingAvailabilityResponseDto,
  SetMessagingAvailabilityDto,
} from './dto/messaging-availability.dto';
import {
  isAvailableToMessage,
  todayUtc,
} from '../../utils/messaging-availability.util';

@Injectable()
export class HostProfileService {
  private readonly logger = new Logger(HostProfileService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(UserRole)
    private readonly userRoleRepo: Repository<UserRole>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(TermsAcceptance)
    private readonly termsRepo: Repository<TermsAcceptance>,
    @InjectRepository(CheckrReport)
    private readonly checkrReportRepo: Repository<CheckrReport>,
    @InjectRepository(BusinessHost)
    private readonly businessHostRepo: Repository<BusinessHost>,
    @InjectRepository(BusinessProfile)
    private readonly businessProfileRepo: Repository<BusinessProfile>,
    @InjectRepository(IdVerification)
    private readonly idVerifRepo: Repository<IdVerification>,
    // Registered on this module rather than importing CancellationPoliciesModule,
    // which pulls in PropertiesModule and the host policy controllers.
    @InjectRepository(CancellationPolicy)
    private readonly cancellationPolicyRepo: Repository<CancellationPolicy>,
    private checkrService: CheckrService,
    private cloudinaryService: CloudinaryService,
    private readonly erasure: AccountErasureService,
  ) {}

  async submitHostProfile(
    userId: string,
    dto: SubmitHostProfileDto,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<HostProfileResponseDto> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      relations: ['userRoles', 'userRoles.role'],
    });

    if (!user) {
      throw new NotFoundException(ErrorMessages.AUTH_USER_NOT_FOUND);
    }

    if (!user.emailVerified || !user.phoneVerified) {
      throw new ForbiddenException(ErrorMessages.AUTH_NOT_VERIFIED);
    }

    const currentRoles = user.userRoles.map((ur) => ur.role.name);
    const hasHostRole = currentRoles.includes('host');

    const now = new Date();

    const profileData: Partial<User> = {
      firstName: dto.firstName,
      lastName: dto.lastName,
      preferredName: dto.preferredName,
      profilePhotoUrl: dto.profilePhotoUrl,
      addressStreet1: dto.addressStreet1,
      addressStreet2: dto.addressStreet2,
      addressCity: dto.addressCity,
      addressState: dto.addressState,
      addressZipcode: dto.addressZipcode,
      addressLatitude: dto.latitude,
      addressLongitude: dto.longitude,
      idNumber: dto.idNumber,
      idType: dto.idType,
      hostSince: user.hostSince || now,
      termsAcceptedAt: now,
      termsVersion: TERMS_VERSION,
      privacyAcceptedAt: now,
      privacyVersion: PRIVACY_VERSION,
      backgroundCheckConsentedAt: now,
    };

    await this.userRepo.update(userId, profileData);

    if (!hasHostRole) {
      const hostRole = await this.roleRepo.findOne({ where: { name: 'host' } });
      if (hostRole) {
        const existingUserRole = await this.userRoleRepo.findOne({
          where: { userId, roleId: hostRole.id },
        });
        if (!existingUserRole) {
          await this.userRoleRepo.save(
            this.userRoleRepo.create({ userId, roleId: hostRole.id }),
          );
        }
      }
    }

    // Upsert terms acceptance records
    await this.upsertTermsAcceptance(
      userId,
      'terms',
      TERMS_VERSION,
      ipAddress,
      userAgent,
    );
    await this.upsertTermsAcceptance(
      userId,
      'privacy',
      PRIVACY_VERSION,
      ipAddress,
      userAgent,
    );
    await this.upsertTermsAcceptance(
      userId,
      'background_check_consent',
      BACKGROUND_CHECK_CONSENT_VERSION,
      ipAddress,
      userAgent,
    );

    await this.computeHostProfileCompletedAt(userId);

    return this.getHostProfile(userId);
  }

  /**
   * Projects the insurance-related columns of a BusinessProfile into the
   * shared InsuranceDto. Returns null when the host has no business profile yet.
   */
  private buildInsuranceDto(
    businessProfile: BusinessProfile | null,
  ): InsuranceDto | null {
    if (!businessProfile) return null;
    return {
      hasOwnInsurance: businessProfile.hasOwnInsurance ?? null,
      documentUrl: businessProfile.insuranceDocumentKey ?? null,
      company: businessProfile.insuranceCompany ?? null,
      policyNumber: businessProfile.insurancePolicyNumber ?? null,
      verificationStatus: businessProfile.insuranceVerificationStatus,
      rejectionReason: businessProfile.insuranceRejectionReason ?? null,
      verifiedAt: businessProfile.insuranceVerifiedAt?.toISOString() ?? null,
    };
  }

  /**
   * The host's account-wide cancellation default, as the host sees it.
   *
   * Includes the review state, because a host whose custom ladder was rejected
   * has nowhere else to read the reason — and, now that a pending listing
   * policy parks a listing at `pending_review`, "why is my policy not live" is
   * a question they will actually be asking.
   *
   * `preset` is always meaningful: it is what applies while a custom default
   * is pending or after one is rejected.
   */
  private async buildOwnCancellationPolicy(
    user: User,
  ): Promise<HostCancellationPolicyDto> {
    const [active, pending, lastRejected] = await Promise.all([
      user.defaultCancellationPolicyId
        ? this.cancellationPolicyRepo.findOne({
            where: {
              id: user.defaultCancellationPolicyId,
              status: CancellationPolicyStatus.approved,
            },
          })
        : Promise.resolve(null),
      this.cancellationPolicyRepo.findOne({
        where: {
          hostId: user.id,
          scope: CancellationPolicyScope.host,
          status: CancellationPolicyStatus.pending,
        },
      }),
      this.cancellationPolicyRepo.findOne({
        where: {
          hostId: user.id,
          scope: CancellationPolicyScope.host,
          status: CancellationPolicyStatus.rejected,
        },
        order: { version: 'DESC' },
      }),
    ]);

    return {
      mode: active ? 'custom' : 'preset',
      preset: user.defaultCancellationPreset ?? 'flexible',
      active: active ? this.toPolicyDto(active) : null,
      pending: pending ? this.toPolicyDto(pending) : null,
      rejectionReason: lastRejected?.rejectionReason ?? null,
    };
  }

  /** Approved terms only — never a pending proposal, never a rejection reason. */
  private async buildPublicCancellationPolicy(
    user: User,
  ): Promise<PublicCancellationPolicyDto> {
    const active = user.defaultCancellationPolicyId
      ? await this.cancellationPolicyRepo.findOne({
          where: {
            id: user.defaultCancellationPolicyId,
            status: CancellationPolicyStatus.approved,
          },
        })
      : null;

    return {
      mode: active ? 'custom' : 'preset',
      preset: user.defaultCancellationPreset ?? 'flexible',
      tiers: active?.tiers ?? null,
      notes: active?.notes ?? null,
      nonRefundableDepositCents: active?.nonRefundableDepositCents ?? 0,
    };
  }

  private toPolicyDto(policy: CancellationPolicy): CancellationPolicyDto {
    return {
      id: policy.id,
      version: policy.version,
      status: policy.status,
      tiers: policy.tiers,
      notes: policy.notes,
      nonRefundableDepositCents: policy.nonRefundableDepositCents,
      submittedAt: policy.submittedAt?.toISOString() ?? null,
      reviewedAt: policy.reviewedAt?.toISOString() ?? null,
      rejectionReason: policy.rejectionReason,
    };
  }

  async getHostProfile(userId: string): Promise<HostProfileResponseDto> {
    const [user, businessProfile] = await Promise.all([
      this.userRepo.findOne({ where: { id: userId } }),
      this.businessProfileRepo.findOne({ where: { userId } }),
    ]);

    if (!user) {
      throw new NotFoundException(ErrorMessages.AUTH_USER_NOT_FOUND);
    }

    const address: AddressDto = {
      street1: user.addressStreet1 || null,
      street2: user.addressStreet2 || null,
      city: user.addressCity || null,
      state: user.addressState || null,
      zipcode: user.addressZipcode || null,
      latitude: user.addressLatitude || null,
      longitude: user.addressLongitude || null,
    };

    const agreements: AgreementsDto = {
      terms: {
        accepted: !!user.termsAcceptedAt,
        version: user.termsVersion || null,
        acceptedAt: user.termsAcceptedAt?.toISOString() || null,
      },
      privacy: {
        accepted: !!user.privacyAcceptedAt,
        version: user.privacyVersion || null,
        acceptedAt: user.privacyAcceptedAt?.toISOString() || null,
      },
      backgroundCheck: {
        consented: !!user.backgroundCheckConsentedAt,
        consentedAt: user.backgroundCheckConsentedAt?.toISOString() || null,
      },
    };

    return {
      id: user.id,
      email: user.email || '',
      phone: user.phone || '',
      firstName: user.firstName || null,
      lastName: user.lastName || null,
      preferredName: user.preferredName || null,
      profilePhotoUrl: user.profilePhotoUrl || null,
      address,
      idDocumentsUploaded: !!(
        user.idDocumentFrontUrl && user.idDocumentBackUrl
      ),
      idVerified: user.idVerified,
      idDocumentsUploadedAt: user.idDocumentsUploadedAt?.toISOString() || null,
      idNumber: user.idNumber || null,
      idType: user.idType || null,
      hostSince: user.hostSince?.toISOString() || null,
      hostProfileCompletedAt:
        user.hostProfileCompletedAt?.toISOString() || null,
      businessId: businessProfile?.id ?? null,
      agreements,
      insurance: this.buildInsuranceDto(businessProfile),
      // The host's account-wide cancellation default, with its review state —
      // a rejected submission has to show its reason somewhere the host looks.
      cancellationPolicy: await this.buildOwnCancellationPolicy(user),
    };
  }

  async getPublicHostProfile(hostId: string): Promise<PublicHostProfileDto> {
    const [user, businessHost, businessProfile] = await Promise.all([
      this.userRepo.findOne({
        where: { id: hostId },
        relations: ['userRoles', 'userRoles.role'],
      }),
      this.businessHostRepo.findOne({ where: { userId: hostId } }),
      this.businessProfileRepo.findOne({ where: { userId: hostId } }),
    ]);

    if (!user || !user.userRoles?.some((ur) => ur.role.name === 'host')) {
      throw new NotFoundException('Host not found');
    }

    let publicBusinessProfile: PublicBusinessProfileDto | null = null;
    if (businessHost || businessProfile) {
      // Travelers see only what helps them choose a stay. Phone, email,
      // street address, exact coordinates, contacts, licence and insurance
      // paperwork stay private: travelers reach hosts through in-app messages.
      publicBusinessProfile = {
        businessName:
          businessHost?.businessName ?? businessProfile?.businessName ?? null,
        businessCity:
          businessHost?.businessAddressCity ??
          businessProfile?.businessCity ??
          null,
        businessState:
          businessHost?.businessAddressState ??
          businessProfile?.businessState ??
          null,
        // Service offerings (from BusinessProfile)
        offersOvernightBoarding:
          businessProfile?.offersOvernightBoarding ?? false,
        offersHumanLodging: businessProfile?.offersHumanLodging ?? false,
        offersHaulInSpot: businessProfile?.offersHaulInSpot ?? false,
        offersLayover: businessProfile?.offersLayover ?? false,
        offersGuidedOvernight: businessProfile?.offersGuidedOvernight ?? false,
        offersGuidedDayOnly: businessProfile?.offersGuidedDayOnly ?? false,
        // Accommodation types (from BusinessProfile)
        rvHookups: businessProfile?.rvHookups ?? false,
        dryRvParking: businessProfile?.dryRvParking ?? false,
        boondocking: businessProfile?.boondocking ?? false,
        noHumanLodging: businessProfile?.noHumanLodging ?? false,
        otherAccommodations: businessProfile?.otherAccommodations ?? null,
        // Amenities (from BusinessProfile)
        feedAndWatering: businessProfile?.feedAndWatering ?? false,
        additionalBedding: businessProfile?.additionalBedding ?? false,
        sharedUseSpaces: businessProfile?.sharedUseSpaces ?? false,
        securitySystems: businessProfile?.securitySystems ?? false,
        ridingAreas: businessProfile?.ridingAreas ?? false,
        ridingOpportunities: businessProfile?.ridingOpportunities ?? [],
        // Insurance (from BusinessProfile)
        hasOwnInsurance: businessProfile?.hasOwnInsurance ?? null,
        insurance: businessProfile
          ? {
              hasOwnInsurance: businessProfile.hasOwnInsurance ?? null,
              verificationStatus:
                businessProfile.insuranceVerificationStatus ?? null,
            }
          : null,
        // Capacity (from BusinessProfile)
        maxGuests: businessProfile?.maxGuests ?? null,
        maxHorses: businessProfile?.maxHorses ?? null,
        maxTrailerSize: businessProfile?.maxTrailerSize ?? null,
      };
    }

    return {
      id: user.id,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      preferredName: user.preferredName ?? null,
      profilePhotoUrl: user.profilePhotoUrl ?? null,
      idVerified: user.idVerified,
      hostSince: user.hostSince?.toISOString() ?? null,
      hostType: user.hostType ?? null,
      availableToMessageToday: isAvailableToMessage(user),
      // Same rule as GET /host/payouts/connect-status.
      payoutsEnabled: user.stripeConnectStatus === StripeConnectStatus.enabled,
      // Returned whenever the business_profiles row exists, which is exactly
      // when GET /traveler/businesses/:id/listings answers for it.
      businessId: businessProfile?.id ?? null,
      businessProfile: publicBusinessProfile,
      // Approved terms only. A traveler must never see a pending proposal or a
      // rejection reason.
      cancellationPolicy: await this.buildPublicCancellationPolicy(user),
    };
  }

  async updateHostProfile(
    userId: string,
    dto: UpdateHostProfileDto,
  ): Promise<HostProfileResponseDto> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      relations: ['userRoles', 'userRoles.role'],
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const updateData: Partial<User> = {};
    if (dto.firstName !== undefined) updateData.firstName = dto.firstName;
    if (dto.lastName !== undefined) updateData.lastName = dto.lastName;
    if (dto.preferredName !== undefined)
      updateData.preferredName = dto.preferredName;
    if (dto.addressStreet1 !== undefined)
      updateData.addressStreet1 = dto.addressStreet1;
    if (dto.addressStreet2 !== undefined)
      updateData.addressStreet2 = dto.addressStreet2;
    if (dto.addressCity !== undefined) updateData.addressCity = dto.addressCity;
    if (dto.addressState !== undefined)
      updateData.addressState = dto.addressState;
    if (dto.addressZipcode !== undefined)
      updateData.addressZipcode = dto.addressZipcode;
    if (dto.latitude !== undefined) updateData.addressLatitude = dto.latitude;
    if (dto.longitude !== undefined)
      updateData.addressLongitude = dto.longitude;
    if (dto.idNumber !== undefined) updateData.idNumber = dto.idNumber;
    if (dto.idType !== undefined) updateData.idType = dto.idType;
    if (dto.profilePhotoUrl !== undefined)
      updateData.profilePhotoUrl = dto.profilePhotoUrl;
    if (dto.hostType !== undefined && dto.hostType !== null)
      updateData.hostType = dto.hostType as HostType;

    // Handle role updates. `both` is a virtual alias for traveler+host, not a
    // storable role — expand it here (mirroring registration in auth.service)
    // and dedupe so it is never persisted literally. Persisting the literal
    // `both` row alongside `host` is what produced contradictory "host, both"
    // role states.
    if (dto.roles !== undefined && dto.roles.length > 0) {
      const expandedRoles = Array.from(
        new Set(
          dto.roles.flatMap((r) => (r === 'both' ? ['traveler', 'host'] : [r])),
        ),
      );

      // Delete existing roles
      await this.userRoleRepo.delete({ userId });

      // Add new roles
      for (const roleName of expandedRoles) {
        const role = await this.roleRepo.findOne({ where: { name: roleName } });
        if (role) {
          await this.userRoleRepo.save(
            this.userRoleRepo.create({ userId, roleId: role.id }),
          );
        }
      }
    }

    if (Object.keys(updateData).length > 0) {
      await this.userRepo.update(userId, updateData);
    }

    return this.getHostProfile(userId);
  }

  async uploadIdDocs(
    userId: string,
    frontFile: Buffer | null,
    backFile: Buffer | null,
    frontContentType: string,
    backContentType: string,
    idNumber?: string,
    idType?: string,
  ): Promise<UploadIdDocsResponseDto> {
    const user = await this.userRepo.findOne({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException(ErrorMessages.AUTH_USER_NOT_FOUND);
    }

    // if (!user.backgroundCheckConsentedAt) {
    //   throw new ForbiddenException(
    //     ErrorMessages.HOST_PROFILE_BACKGROUND_CHECK_CONSENT_REQUIRED,
    //   );
    // }

    if (!user.firstName || !user.addressStreet1) {
      throw new ConflictException(ErrorMessages.HOST_PROFILE_NOT_SUBMITTED);
    }

    const now = new Date();
    const updateData: Partial<User> = {
      idDocumentsUploadedAt: now,
      idVerified: false,
      idVerifiedAt: null,
    };

    if (idNumber !== undefined) updateData.idNumber = idNumber;
    if (idType !== undefined) updateData.idType = idType;

    // Only replace front doc if a new file was provided
    if (frontFile) {
      if (user.idDocumentFrontKey) {
        try {
          await this.cloudinaryService.deleteImage(user.idDocumentFrontKey);
        } catch (err) {
          this.logger.warn(
            `Could not delete old front doc from Cloudinary: ${err}`,
          );
        }
      }
      const frontResult = await this.cloudinaryService.uploadImage(
        frontFile,
        `ridejoy/id-docs/${userId}`,
        { allowedFormats: ['jpg', 'jpeg', 'png'] },
      );
      updateData.idDocumentFrontKey = frontResult.publicId;
      updateData.idDocumentFrontUrl = frontResult.secureUrl;
    }

    // Only replace back doc if a new file was provided
    if (backFile) {
      if (user.idDocumentBackKey) {
        try {
          await this.cloudinaryService.deleteImage(user.idDocumentBackKey);
        } catch (err) {
          this.logger.warn(
            `Could not delete old back doc from Cloudinary: ${err}`,
          );
        }
      }
      const backResult = await this.cloudinaryService.uploadImage(
        backFile,
        `ridejoy/id-docs/${userId}`,
        { allowedFormats: ['jpg', 'jpeg', 'png'] },
      );
      updateData.idDocumentBackKey = backResult.publicId;
      updateData.idDocumentBackUrl = backResult.secureUrl;
    }

    await this.userRepo.update(userId, updateData);

    // Upsert an IdVerification record so it appears in the admin review queue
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

    let backgroundCheckTriggered = false;

    if (user.backgroundCheckConsentedAt) {
      const existingReport = await this.checkrReportRepo.findOne({
        where: {
          userId,
          status: In(['pending', 'processing', 'completed']),
        },
      });

      if (!existingReport) {
        try {
          const { checkrCandidateId, checkrReportId } =
            await this.checkrService.initiateReport(userId);

          await this.checkrReportRepo.save(
            this.checkrReportRepo.create({
              userId,
              checkrCandidateId,
              checkrReportId,
              status: 'pending',
            }),
          );

          await this.userRepo.update(userId, {
            checkrReportId,
            checkrStatus: 'pending',
          });

          backgroundCheckTriggered = true;
          this.logger.log(
            `Checkr report initiated for user ${userId}: ${checkrReportId}`,
          );
        } catch (error) {
          this.logger.error(
            `Failed to initiate Checkr report for user ${userId}:`,
            error,
          );
        }
      }
    }

    await this.computeHostProfileCompletedAt(userId);

    return {
      frontUploaded: !!frontFile,
      backUploaded: !!backFile,
      uploadedAt: now.toISOString(),
      backgroundCheckTriggered,
    };
  }

  async getIdDocsViewUrl(
    userId: string,
  ): Promise<{ frontViewUrl: string; backViewUrl: string }> {
    const user = await this.userRepo.findOne({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException(ErrorMessages.AUTH_USER_NOT_FOUND);
    }

    if (!user.idDocumentFrontUrl || !user.idDocumentBackUrl) {
      throw new NotFoundException(
        ErrorMessages.HOST_PROFILE_ID_DOCS_NOT_UPLOADED,
      );
    }

    return {
      frontViewUrl: user.idDocumentFrontUrl,
      backViewUrl: user.idDocumentBackUrl,
    };
  }

  async verifyIdDocs(
    targetUserId: string,
  ): Promise<{ idVerified: boolean; idVerifiedAt: string }> {
    const user = await this.userRepo.findOne({ where: { id: targetUserId } });

    if (!user) {
      throw new NotFoundException(ErrorMessages.AUTH_USER_NOT_FOUND);
    }

    if (!user.idDocumentFrontUrl || !user.idDocumentBackUrl) {
      throw new BadRequestException(
        ErrorMessages.HOST_PROFILE_ID_DOCS_NOT_UPLOADED,
      );
    }

    const now = new Date();

    await this.userRepo.update(targetUserId, {
      idVerified: true,
      idVerifiedAt: now,
    });

    await this.computeHostProfileCompletedAt(targetUserId);

    return { idVerified: true, idVerifiedAt: now.toISOString() };
  }

  async getOnboardingStatus(userId: string): Promise<OnboardingStatusDto> {
    const user = await this.userRepo.findOne({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException(ErrorMessages.AUTH_USER_NOT_FOUND);
    }

    const [checkrReports, businessHost] = await Promise.all([
      this.checkrReportRepo.find({
        where: { userId },
        order: { createdAt: 'DESC' },
        take: 1,
      }),
      this.businessHostRepo.findOne({ where: { userId } }),
    ]);

    const basicProfileSubmitted = !!(
      user.firstName &&
      user.lastName &&
      user.addressStreet1
    );

    const idDocumentsUploaded = !!(
      user.idDocumentFrontUrl && user.idDocumentBackUrl
    );

    const idVerified = user.idVerified;

    const agreementsAccepted =
      !!user.termsAcceptedAt &&
      !!user.privacyAcceptedAt &&
      !!user.backgroundCheckConsentedAt;

    let backgroundCheckStatus: OnboardingStepsDto['backgroundCheckStatus'] =
      'not_started';
    const latestReport = checkrReports?.[0];

    if (latestReport) {
      if (latestReport.status === 'pending') {
        backgroundCheckStatus = 'pending';
      } else if (latestReport.status === 'processing') {
        backgroundCheckStatus = 'processing';
      } else if (latestReport.status === 'completed') {
        if (latestReport.result === 'clear') {
          backgroundCheckStatus = 'completed_clear';
        } else if (latestReport.result === 'consider') {
          backgroundCheckStatus = 'completed_consider';
        } else {
          backgroundCheckStatus = 'suspended';
        }
      } else if (latestReport.status === 'failed') {
        backgroundCheckStatus = 'failed';
      } else if (latestReport.status === 'suspended') {
        backgroundCheckStatus = 'suspended';
      }
    }

    const stripeConnectStatus = user.stripeConnectStatus as any;

    // Business host specific checks
    const isBusinessHost = user.hostType === 'business';
    const businessProfileSubmitted = !!businessHost;
    const businessDocumentsUploaded =
      !!businessHost?.businessDocumentUploadedAt;

    const steps: OnboardingStepsDto = {
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneVerified,
      basicProfileSubmitted,
      idDocumentsUploaded,
      idVerified,
      agreementsAccepted,
      backgroundCheckStatus,
      stripeConnectStatus,
      taxInfoCollected: false,
    };

    // Add business-specific steps if it's a business host
    if (isBusinessHost) {
      steps.businessProfileSubmitted = businessProfileSubmitted;
      steps.businessDocumentsUploaded = businessDocumentsUploaded;
    }

    const canPublishListings =
      user.emailVerified &&
      user.phoneVerified &&
      basicProfileSubmitted &&
      idDocumentsUploaded &&
      idVerified &&
      agreementsAccepted &&
      backgroundCheckStatus === 'completed_clear' &&
      stripeConnectStatus === 'enabled' &&
      (!isBusinessHost ||
        (businessProfileSubmitted && businessDocumentsUploaded));

    let nextStep: string | null = null;
    if (!canPublishListings) {
      if (!user.emailVerified || !user.phoneVerified) {
        nextStep = 'verify_contact';
      } else if (!basicProfileSubmitted) {
        nextStep = 'submit_profile';
      } else if (isBusinessHost && !businessProfileSubmitted) {
        nextStep = 'submit_business_profile';
      } else if (!idDocumentsUploaded) {
        nextStep = 'upload_id_docs';
      } else if (!idVerified) {
        nextStep = 'await_id_verification';
      } else if (isBusinessHost && !businessDocumentsUploaded) {
        nextStep = 'upload_business_documents';
      } else if (!agreementsAccepted) {
        nextStep = 'accept_agreements';
      } else if (backgroundCheckStatus === 'not_started') {
        nextStep = 'await_background_check';
      } else if (
        backgroundCheckStatus === 'pending' ||
        backgroundCheckStatus === 'processing'
      ) {
        nextStep = 'await_background_check';
      } else if (backgroundCheckStatus === 'completed_consider') {
        nextStep = 'review_background_check';
      } else if (stripeConnectStatus === 'not_started') {
        nextStep = 'complete_stripe_onboarding';
      } else if (stripeConnectStatus === 'pending') {
        nextStep = 'complete_stripe_onboarding';
      }
    }

    // Calculate percent complete
    const totalSteps = isBusinessHost ? 10 : 8; // +1 for idVerified
    const completedSteps = [
      user.emailVerified,
      user.phoneVerified,
      basicProfileSubmitted,
      idDocumentsUploaded,
      idVerified,
      agreementsAccepted,
      backgroundCheckStatus === 'completed_clear',
      stripeConnectStatus === 'enabled',
      isBusinessHost ? businessProfileSubmitted : true,
      isBusinessHost ? businessDocumentsUploaded : true,
    ].filter(Boolean).length;

    const percentComplete = Math.round((completedSteps / totalSteps) * 100);

    return {
      steps,
      canPublishListings,
      nextStep,
      percentComplete,
      hostType: user.hostType || 'individual',
    };
  }

  async retryCheckr(userId: string): Promise<any> {
    const user = await this.userRepo.findOne({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const report = await this.checkrReportRepo.findOne({
      where: {
        userId,
        status: In(['pending', 'processing']),
      },
    });

    if (report) {
      throw new ConflictException(
        ErrorMessages.HOST_PROFILE_CHECKR_ALREADY_ACTIVE,
      );
    }

    const { checkrCandidateId, checkrReportId } =
      await this.checkrService.initiateReport(userId);

    await this.checkrReportRepo.save(
      this.checkrReportRepo.create({
        userId,
        checkrCandidateId,
        checkrReportId,
        status: 'pending',
      }),
    );

    await this.userRepo.update(userId, {
      checkrReportId,
      checkrStatus: 'pending',
    });

    return report;
  }

  async handleCheckrWebhook(
    rawBody: Buffer,
    signature: string,
  ): Promise<{ received: boolean }> {
    const isValid = await this.checkrService.verifyWebhookSignature(
      rawBody,
      signature,
    );

    if (!isValid) {
      throw new ForbiddenException('Invalid signature');
    }

    // Parse only after the signature over the raw bytes has been verified.
    const data = JSON.parse(rawBody.toString('utf8'));
    const checkrReportId = data.id;
    const eventType = data.object;

    if (eventType !== 'report') {
      return { received: true };
    }

    const report = await this.checkrReportRepo.findOne({
      where: { checkrReportId },
    });

    if (!report) {
      return { received: true };
    }

    const status = this.mapCheckrStatus(data.status);
    const result = data.result || null;

    await this.checkrReportRepo.update(report.id, {
      status: status as any,
      result,
      completedAt: data.completed_at ? new Date(data.completed_at) : null,
      rawPayload: data,
    });

    await this.userRepo.update(report.userId, {
      checkrStatus: this.mapCheckrStatusToUserStatus(status, result) as any,
    });

    await this.computeHostProfileCompletedAt(report.userId);

    return { received: true };
  }

  private async computeHostProfileCompletedAt(userId: string): Promise<void> {
    const user = await this.userRepo.findOne({ where: { id: userId } });

    if (!user) return;

    const checkrReports = await this.checkrReportRepo.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: 1,
    });

    const basicProfileSubmitted = !!(
      user.firstName &&
      user.lastName &&
      user.addressStreet1
    );
    const idDocumentsUploaded = !!(
      user.idDocumentFrontUrl && user.idDocumentBackUrl
    );
    const agreementsAccepted =
      !!user.termsAcceptedAt &&
      !!user.privacyAcceptedAt &&
      !!user.backgroundCheckConsentedAt;

    let backgroundCheckClear = false;
    const latestReport = checkrReports[0];
    if (latestReport && latestReport.status === 'completed') {
      backgroundCheckClear = latestReport.result === 'clear';
    }

    const allComplete =
      basicProfileSubmitted &&
      idDocumentsUploaded &&
      user.idVerified &&
      agreementsAccepted &&
      backgroundCheckClear;

    if (allComplete && !user.hostProfileCompletedAt) {
      await this.userRepo.update(userId, {
        hostProfileCompletedAt: new Date(),
      });
    }
  }

  private async upsertTermsAcceptance(
    userId: string,
    documentType: string,
    documentVersion: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<void> {
    const existing = await this.termsRepo.findOne({
      where: { userId, documentType, documentVersion },
    });
    if (!existing) {
      await this.termsRepo.save(
        this.termsRepo.create({
          userId,
          documentType,
          documentVersion,
          ipAddress,
          userAgent,
        }),
      );
    }
  }

  private mapCheckrStatus(status: string): string {
    const statusMap: Record<string, string> = {
      pending: 'pending',
      processing: 'processing',
      clear: 'completed',
      consider: 'completed',
      suspended: 'suspended',
    };
    return statusMap[status] || 'failed';
  }

  private mapCheckrStatusToUserStatus(
    status: string,
    result: string | null,
  ): string {
    if (status === 'completed' && result === 'clear') return 'approved';
    if (status === 'completed' && result === 'consider') return 'pending';
    if (status === 'suspended') return 'rejected';
    if (status === 'failed') return 'rejected';
    return 'pending';
  }

  /** Permanent, shared with admin deletion — see AccountErasureService. */
  async deleteMyAccount(userId: string): Promise<void> {
    await this.erasure.erase(userId, { deletedBy: 'self' });
  }
  /**
   * The host's own view of the switch, for the settings screen.
   */
  async getMessagingAvailability(
    userId: string,
  ): Promise<MessagingAvailabilityResponseDto> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: ['id', 'messagingAvailable', 'messagingAvailabilityDate'],
    });
    if (!user) throw new NotFoundException('User not found');

    const available = isAvailableToMessage(user);
    return {
      availableToMessageToday: available,
      // A lapsed mark is not worth showing — the switch has already reset.
      unavailableOn: available ? null : user.messagingAvailabilityDate,
    };
  }

  /**
   * Flips the switch for a single day.
   *
   * Turning it back on clears the date outright rather than storing
   * `true` + today: that keeps 'never touched it' and 'switched back on'
   * as the same state, so there is only one shape to reason about.
   */
  async setMessagingAvailability(
    userId: string,
    dto: SetMessagingAvailabilityDto,
  ): Promise<MessagingAvailabilityResponseDto> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    if (dto.available) {
      await this.userRepo.update(userId, {
        messagingAvailable: true,
        messagingAvailabilityDate: null,
      });
      return { availableToMessageToday: true, unavailableOn: null };
    }

    const date = dto.date ?? todayUtc();
    await this.userRepo.update(userId, {
      messagingAvailable: false,
      messagingAvailabilityDate: date,
    });
    return {
      availableToMessageToday: isAvailableToMessage({
        messagingAvailable: false,
        messagingAvailabilityDate: date,
      }),
      unavailableOn: date,
    };
  }
}
