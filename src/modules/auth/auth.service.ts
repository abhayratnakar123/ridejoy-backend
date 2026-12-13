import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager, IsNull, Not } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { ReferralCodeService } from '../../referrals/referral-code.service';
import { RefreshToken } from './entities/refresh-token.entity';
import { OtpCode } from './entities/otp-code.entity';
import { EmailVerificationToken } from './entities/email-verification-token.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { IdVerification } from '../../verifications/entities/id-verification.entity';
import { PasswordUtil } from '../../utils/password.util';
import { sha256 } from '../../utils/hash.util';
import { generateRandomToken, generateOtpCode } from '../../utils/tokens.util';
import { TwilioService } from '../../services/twilio/twilio.service';
import { EmailService } from '../../services/email/email.service';
import { PushService } from '../../services/push/push.service';
import {
  emailOtpTemplate,
  resetPasswordTemplate,
  WelcomeAudience,
} from '../../services/email/templates/email-templates';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { SendEmailOtpDto } from './dto/send-email-otp.dto';
import { VerifyEmailOtpDto } from './dto/verify-email-otp.dto';
import { SendOtpDto } from './dto/send-otp.dto';
import { ConfirmOtpDto } from './dto/confirm-otp.dto';
import { RefreshDto } from './dto/refresh.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { ForgotPasswordEmailDto } from './dto/forgot-password-email.dto';
import { ResetPasswordEmailDto } from './dto/reset-password-email.dto';
import { UpdatePasswordDto } from './dto/update-password.dto';
import { AuthResponseDto, UserResponseDto } from './dto/auth-response.dto';
import { InsuranceDto } from '../host-profile/dto/host-profile-response.dto';
import { classToPlain } from 'class-transformer';
import { ErrorMessages } from '../../common/constants/error-messages.constants';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly bcryptCost: number;
  private readonly accessTtl: string;
  private readonly refreshTtl: string;
  private readonly appUrl: string;

  constructor(
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(Role) private readonly roleRepo: Repository<Role>,
    @InjectRepository(UserRole)
    private readonly userRoleRepo: Repository<UserRole>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepo: Repository<RefreshToken>,
    @InjectRepository(OtpCode) private readonly otpRepo: Repository<OtpCode>,
    @InjectRepository(EmailVerificationToken)
    private readonly emailTokenRepo: Repository<EmailVerificationToken>,
    @InjectRepository(PasswordResetToken)
    private readonly passwordResetRepo: Repository<PasswordResetToken>,
    @InjectRepository(BusinessProfile)
    private readonly businessProfileRepo: Repository<BusinessProfile>,
    @InjectRepository(IdVerification)
    private readonly idVerificationRepo: Repository<IdVerification>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly twilioService: TwilioService,
    private readonly emailService: EmailService,
    private readonly referralCodeService: ReferralCodeService,
    private readonly pushService: PushService,
  ) {
    this.bcryptCost = this.configService.get<number>('BCRYPT_COST') || 12;
    this.accessTtl = this.configService.get<string>('JWT_ACCESS_TTL') || '15m';
    this.refreshTtl =
      this.configService.get<string>('JWT_REFRESH_TTL') || '30d';
    this.appUrl =
      this.configService.get<string>('FRONTEND_URL') ||
      'http://192.168.18.69:4000';
  }

  async register(dto: RegisterDto): Promise<AuthResponseDto> {
    // Validate password strength
    const passwordValidation = PasswordUtil.validatePasswordStrength(
      dto.password,
    );
    if (!passwordValidation.valid) {
      throw new BadRequestException(passwordValidation.error);
    }

    // Age gate
    if (dto.dateOfBirth) {
      const dob = new Date(dto.dateOfBirth);
      const minAgeDate = new Date();
      minAgeDate.setFullYear(minAgeDate.getFullYear() - 18);
      if (dob > minAgeDate) {
        throw new BadRequestException(
          ErrorMessages.HOST_PROFILE_AGE_RESTRICTION,
        );
      }
    }

    // Email pre-verify token
    let emailPreVerified = false;
    if (dto.email) {
      if (!dto.emailVerifyToken) {
        throw new BadRequestException(
          'Email must be verified before registration. Use POST /auth/verify-email/send and /auth/verify-email/confirm first.',
        );
      }
      try {
        const payload = this.jwtService.verify(dto.emailVerifyToken);
        if (
          payload.purpose !== 'pre_verify_email' ||
          payload.email !== dto.email
        ) {
          throw new Error('Token mismatch');
        }
        emailPreVerified = true;
      } catch {
        throw new BadRequestException(
          'Invalid or expired email verification token. Please verify your email again.',
        );
      }
    }

    // Phone pre-verify token
    let phonePreVerified = false;
    if (dto.phone) {
      if (!dto.phoneVerifyToken) {
        throw new BadRequestException(
          'Phone must be verified before registration. Use POST /auth/verify-phone/send and /auth/verify-phone/confirm first.',
        );
      }
      try {
        const payload = this.jwtService.verify(dto.phoneVerifyToken);
        if (
          payload.purpose !== 'pre_verify_phone' ||
          payload.phone !== dto.phone
        ) {
          throw new Error('Token mismatch');
        }
        phonePreVerified = true;
      } catch {
        throw new BadRequestException(
          'Invalid or expired phone verification token. Please verify your phone again.',
        );
      }
    }

    if (dto.email) {
      const existingEmail = await this.userRepo.findOne({
        where: { email: dto.email },
      });
      if (existingEmail) {
        throw new ConflictException(ErrorMessages.AUTH_EMAIL_ALREADY_EXISTS);
      }
    }

    if (dto.phone) {
      const existingPhone = await this.userRepo.findOne({
        where: { phone: dto.phone },
      });
      if (existingPhone) {
        throw new ConflictException(ErrorMessages.AUTH_PHONE_ALREADY_EXISTS);
      }
    }

    const passwordHash = await PasswordUtil.hashPassword(
      dto.password,
      this.bcryptCost,
    );
    const userRoles = dto.roles && dto.roles.length > 0 ? dto.roles : null;
    let rolesToAssign: string[] = [];
    if (userRoles) {
      rolesToAssign = userRoles.includes('both')
        ? ['traveler', 'host']
        : userRoles;
    }

    const roleRecords =
      rolesToAssign.length > 0
        ? await this.roleRepo.find({
            where: rolesToAssign.map((name) => ({ name })),
          })
        : [];

    // Note: we intentionally do NOT assign the user their own referral code at
    // signup yet — the referral frontend isn't live, so referral_code stays
    // null until that ships (or an admin assigns one via import). When the
    // referral flow launches, generate one here via referralCodeService.
    const userToSave = this.userRepo.create({
      email: dto.email || null,
      phone: dto.phone || null,
      passwordHash,
      dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
      firstName: dto.firstName ?? null,
      lastName: dto.lastName ?? null,
      emailVerified: emailPreVerified,
      phoneVerified: phonePreVerified,
      userRoles: roleRecords.map((r) => this.userRoleRepo.create({ role: r })),
    });

    const saved = await this.userRepo.save(userToSave);

    // Record the referral edge if a valid code was supplied. A bad or
    // self-referral code is ignored — it must never block a registration.
    await this.referralCodeService.recordReferral(saved.id, dto.referralCode);

    // Re-fetch with full relations for response
    const user = await this.userRepo.findOne({
      where: { id: saved.id },
      relations: ['userRoles', 'userRoles.role'],
    });

    if (!user) {
      throw new Error('User saved but could not be re-fetched');
    }

    this.logger.log(`User registered: ${user.id}`);

    const roles = user.userRoles.map((ur) => ur.role.name);

    this.sendWelcomeEmail(user, roles);

    const tokens = await this.generateTokens(user.id);

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: await this.buildUserResponse(user, roles),
    };
  }

  /**
   * Fire-and-forget welcome email for a freshly registered account.
   *
   * Not awaited on purpose: registration must return the user's tokens at
   * signup speed, and an SMTP timeout must never turn a successful signup into
   * a 500. Failures are logged and dropped. Phone-only signups get nothing —
   * there is no address to send to.
   */
  private sendWelcomeEmail(user: User, roles: string[]): void {
    if (!user.email) return;

    const isHost = roles.includes('host') || roles.includes('co-host');
    const isTraveler = roles.includes('traveler');
    const audience: WelcomeAudience =
      isHost && isTraveler ? 'both' : isHost ? 'host' : 'traveler';

    void this.emailService
      .sendWelcome(user.email, { firstName: user.firstName, audience })
      .catch((err: unknown) =>
        this.logger.error(`Welcome email failed for user ${user.id}`, err),
      );
  }

  async login(dto: LoginDto): Promise<AuthResponseDto> {
    let user: User | null = null;

    if (dto.email) {
      user = await this.userRepo.findOne({
        where: { email: dto.email },
        relations: ['userRoles', 'userRoles.role'],
      });
    } else if (dto.phone) {
      user = await this.userRepo.findOne({
        where: { phone: dto.phone },
        relations: ['userRoles', 'userRoles.role'],
      });
    }

    // Use timing-safe comparison to prevent enumeration
    const dummyHash = await PasswordUtil.hashPassword('dummy', this.bcryptCost);
    const isValid = user
      ? await PasswordUtil.comparePassword(dto.password, user.passwordHash)
      : await PasswordUtil.comparePassword(dto.password, dummyHash);

    if (!user || !isValid) {
      const identifier = dto.email || dto.phone;
      this.logger.warn(`Failed login attempt for: ${identifier}`);
      throw new UnauthorizedException(ErrorMessages.AUTH_INVALID_CREDENTIALS);
    }

    // Check if at least one of email or phone is verified
    if (!user.emailVerified && !user.phoneVerified) {
      throw new UnauthorizedException(ErrorMessages.AUTH_NOT_VERIFIED);
    }

    // Check if user is suspended
    if (user.suspended) {
      throw new UnauthorizedException(ErrorMessages.AUTH_ACCOUNT_SUSPENDED);
    }

    this.logger.log(`User logged in: ${user.id}`);

    const roles = user.userRoles.map((ur) => ur.role.name);

    const tokens = await this.generateTokens(user.id);
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: await this.buildUserResponse(user, roles),
    };
  }

  async verifyEmail(dto: VerifyEmailDto): Promise<void> {
    const tokenHash = dto.token;

    const verificationToken = await this.emailTokenRepo.findOne({
      where: { tokenHash },
      relations: ['user'],
    });

    if (!verificationToken) {
      throw new BadRequestException(ErrorMessages.AUTH_INVALID_TOKEN);
    }

    if (verificationToken.consumedAt) {
      throw new BadRequestException(ErrorMessages.AUTH_INVALID_TOKEN);
    }

    if (verificationToken.expiresAt < new Date()) {
      throw new BadRequestException(ErrorMessages.AUTH_TOKEN_EXPIRED);
    }

    // Mark email as verified
    await this.userRepo.update(verificationToken.userId, {
      emailVerified: true,
    });

    // Mark token as consumed
    await this.emailTokenRepo.update(verificationToken.id, {
      consumedAt: new Date(),
    });

    this.logger.log(`Email verified for user: ${verificationToken.userId}`);
  }

  async sendOtp(dto: SendOtpDto): Promise<{ otp: string | null }> {
    const existingUser = await this.userRepo.findOne({
      where: { phone: dto.phone },
    });
    if (existingUser) {
      throw new ConflictException(ErrorMessages.AUTH_PHONE_ALREADY_EXISTS);
    }

    const code = generateOtpCode();
    const codeHash = sha256(code);
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + 10);

    await this.otpRepo.delete({
      phone: dto.phone,
      userId: IsNull() as any,
      purpose: 'phone_verification',
      consumedAt: IsNull() as any,
    });

    await this.otpRepo.save(
      this.otpRepo.create({
        phone: dto.phone,
        codeHash,
        purpose: 'phone_verification',
        expiresAt,
        attempts: 0,
      }),
    );

    await this.twilioService.sendOtp(dto.phone, code);
    this.logger.log(`Pre-verify phone OTP sent to: ${dto.phone}`);

    // Only return the code outside production (dev/testing convenience). In
    // production the code is delivered solely via SMS — never in the response.
    return { otp: process.env.NODE_ENV === 'production' ? null : code };
  }

  async sendEmailOtp(dto: SendEmailOtpDto): Promise<void> {
    const existingUser = await this.userRepo.findOne({
      where: { email: dto.email },
    });
    if (existingUser) {
      throw new ConflictException(ErrorMessages.AUTH_EMAIL_ALREADY_EXISTS);
    }

    const otpCode = generateOtpCode();
    const codeHash = sha256(otpCode);
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + 10);

    await this.otpRepo.delete({
      email: dto.email,
      userId: IsNull() as any,
      purpose: 'email_verification',
      consumedAt: IsNull() as any,
    });

    await this.otpRepo.save(
      this.otpRepo.create({
        email: dto.email,
        codeHash,
        purpose: 'email_verification',
        expiresAt,
        attempts: 0,
      }),
    );

    await this.emailService.sendEmail(
      dto.email,
      'Your RideJoy verification code',
      emailOtpTemplate(otpCode),
    );
    this.logger.log(`Pre-verify email OTP sent to: ${dto.email}`);
  }

  async verifyEmailOtp(
    dto: VerifyEmailOtpDto,
  ): Promise<{ preVerifyToken: string }> {
    const codeHash = sha256(dto.otp);

    const otp = await this.otpRepo.findOne({
      where: {
        email: dto.email,
        codeHash,
        purpose: 'email_verification',
        consumedAt: IsNull(),
      },
    });

    if (!otp) {
      throw new BadRequestException(ErrorMessages.AUTH_INVALID_OTP);
    }

    if (otp.expiresAt < new Date()) {
      throw new BadRequestException(ErrorMessages.AUTH_OTP_EXPIRED);
    }

    if (otp.attempts >= 5) {
      throw new BadRequestException(ErrorMessages.AUTH_OTP_TOO_MANY_ATTEMPTS);
    }

    // Mark consumed and increment attempts atomically
    await this.dataSource.transaction(async (mgr: EntityManager) => {
      await mgr.update(OtpCode, otp.id, { consumedAt: new Date() });
      await mgr.increment(OtpCode, { id: otp.id }, 'attempts', 1);
    });

    const preVerifyToken = this.jwtService.sign(
      { email: dto.email, purpose: 'pre_verify_email' },
      { expiresIn: '30m' },
    );

    this.logger.log(`Email pre-verified via OTP: ${dto.email}`);
    return { preVerifyToken };
  }

  async confirmOtp(dto: ConfirmOtpDto): Promise<{ preVerifyToken: string }> {
    const codeHash = sha256(dto.code);

    const otp = await this.otpRepo.findOne({
      where: {
        phone: dto.phone,
        codeHash,
        purpose: 'phone_verification',
        consumedAt: IsNull(),
      },
    });

    if (!otp) {
      throw new BadRequestException(ErrorMessages.AUTH_INVALID_OTP);
    }

    if (otp.expiresAt < new Date()) {
      throw new BadRequestException(ErrorMessages.AUTH_OTP_EXPIRED);
    }

    if (otp.attempts >= 5) {
      throw new BadRequestException(ErrorMessages.AUTH_OTP_TOO_MANY_ATTEMPTS);
    }

    // Mark consumed and increment attempts atomically
    await this.dataSource.transaction(async (mgr: EntityManager) => {
      await mgr.update(OtpCode, otp.id, { consumedAt: new Date() });
      await mgr.increment(OtpCode, { id: otp.id }, 'attempts', 1);
    });

    const preVerifyToken = this.jwtService.sign(
      { phone: dto.phone, purpose: 'pre_verify_phone' },
      { expiresIn: '30m' },
    );

    this.logger.log(`Phone pre-verified via OTP: ${dto.phone}`);
    return { preVerifyToken };
  }

  async refresh(
    dto: RefreshDto,
    tokenHash: string,
    tokenId: string,
    familyId: string,
  ): Promise<AuthResponseDto> {
    return this.dataSource.transaction(async (mgr: EntityManager) => {
      // Lock the token row to prevent concurrent rotations
      const storedToken = await mgr
        .getRepository(RefreshToken)
        .createQueryBuilder('rt')
        .setLock('pessimistic_write')
        .where('rt.id = :id', { id: tokenId })
        .getOne();

      if (!storedToken) {
        throw new UnauthorizedException(ErrorMessages.AUTH_INVALID_TOKEN);
      }

      if (storedToken.revokedAt) {
        // Token reuse detection — already revoked
        throw new UnauthorizedException(ErrorMessages.AUTH_INVALID_TOKEN);
      }

      if (storedToken.expiresAt < new Date()) {
        throw new UnauthorizedException(ErrorMessages.AUTH_TOKEN_EXPIRED);
      }

      // Revoke old token
      await mgr.update(RefreshToken, tokenId, {
        revokedAt: new Date(),
        replacedBy: tokenId,
      });

      // Generate new tokens (writes a new refresh_tokens row inside this transaction)
      const tokens = await this.generateTokensWithManager(
        mgr,
        storedToken.userId,
        familyId,
      );

      // Re-fetch user with roles
      const user = await mgr.getRepository(User).findOne({
        where: { id: storedToken.userId },
        relations: ['userRoles', 'userRoles.role'],
      });

      if (!user) {
        throw new UnauthorizedException(ErrorMessages.AUTH_USER_NOT_FOUND);
      }

      const roles = user.userRoles.map((ur) => ur.role.name);

      this.logger.log(`Token refreshed for user: ${storedToken.userId}`);

      return {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        user: await this.buildUserResponse(user, roles),
      };
    });
  }

  /**
   * Revokes this session's refresh token and unregisters the device's push
   * token, so a signed-out handset stops receiving this user's booking and chat
   * notifications (their bodies carry property names, dates and counterparty
   * names). The app can still call `DELETE /devices/:token` itself; doing both
   * is harmless.
   *
   * The push cleanup is best-effort: a failure there must never leave the
   * session un-revoked, which is the part that actually matters for security.
   */
  async logout(
    userId: string,
    tokenHash: string,
    device?: { deviceId?: string | null; token?: string | null },
  ): Promise<void> {
    await this.refreshTokenRepo.update(
      { userId, tokenHash },
      { revokedAt: new Date() },
    );

    if (device?.deviceId || device?.token) {
      try {
        const removed = await this.pushService.removeForDevice(userId, device);
        if (removed > 0) {
          this.logger.log(
            `Unregistered ${removed} device token(s) on logout for user: ${userId}`,
          );
        }
      } catch (err) {
        this.logger.error(
          `Failed to unregister device token on logout for user: ${userId}`,
          err as Error,
        );
      }
    }

    this.logger.log(`User logged out: ${userId}`);
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<void> {
    const user = await this.userRepo.findOne({ where: { phone: dto.phone } });

    // Always return success to prevent enumeration
    if (!user || !user.phone) return;

    await this.generateAndSendOtp(user.id, user.phone);
    this.logger.log(`Password reset OTP sent for user: ${user.id}`);
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const codeHash = sha256(dto.otp);

    const otp = await this.otpRepo.findOne({
      where: {
        phone: dto.phone,
        codeHash,
        purpose: 'phone_verification',
        consumedAt: IsNull(),
        userId: Not(IsNull()),
      },
      relations: ['user'],
    });

    if (!otp) {
      throw new BadRequestException(ErrorMessages.AUTH_INVALID_OTP);
    }

    if (otp.expiresAt < new Date()) {
      throw new BadRequestException(ErrorMessages.AUTH_OTP_EXPIRED);
    }

    if (otp.attempts >= 5) {
      throw new BadRequestException(ErrorMessages.AUTH_OTP_TOO_MANY_ATTEMPTS);
    }

    const passwordValidation = PasswordUtil.validatePasswordStrength(
      dto.newPassword,
    );
    if (!passwordValidation.valid) {
      throw new BadRequestException(passwordValidation.error);
    }

    const passwordHash = await PasswordUtil.hashPassword(
      dto.newPassword,
      this.bcryptCost,
    );

    await this.dataSource.transaction(async (mgr: EntityManager) => {
      await mgr.update(User, otp.userId!, { passwordHash });
      await mgr.update(OtpCode, otp.id, { consumedAt: new Date() });
      await mgr.update(
        RefreshToken,
        { userId: otp.userId! },
        { revokedAt: new Date() },
      );
    });

    this.logger.log(`Password reset completed for user: ${otp.userId}`);
  }

  async forgotPasswordEmail(dto: ForgotPasswordEmailDto): Promise<void> {
    const user = await this.userRepo.findOne({ where: { email: dto.email } });

    if (!user || !user.email) {
      throw new BadRequestException(ErrorMessages.AUTH_USER_NOT_FOUND);
    }

    await this.generateAndSendPasswordResetToken(user.id, user.email);
    this.logger.log(`Password reset email sent for user: ${user.id}`);
  }

  async resetPasswordEmail(dto: ResetPasswordEmailDto): Promise<void> {
    const tokenHash = sha256(dto.token);

    const passwordResetToken = await this.passwordResetRepo.findOne({
      where: { tokenHash },
      relations: ['user'],
    });

    if (!passwordResetToken) {
      throw new BadRequestException(ErrorMessages.AUTH_INVALID_TOKEN);
    }

    if (passwordResetToken.consumedAt) {
      throw new BadRequestException(ErrorMessages.AUTH_INVALID_TOKEN);
    }

    if (passwordResetToken.expiresAt < new Date()) {
      throw new BadRequestException(ErrorMessages.AUTH_TOKEN_EXPIRED);
    }

    const passwordValidation = PasswordUtil.validatePasswordStrength(
      dto.newPassword,
    );
    if (!passwordValidation.valid) {
      throw new BadRequestException(passwordValidation.error);
    }

    const passwordHash = await PasswordUtil.hashPassword(
      dto.newPassword,
      this.bcryptCost,
    );

    await this.dataSource.transaction(async (mgr: EntityManager) => {
      // The token only reaches its owner through their inbox, so redeeming it
      // proves the address. Admin-created hosts rely on this: their invite is
      // a reset link, and login refuses accounts with nothing verified.
      await mgr.update(User, passwordResetToken.userId, {
        passwordHash,
        emailVerified: true,
      });
      await mgr.update(PasswordResetToken, passwordResetToken.id, {
        consumedAt: new Date(),
      });
      await mgr.update(
        RefreshToken,
        { userId: passwordResetToken.userId },
        { revokedAt: new Date() },
      );
    });

    this.logger.log(
      `Password reset completed for user: ${passwordResetToken.userId}`,
    );
  }

  async getMe(userId: string): Promise<UserResponseDto> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      relations: ['userRoles', 'userRoles.role', 'travelerProfile'],
    });

    if (!user) {
      throw new UnauthorizedException(ErrorMessages.AUTH_USER_NOT_FOUND);
    }

    const roles = user.userRoles.map((ur) => ur.role.name);
    return this.buildUserResponse(user, roles);
  }

  async updatePassword(userId: string, dto: UpdatePasswordDto): Promise<void> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
    });

    if (!user) {
      throw new UnauthorizedException(ErrorMessages.AUTH_USER_NOT_FOUND);
    }

    // Verify current password
    const isCurrentPasswordValid = await PasswordUtil.comparePassword(
      dto.currentPassword,
      user.passwordHash,
    );

    if (!isCurrentPasswordValid) {
      throw new BadRequestException('Current password is incorrect');
    }

    // Check if new password is same as current password
    const isSamePassword = await PasswordUtil.comparePassword(
      dto.newPassword,
      user.passwordHash,
    );

    if (isSamePassword) {
      throw new BadRequestException(
        'New password cannot be the same as the current password',
      );
    }

    // Hash new password and update
    const newPasswordHash = await PasswordUtil.hashPassword(
      dto.newPassword,
      this.bcryptCost,
    );

    await this.userRepo.update(userId, {
      passwordHash: newPasswordHash,
    });

    this.logger.log(`Password updated for user: ${userId}`);
  }

  async checkEmail(email: string): Promise<{ exists: boolean }> {
    const user = await this.userRepo.findOne({ where: { email } });
    return { exists: !!user };
  }

  /**
   * Projects the insurance-related columns of a BusinessProfile into the
   * shared InsuranceDto. Returns null when the host has no business profile.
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
   * Serializes a user (with its roles already resolved) into the API response
   * shape, enriching it with the host's insurance details and the status of
   * their latest ID verification submission.
   */
  private async buildUserResponse(
    user: User,
    roles: string[],
  ): Promise<UserResponseDto> {
    const [businessProfile, latestIdVerification] = await Promise.all([
      this.businessProfileRepo.findOne({ where: { userId: user.id } }),
      this.idVerificationRepo.findOne({
        where: { userId: user.id },
        order: { uploadedAt: 'DESC' },
      }),
    ]);

    const response = classToPlain({ ...user, roles }) as UserResponseDto;
    response.insurance = this.buildInsuranceDto(businessProfile);
    response.idVerificationStatus = latestIdVerification?.status ?? null;
    return response;
  }

  private async generateTokens(userId: string, familyId?: string) {
    return this.generateTokensWithManager(
      this.dataSource.manager,
      userId,
      familyId,
    );
  }

  private async generateTokensWithManager(
    mgr: EntityManager,
    userId: string,
    familyId?: string,
  ) {
    const payload = { sub: userId, type: 'access' };
    const refreshPayload = { sub: userId, type: 'refresh' };

    const accessToken = this.jwtService.sign(payload, {
      expiresIn: this.accessTtl as any,
    });
    const refreshTokenRaw = generateRandomToken(64);
    // Note: the refresh token JWT is signed but the raw token is returned to the client
    // and stored hashed in the DB — the JWT wrapper allows expiry validation
    this.jwtService.sign(refreshPayload, { expiresIn: this.refreshTtl as any });
    const refreshTokenHash = sha256(refreshTokenRaw);
    const tokenFamilyId = familyId || generateRandomToken(16);

    const now = new Date();
    const refreshExpiresAt = new Date(
      now.getTime() + this.parseTtlToMs(this.refreshTtl),
    );

    const tokenEntity = mgr.getRepository(RefreshToken).create({
      userId,
      tokenHash: refreshTokenHash,
      familyId: tokenFamilyId,
      expiresAt: refreshExpiresAt,
    });
    await mgr.getRepository(RefreshToken).save(tokenEntity);

    return { accessToken, refreshToken: refreshTokenRaw };
  }

  private async generateAndSendEmailVerification(
    userId: string,
    email: string,
  ) {
    const token = generateRandomToken(32);
    const tokenHash = sha256(token);
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 24);

    await this.emailTokenRepo.save(
      this.emailTokenRepo.create({
        userId,
        tokenHash,
        email,
        expiresAt,
      }),
    );

    const verificationUrl = `${this.appUrl}/api/v1/auth/verify-email?token=${token}`;
    await this.emailService.sendEmailVerification(email, verificationUrl);
    this.logger.log(`Email verification sent to: ${email}`);
  }

  private async generateAndSendOtp(userId: string, phone: string) {
    const code = generateOtpCode();
    const codeHash = sha256(code);
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + 10);

    // Invalidate previous unused OTPs
    await this.otpRepo.update(
      { userId, purpose: 'phone_verification', consumedAt: IsNull() as any },
      { consumedAt: new Date() },
    );

    await this.otpRepo.save(
      this.otpRepo.create({
        userId,
        phone,
        codeHash,
        purpose: 'phone_verification',
        expiresAt,
      }),
    );

    await this.twilioService.sendOtp(phone, code);
    this.logger.log(`OTP sent to: ${phone}`);
  }

  private async generateAndSendPasswordResetToken(
    userId: string,
    email: string,
  ) {
    const token = generateRandomToken(32);
    const tokenHash = sha256(token);
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + 30);

    await this.passwordResetRepo.save(
      this.passwordResetRepo.create({
        userId,
        tokenHash,
        expiresAt,
      }),
    );

    const resetUrl = `${this.appUrl}/reset-password/confirm?token=${token}`;
    await this.emailService.sendEmail(
      email,
      'Reset your RideJoy password',
      resetPasswordTemplate(resetUrl),
    );
    this.logger.log(`Password reset email sent to: ${email}`);
  }

  private parseTtlToMs(ttl: string): number {
    const match = ttl.match(/^(\d+)([smhd])$/);
    if (!match) return 15 * 60 * 1000; // Default 15 minutes

    const value = parseInt(match[1], 10);
    const unit = match[2];

    switch (unit) {
      case 's':
        return value * 1000;
      case 'm':
        return value * 60 * 1000;
      case 'h':
        return value * 60 * 60 * 1000;
      case 'd':
        return value * 24 * 60 * 60 * 1000;
      default:
        return 15 * 60 * 1000;
    }
  }
}
