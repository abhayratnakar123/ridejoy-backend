import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { ContactChangeService } from './contact-change.service';
import { ContactChangeController } from './contact-change.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { ReferralCodeModule } from '../../referrals/referral-code.module';
import { RefreshToken } from './entities/refresh-token.entity';
import { OtpCode } from './entities/otp-code.entity';
import { EmailVerificationToken } from './entities/email-verification-token.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { TermsAcceptance } from './entities/terms-acceptance.entity';
import { ContactChangeRequest } from './entities/contact-change-request.entity';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { IdVerification } from '../../verifications/entities/id-verification.entity';
import { TwilioModule } from '../../services/twilio/twilio.module';
import { EmailModule } from '../../services/email/email.module';
import { PushModule } from '../../services/push/push.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      Role,
      UserRole,
      RefreshToken,
      OtpCode,
      EmailVerificationToken,
      PasswordResetToken,
      TermsAcceptance,
      ContactChangeRequest,
      BusinessProfile,
      IdVerification,
    ]),
    PassportModule,
    JwtModule.register({
      secret: process.env.JWT_ACCESS_SECRET || 'default-secret',
      signOptions: {
        expiresIn: 900000,
      },
    }),
    TwilioModule,
    EmailModule,
    // Logout unregisters this device's push token alongside the session.
    PushModule,
    ReferralCodeModule,
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 100,
      },
    ]),
  ],
  controllers: [AuthController, ContactChangeController],
  providers: [
    AuthService,
    ContactChangeService,
    JwtStrategy,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
  exports: [AuthService, ContactChangeService],
})
export class AuthModule {}
