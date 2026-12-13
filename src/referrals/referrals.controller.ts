import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Request,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator';
import { ReferralsService } from './referrals.service';
import { ApplyReferralDto } from './dto/apply-referral.dto';
import {
  ApplyReferralResponseDto,
  MyReferralCodeResponseDto,
  ValidateReferralResponseDto,
} from './dto/referral-response.dto';

interface RequestWithUser extends Request {
  user: { id: string };
}

@ApiTags('Referrals')
@Controller('referrals')
export class ReferralsController {
  constructor(private readonly referrals: ReferralsService) {}

  @Get('validate')
  @Public()
  // Unauthenticated code lookup — rate-limited well below the global 100/min so
  // it can't be used to sweep the code space for valid referrers.
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Check a referral code before signup',
    description:
      'Returns whether the code resolves to a referrer. Never errors on an unknown code — check the `valid` flag.',
  })
  @ApiQuery({ name: 'code', required: true, example: 'AB7K2PQR' })
  @ApiResponse({ status: 200, type: ValidateReferralResponseDto })
  validate(@Query('code') code?: string): Promise<ValidateReferralResponseDto> {
    return this.referrals.validateCode(code);
  }

  @Post('apply')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('bearer')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Apply a referral code to the logged-in account',
    description:
      'Post-signup alternative to the `referralCode` field on /auth/register. An account can be referred only once.',
  })
  @ApiResponse({ status: 200, type: ApplyReferralResponseDto })
  @ApiResponse({ status: 400, description: 'Own code, or malformed code' })
  @ApiResponse({ status: 404, description: 'Code not found' })
  @ApiResponse({ status: 409, description: 'Account already referred' })
  apply(
    @Request() req: RequestWithUser,
    @Body() dto: ApplyReferralDto,
  ): Promise<ApplyReferralResponseDto> {
    return this.referrals.applyCode(req.user.id, dto.code);
  }

  @Post('me/code')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Get (or mint) the caller’s own shareable referral code',
    description:
      'Idempotent — returns the existing code if there is one, otherwise generates it. Safe to call on every load of the invite screen.',
  })
  @ApiResponse({ status: 200, type: MyReferralCodeResponseDto })
  myCode(@Request() req: RequestWithUser): Promise<MyReferralCodeResponseDto> {
    return this.referrals.ensureMyCode(req.user.id);
  }
}
