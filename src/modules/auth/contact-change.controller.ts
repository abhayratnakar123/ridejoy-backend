import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ContactChangeService } from './contact-change.service';
import {
  ContactChangeStatusDto,
  ResendContactChangeDto,
  StartContactChangeDto,
  VerifyContactChangeDto,
} from './dto/change-contact.dto';

/**
 * Change the verified email or phone on an account.
 *
 * Three calls, in order: start → verify-current → verify-new. The account is
 * untouched until the last one succeeds. Changing both means running the flow
 * twice — one request per contact type, and the two can be open at once.
 *
 * Throttles are deliberately tight: every start and resend costs a real SMS or
 * email, and the codes guard a credential that can log in.
 */
@ApiTags('Auth')
@Controller('auth/change-contact')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class ContactChangeController {
  constructor(private readonly contactChange: ContactChangeService) {}

  @Post('start')
  @Throttle({ default: { limit: 5, ttl: 900_000 } })
  @ApiOperation({
    summary: 'Start a contact change — sends a code to the CURRENT contact',
    description:
      'Nothing on the account changes yet. The code goes to the email/phone already registered, to prove the request is yours. Starting again for the same type cancels the previous open request.',
  })
  @ApiResponse({
    status: 201,
    description: 'Request opened, code sent to the current contact',
    type: ContactChangeStatusDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Same as the current value, or no contact of that type on the account yet',
  })
  @ApiResponse({
    status: 409,
    description: 'Another account already uses that email/phone',
  })
  start(
    @CurrentUser('id') userId: string,
    @Body() dto: StartContactChangeDto,
  ): Promise<ContactChangeStatusDto> {
    return this.contactChange.start(userId, dto);
  }

  @Post('verify-current')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({
    summary: 'Verify the code sent to the current contact',
    description:
      'On success a second code is sent to the NEW email/phone. Still nothing written to the account.',
  })
  @ApiResponse({
    status: 200,
    description: 'Current contact proved; code sent to the new one',
    type: ContactChangeStatusDto,
  })
  @ApiResponse({ status: 400, description: 'Wrong, expired, or spent code' })
  verifyCurrent(
    @CurrentUser('id') userId: string,
    @Body() dto: VerifyContactChangeDto,
  ): Promise<ContactChangeStatusDto> {
    return this.contactChange.verifyCurrent(userId, dto);
  }

  @Post('verify-new')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @ApiOperation({
    summary: 'Verify the code sent to the new contact — applies the change',
    description:
      'The only step that writes: the new email/phone lands on the account with its verified flag set.',
  })
  @ApiResponse({ status: 200, description: 'Contact updated' })
  @ApiResponse({ status: 400, description: 'Wrong, expired, or spent code' })
  @ApiResponse({
    status: 409,
    description: 'Another account claimed that email/phone in the meantime',
  })
  verifyNew(
    @CurrentUser('id') userId: string,
    @Body() dto: VerifyContactChangeDto,
  ) {
    return this.contactChange.verifyNew(userId, dto);
  }

  @Post('resend')
  @HttpCode(200)
  @Throttle({ default: { limit: 3, ttl: 300_000 } })
  @ApiOperation({
    summary: 'Resend the code for whichever stage the request is on',
    description:
      'Supersedes the previous code and resets its attempt budget. Five resends per request.',
  })
  @ApiResponse({ status: 200, type: ContactChangeStatusDto })
  resend(
    @CurrentUser('id') userId: string,
    @Body() dto: ResendContactChangeDto,
  ): Promise<ContactChangeStatusDto> {
    return this.contactChange.resend(userId, dto.requestId);
  }

  @Get('active')
  @ApiOperation({
    summary: 'Open change requests',
    description:
      'Lets the app resume a flow the user navigated away from, and shows which stage it is on.',
  })
  @ApiResponse({ status: 200, type: [ContactChangeStatusDto] })
  active(@CurrentUser('id') userId: string): Promise<ContactChangeStatusDto[]> {
    return this.contactChange.listActive(userId);
  }

  @Delete(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Abandon an open change request' })
  cancel(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.contactChange.cancel(userId, id);
  }
}
