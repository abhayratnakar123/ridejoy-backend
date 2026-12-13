import {
  Injectable,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { S3Service } from '../../services/s3/s3.service';
import { SubmitBusinessHostDto } from './dto/submit-business-host.dto';
import { BusinessHostResponseDto } from './dto/business-host-response.dto';
import { AdditionalContactDto } from './dto/business-host-response.dto';
import {
  TERMS_VERSION,
  PRIVACY_VERSION,
} from '../host-profile/constants/document-versions';
import { ErrorMessages } from '../../common/constants/error-messages.constants';
import { BusinessHost } from './entities/business-host.entity';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { FormSubmission } from '../forms/entities/form-submission.entity';
import { CoHost } from '../cohosts/entities/co-host.entity';

@Injectable()
export class BusinessHostService {
  private readonly logger = new Logger(BusinessHostService.name);
  private readonly s3Bucket: string;

  constructor(
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(BusinessHost)
    private readonly businessHostRepo: Repository<BusinessHost>,
    @InjectRepository(Role) private readonly roleRepo: Repository<Role>,
    @InjectRepository(UserRole)
    private readonly userRoleRepo: Repository<UserRole>,
    @InjectRepository(FormSubmission)
    private readonly formSubmissionRepo: Repository<FormSubmission>,
    @InjectRepository(CoHost)
    private readonly coHostRepo: Repository<CoHost>,
    private s3Service: S3Service,
  ) {
    this.s3Bucket =
      process.env.S3_BUSINESS_DOCS_BUCKET || 'ridejoy-business-docs-dev';
  }

  async submitBusinessProfile(
    userId: string,
    dto: SubmitBusinessHostDto,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<BusinessHostResponseDto> {
    // Check if user exists (with roles)
    const user = await this.userRepo.findOne({
      where: { id: userId },
      relations: ['userRoles', 'userRoles.role'],
    });

    if (!user) {
      throw new NotFoundException(ErrorMessages.AUTH_USER_NOT_FOUND);
    }

    // Check if business profile already exists
    const existingProfile = await this.businessHostRepo.findOne({
      where: { userId },
    });

    const now = new Date();

    if (existingProfile) {
      // Update existing profile
      await this.businessHostRepo.update(
        { userId },
        {
          businessName: dto.businessName,
          businessPhone: dto.businessPhone,
          businessEmail: dto.businessEmail,
          businessAddressStreet1: dto.businessAddressStreet1,
          businessAddressStreet2: dto.businessAddressStreet2,
          businessAddressCity: dto.businessAddressCity,
          businessAddressState: dto.businessAddressState,
          businessAddressZipcode: dto.businessAddressZipcode,
          businessAddressLatitude: dto.businessAddressLatitude,
          businessAddressLongitude: dto.businessAddressLongitude,
          additionalContactName: dto.additionalContactName,
          additionalContactTitle: dto.additionalContactTitle,
          additionalContactEmail: dto.additionalContactEmail,
          additionalContactPhone: dto.additionalContactPhone,
          representativeName: dto.representativeName,
          representativeTitle: dto.representativeTitle,
          representativeEmail: dto.representativeEmail,
          representativePhone: dto.representativePhone,
          businessLicenseNumber: dto.businessLicenseNumber,
          businessLicenseExpiry: dto.businessLicenseExpiry
            ? new Date(dto.businessLicenseExpiry)
            : null,
          termsVersion: dto.termsVersion || TERMS_VERSION,
          privacyVersion: dto.privacyVersion || PRIVACY_VERSION,
          hostAgreementVersion: dto.hostAgreementVersion || null,
          updatedAt: now,
        },
      );

      const updatedProfile = await this.businessHostRepo.findOne({
        where: { userId },
      });

      this.logger.log(`Business profile updated for user: ${userId}`);

      return this.mapToResponseDto(updatedProfile!);
    }

    // Create business host profile
    const businessHost = this.businessHostRepo.create({
      userId,
      businessName: dto.businessName,
      businessPhone: dto.businessPhone,
      businessEmail: dto.businessEmail,
      businessAddressStreet1: dto.businessAddressStreet1,
      businessAddressStreet2: dto.businessAddressStreet2,
      businessAddressCity: dto.businessAddressCity,
      businessAddressState: dto.businessAddressState,
      businessAddressZipcode: dto.businessAddressZipcode,
      businessAddressLatitude: dto.businessAddressLatitude,
      businessAddressLongitude: dto.businessAddressLongitude,
      additionalContactName: dto.additionalContactName,
      additionalContactTitle: dto.additionalContactTitle,
      additionalContactEmail: dto.additionalContactEmail,
      additionalContactPhone: dto.additionalContactPhone,
      representativeName: dto.representativeName,
      representativeTitle: dto.representativeTitle,
      representativeEmail: dto.representativeEmail,
      representativePhone: dto.representativePhone,
      businessLicenseNumber: dto.businessLicenseNumber,
      businessLicenseExpiry: dto.businessLicenseExpiry
        ? new Date(dto.businessLicenseExpiry)
        : null,
      termsAcceptedAt: dto.termsVersion ? now : null,
      termsVersion: dto.termsVersion || TERMS_VERSION,
      privacyAcceptedAt: dto.privacyVersion ? now : null,
      privacyVersion: dto.privacyVersion || PRIVACY_VERSION,
      hostAgreementAcceptedAt: dto.hostAgreementVersion ? now : null,
      hostAgreementVersion: dto.hostAgreementVersion || null,
      businessProfileCompletedAt: now,
    });

    await this.businessHostRepo.save(businessHost);

    // Update user to set hostType to 'business' and add 'host' role
    const currentRoles = user.userRoles.map((ur) => ur.role.name);
    const hasHostRole = currentRoles.includes('host');

    if (!hasHostRole) {
      const hostRole = await this.roleRepo.findOne({
        where: { name: 'host' },
      });

      // Update hostType
      await this.userRepo.update({ id: userId }, { hostType: 'business' });

      if (hostRole) {
        const userRole = this.userRoleRepo.create({
          userId,
          roleId: hostRole.id,
        });
        await this.userRoleRepo.save(userRole);
      }
    } else {
      await this.userRepo.update({ id: userId }, { hostType: 'business' });
    }

    this.logger.log(`Business profile submitted for user: ${userId}`);

    const responseDto = this.mapToResponseDto(businessHost);

    // Fetch form submission linked to this business
    const formSubmission = await this.formSubmissionRepo
      .createQueryBuilder('submission')
      .innerJoin('submission.form', 'form')
      .where('submission.business_id = :businessId', { businessId: businessHost.id })
      .andWhere('form.profileType = :profileType', { profileType: 'business' })
      .orderBy('submission.updatedAt', 'DESC')
      .getOne();

    if (formSubmission) {
      responseDto.formAnswers = formSubmission.answers as Record<string, any>;
    }

    return responseDto;
  }

  async getBusinessProfile(
    userId: string,
  ): Promise<BusinessHostResponseDto | null> {
    // Try to find the business owned by this user
    let businessHost = await this.businessHostRepo.findOne({
      where: { userId },
    });

    // Track the actual owner userId for fetching user fields
    let ownerUserId = userId;

    // If not found as owner, check if user is an accepted co-host
    if (!businessHost) {
      const coHostRecord = await this.coHostRepo.findOne({
        where: { coHostUserId: userId, status: 'ACCEPTED' },
      });

      if (coHostRecord) {
        businessHost = await this.businessHostRepo.findOne({
          where: { id: coHostRecord.businessId },
        });
        if (businessHost) ownerUserId = businessHost.userId;
      }
    }

    if (!businessHost) {
      return null;
    }

    // Fetch the owner user to get hostType and checkrStatus
    const user = await this.userRepo.findOne({ where: { id: ownerUserId } });

    // Fetch form submission linked to this business
    const formSubmission = await this.formSubmissionRepo
      .createQueryBuilder('submission')
      .innerJoin('submission.form', 'form')
      .where('submission.business_id = :businessId', { businessId: businessHost.id })
      .andWhere('form.profileType = :profileType', { profileType: 'business' })
      .orderBy('submission.updatedAt', 'DESC')
      .getOne();

    const responseDto = this.mapToResponseDto(businessHost, user ?? undefined);

    if (formSubmission) {
      responseDto.formAnswers = formSubmission.answers as Record<string, any>;
      responseDto.formStatus = formSubmission.status;
    }

    return responseDto;
  }

  async uploadBusinessDocument(
    userId: string,
    file: Buffer,
    contentType: string,
  ): Promise<{ documentUrl: string }> {
    const businessHost = await this.businessHostRepo.findOne({
      where: { userId },
    });

    if (!businessHost) {
      throw new NotFoundException('Business profile not found');
    }

    // Validate file type
    const allowedMimeTypes = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowedMimeTypes.includes(contentType)) {
      throw new ConflictException(ErrorMessages.HOST_PROFILE_INVALID_FILE_TYPE);
    }

    // Validate file size (max 10MB for business documents)
    const maxSize = 10 * 1024 * 1024; // 10MB
    if (file.length > maxSize) {
      throw new ConflictException('File size exceeds 10MB limit');
    }

    // Delete existing document if any
    if (businessHost.businessDocumentKey) {
      await this.s3Service.deleteObject(
        this.s3Bucket,
        businessHost.businessDocumentKey,
      );
    }

    // Upload new document
    const key = `business-docs/${userId}/${Date.now()}-document`;
    await this.s3Service.uploadPrivate({
      bucket: this.s3Bucket,
      key,
      body: file,
      contentType,
    });

    // Update business host record
    await this.businessHostRepo.update(
      { userId },
      {
        businessDocumentKey: key,
        businessDocumentUploadedAt: new Date(),
      },
    );

    this.logger.log(`Business document uploaded for user: ${userId}`);

    return { documentUrl: key };
  }

  private mapToResponseDto(
    businessHost: BusinessHost,
    user?: User,
  ): BusinessHostResponseDto {
    const additionalContact: AdditionalContactDto | null =
      businessHost.additionalContactName ||
      businessHost.additionalContactEmail
        ? {
            name: businessHost.additionalContactName ?? null,
            title: businessHost.additionalContactTitle ?? null,
            email: businessHost.additionalContactEmail ?? null,
            phone: businessHost.additionalContactPhone ?? null,
          }
        : null;

    return {
      id: businessHost.id,
      userId: businessHost.userId,
      hostType: user?.hostType ?? null,
      status: user?.checkrStatus ?? null,
      businessName: businessHost.businessName,
      businessPhone: businessHost.businessPhone ?? undefined,
      businessEmail: businessHost.businessEmail ?? undefined,
      businessAddress: {
        street1: businessHost.businessAddressStreet1 ?? null,
        street2: businessHost.businessAddressStreet2 ?? null,
        city: businessHost.businessAddressCity ?? null,
        state: businessHost.businessAddressState ?? null,
        zipcode: businessHost.businessAddressZipcode ?? null,
        latitude: businessHost.businessAddressLatitude ?? null,
        longitude: businessHost.businessAddressLongitude ?? null,
      },
      additionalContact,
      representativeName: businessHost.representativeName,
      representativeTitle: businessHost.representativeTitle ?? undefined,
      representativeEmail: businessHost.representativeEmail,
      representativePhone: businessHost.representativePhone,
      businessLicenseNumber: businessHost.businessLicenseNumber ?? undefined,
      businessLicenseExpiry: businessHost.businessLicenseExpiry?.toISOString(),
      businessDocumentUploadedAt:
        businessHost.businessDocumentUploadedAt?.toISOString(),
      termsAcceptedAt: businessHost.termsAcceptedAt?.toISOString(),
      termsVersion: businessHost.termsVersion ?? undefined,
      privacyAcceptedAt: businessHost.privacyAcceptedAt?.toISOString(),
      privacyVersion: businessHost.privacyVersion ?? undefined,
      hostAgreementAcceptedAt:
        businessHost.hostAgreementAcceptedAt?.toISOString(),
      hostAgreementVersion: businessHost.hostAgreementVersion ?? undefined,
      businessProfileCompletedAt:
        businessHost.businessProfileCompletedAt?.toISOString(),
      createdAt: businessHost.createdAt.toISOString(),
      updatedAt: businessHost.updatedAt.toISOString(),
    };
  }
}
