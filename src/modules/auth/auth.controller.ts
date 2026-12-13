import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  Request,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiBody,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { JwtRefreshGuard } from './guards/jwt-refresh.guard';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { SendEmailOtpDto } from './dto/send-email-otp.dto';
import { VerifyEmailOtpDto } from './dto/verify-email-otp.dto';
import { SendOtpDto } from './dto/send-otp.dto';
import { ConfirmOtpDto } from './dto/confirm-otp.dto';
import { RefreshDto } from './dto/refresh.dto';
import { LogoutDto } from './dto/logout.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { ForgotPasswordEmailDto } from './dto/forgot-password-email.dto';
import { ResetPasswordEmailDto } from './dto/reset-password-email.dto';
import { CheckEmailDto } from './dto/check-email.dto';
import { UpdatePasswordDto } from './dto/update-password.dto';
import { AuthResponseDto } from './dto/auth-response.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Register a new user' })
  @ApiResponse({
    status: 201,
    description: 'User registered successfully',
    type: AuthResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({
    status: 409,
    description: 'Email or phone already registered',
  })
  @ApiBody({ type: RegisterDto })
  async register(@Body() dto: RegisterDto): Promise<AuthResponseDto> {
    return this.authService.register(dto);
  }

  @Public()
  @Post('verify-email')
  @ApiOperation({ summary: 'Verify email address' })
  @ApiResponse({ status: 200, description: 'Email verified successfully' })
  @ApiResponse({ status: 400, description: 'Invalid or expired token' })
  @ApiBody({ type: VerifyEmailDto })
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<void> {
    return this.authService.verifyEmail(dto);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 300_000 } })
  @Post('verify-email/send')
  @ApiOperation({ summary: 'Send OTP for email verification' })
  @ApiResponse({ status: 200, description: 'OTP sent successfully' })
  @ApiResponse({ status: 429, description: 'Too many requests' })
  @ApiBody({ type: SendEmailOtpDto })
  async sendEmailOtp(@Body() dto: SendEmailOtpDto): Promise<void> {
    return this.authService.sendEmailOtp(dto);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 900_000 } })
  @Post('verify-email/confirm')
  @ApiOperation({ summary: 'Confirm OTP for email verification' })
  @ApiResponse({
    status: 200,
    description: 'Email verified — returns preVerifyToken for use in /register',
    schema: {
      type: 'object',
      properties: { preVerifyToken: { type: 'string' } },
    },
  })
  @ApiResponse({ status: 400, description: 'Invalid or expired OTP' })
  @ApiBody({ type: VerifyEmailOtpDto })
  async verifyEmailOtp(
    @Body() dto: VerifyEmailOtpDto,
  ): Promise<{ preVerifyToken: string }> {
    return this.authService.verifyEmailOtp(dto);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 300_000 } })
  @Post('verify-phone/send')
  @ApiOperation({ summary: 'Send OTP for phone verification' })
  @ApiResponse({
    status: 200,
    description:
      'OTP sent via SMS. The `otp` is echoed in the response only outside production (dev/testing); in production it is `null` and delivered solely by SMS.',
    schema: {
      type: 'object',
      properties: { otp: { type: 'string', nullable: true } },
    },
  })
  @ApiResponse({ status: 429, description: 'Too many requests' })
  @ApiBody({ type: SendOtpDto })
  async sendOtp(@Body() dto: SendOtpDto): Promise<{ otp: string | null }> {
    return this.authService.sendOtp(dto);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 900_000 } })
  @Post('verify-phone/confirm')
  @ApiOperation({ summary: 'Confirm OTP for phone verification' })
  @ApiResponse({
    status: 200,
    description: 'Phone verified — returns preVerifyToken for use in /register',
    schema: {
      type: 'object',
      properties: { preVerifyToken: { type: 'string' } },
    },
  })
  @ApiResponse({ status: 400, description: 'Invalid or expired OTP' })
  @ApiBody({ type: ConfirmOtpDto })
  async confirmOtp(
    @Body() dto: ConfirmOtpDto,
  ): Promise<{ preVerifyToken: string }> {
    return this.authService.confirmOtp(dto);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @Post('login')
  @ApiOperation({ summary: 'Login with email and password' })
  @ApiResponse({
    status: 200,
    description: 'Login successful',
    type: AuthResponseDto,
  })
  @ApiResponse({ status: 401, description: 'Invalid credentials' })
  @ApiBody({ type: LoginDto })
  async login(@Body() dto: LoginDto): Promise<AuthResponseDto> {
    return this.authService.login(dto);
  }

  @Public()
  @Post('refresh')
  @UseGuards(JwtRefreshGuard)
  @ApiOperation({ summary: 'Refresh access token' })
  @ApiResponse({
    status: 200,
    description: 'Token refreshed successfully',
    type: AuthResponseDto,
  })
  @ApiResponse({ status: 401, description: 'Invalid refresh token' })
  @ApiBody({ type: RefreshDto })
  async refresh(
    @Request() req: any,
    @Body() dto: RefreshDto,
  ): Promise<AuthResponseDto> {
    return this.authService.refresh(
      dto,
      req.tokenHash,
      req.tokenId,
      req.familyId,
    );
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Logout user',
    description:
      'Revokes this session. Send `device` (the id used at POST /devices) or `token` in the body to also unregister this handset from push, so it stops receiving this user’s booking and chat notifications. The body is optional — omitting it leaves the device registered.',
  })
  @ApiResponse({ status: 200, description: 'Logout successful' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiBody({ type: LogoutDto, required: false })
  async logout(
    @Request() req: any,
    // Local pipe instead of the global one: logout previously ignored the body
    // entirely, so a client already posting something else here must keep
    // working. `forbidNonWhitelisted: false` strips unknown keys rather than
    // answering 400 and stranding that client in a signed-in state.
    @Body(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: false,
        transform: true,
      }),
    )
    dto: LogoutDto = {},
  ): Promise<void> {
    const tokenHash = req.user?.tokenHash || '';
    return this.authService.logout(req.user.id, tokenHash, {
      deviceId: dto.device,
      token: dto.token,
    });
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 300_000 } })
  @Post('forgot-password')
  @ApiOperation({ summary: 'Request password reset' })
  @ApiResponse({ status: 200, description: 'Password reset email sent' })
  @ApiResponse({ status: 429, description: 'Too many requests' })
  @ApiBody({ type: ForgotPasswordDto })
  async forgotPassword(@Body() dto: ForgotPasswordDto): Promise<void> {
    return this.authService.forgotPassword(dto);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 900_000 } })
  @Post('reset-password')
  @ApiOperation({ summary: 'Reset password with token' })
  @ApiResponse({ status: 200, description: 'Password reset successful' })
  @ApiResponse({ status: 400, description: 'Invalid or expired token' })
  @ApiBody({ type: ResetPasswordDto })
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    return this.authService.resetPassword(dto);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 300_000 } })
  @Post('forgot-password/email')
  @ApiOperation({ summary: 'Request password reset via email' })
  @ApiResponse({ status: 200, description: 'Password reset email sent' })
  @ApiResponse({ status: 429, description: 'Too many requests' })
  @ApiBody({ type: ForgotPasswordEmailDto })
  async forgotPasswordEmail(
    @Body() dto: ForgotPasswordEmailDto,
  ): Promise<void> {
    return this.authService.forgotPasswordEmail(dto);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 900_000 } })
  @Post('reset-password/email')
  @ApiOperation({ summary: 'Reset password via email token' })
  @ApiResponse({ status: 200, description: 'Password reset successful' })
  @ApiResponse({ status: 400, description: 'Invalid or expired token' })
  @ApiBody({ type: ResetPasswordEmailDto })
  async resetPasswordEmail(@Body() dto: ResetPasswordEmailDto): Promise<void> {
    return this.authService.resetPasswordEmail(dto);
  }

  @Public()
  @Post('check-email')
  @ApiOperation({ summary: 'Check if email exists' })
  @ApiResponse({
    status: 200,
    description: 'Email check completed',
    schema: {
      type: 'object',
      properties: {
        exists: { type: 'boolean' },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiBody({ type: CheckEmailDto })
  async checkEmail(@Body() dto: CheckEmailDto): Promise<{ exists: boolean }> {
    return this.authService.checkEmail(dto.email);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Get current user' })
  @ApiResponse({
    status: 200,
    description: 'User data retrieved',
    type: AuthResponseDto,
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async getMe(@CurrentUser('id') userId: string): Promise<AuthResponseDto> {
    const user = await this.authService.getMe(userId);
    return {
      accessToken: '',
      refreshToken: '',
      user,
    };
  }

  @Post('update-password')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Update password' })
  @ApiResponse({ status: 200, description: 'Password updated successfully' })
  @ApiResponse({ status: 400, description: 'Invalid current password' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiBody({ type: UpdatePasswordDto })
  async updatePassword(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdatePasswordDto,
  ): Promise<void> {
    return this.authService.updatePassword(userId, dto);
  }
}
