import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiBody,
} from '@nestjs/swagger';
import { CoHostsService } from './cohosts.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { InviteCoHostDto } from './dto/invite-cohost.dto';
import { AcceptCoHostDto } from './dto/accept-cohost.dto';
import { CoHostResponseDto } from './dto/cohost-response.dto';
import { MyCoHostStatusDto } from './dto/my-cohost-status.dto';

@ApiTags('Co-Hosts')
@Controller('co-hosts')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class CoHostsController {
  constructor(private readonly coHostsService: CoHostsService) {}

  @Post('invite')
  @ApiOperation({ summary: 'Invite a co-host to a business' })
  @ApiResponse({
    status: 201,
    description: 'Invitation sent successfully',
    schema: { example: { success: true, message: 'Invitation sent successfully' } },
  })
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Business not found' })
  @ApiResponse({ status: 409, description: 'Conflict - co-host already exists for this email' })
  @ApiBody({ type: InviteCoHostDto })
  async inviteCoHost(
    @CurrentUser('id') userId: string,
    @Body() dto: InviteCoHostDto,
  ): Promise<{ success: boolean; message: string }> {
    return this.coHostsService.inviteCoHost(userId, dto);
  }

  @Post('accept')
  @ApiOperation({ summary: 'Accept a co-host invitation' })
  @ApiResponse({
    status: 200,
    description: 'Invitation accepted successfully',
    schema: { example: { success: true } },
  })
  @ApiResponse({ status: 400, description: 'Invalid or expired token' })
  @ApiResponse({ status: 403, description: 'Forbidden - wrong email' })
  @ApiBody({ type: AcceptCoHostDto })
  async acceptCoHost(
    @CurrentUser('id') userId: string,
    @CurrentUser('email') userEmail: string,
    @Body() dto: AcceptCoHostDto,
  ): Promise<{ success: boolean }> {
    return this.coHostsService.acceptCoHost(userId, userEmail, dto);
  }

  @Get('my-status')
  @ApiOperation({
    summary:
      'Get all co-host records for the current user (pending + accepted)',
  })
  @ApiResponse({
    status: 200,
    description: 'Co-host status list for current user',
    type: [MyCoHostStatusDto],
  })
  async getMyCoHostStatus(
    @CurrentUser('id') userId: string,
  ): Promise<MyCoHostStatusDto[]> {
    return this.coHostsService.getMyCoHostStatus(userId);
  }

  @Get('check/:token')
  @Public()
  @ApiOperation({ summary: 'Check co-host invitation status by token' })
  @ApiResponse({
    status: 200,
    description: 'Invitation status retrieved',
    schema: {
      example: {
        valid: true,
        email: 'user@example.com',
        userExists: true,
        businessName: 'My Business LLC',
      },
    },
  })
  @ApiResponse({ status: 404, description: 'Invalid or expired token' })
  async checkInvitation(@Param('token') token: string): Promise<{
    valid: boolean;
    email: string | null;
    userExists: boolean;
    businessName?: string | null;
  }> {
    return this.coHostsService.checkInvitationByToken(token);
  }

  @Get(':businessId')
  @ApiOperation({ summary: 'Get all co-hosts for a business' })
  @ApiResponse({
    status: 200,
    description: 'List of all co-hosts for the business',
    type: [CoHostResponseDto],
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Business not found' })
  async getCoHosts(
    @CurrentUser('id') userId: string,
    @Param('businessId') businessId: string,
  ): Promise<CoHostResponseDto[]> {
    return this.coHostsService.getCoHosts(userId, businessId);
  }

  @Delete('invite/:coHostId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel a pending co-host invitation (permanently deletes it)',
    description:
      'Removes the invite record entirely so it no longer appears in any list ' +
      'and the same email can be invited again. Use revoke for an already-' +
      'accepted co-host.',
  })
  @ApiResponse({
    status: 200,
    description: 'Invitation cancelled and removed',
    schema: {
      example: { success: true, message: 'Invitation cancelled and removed' },
    },
  })
  @ApiResponse({ status: 400, description: 'Invitation already accepted' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Invitation not found' })
  async cancelInvite(
    @CurrentUser('id') userId: string,
    @Param('coHostId') coHostId: string,
  ): Promise<{ success: boolean; message: string }> {
    return this.coHostsService.cancelInvite(userId, coHostId);
  }

  @Post('invite/:coHostId/resend')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Resend a pending co-host invitation',
    description:
      'Mints a fresh accept link (invalidating the previous one) and re-sends ' +
      'the invitation email. Use this instead of re-inviting the same email, ' +
      'which is rejected while a pending invite exists.',
  })
  @ApiResponse({
    status: 200,
    description: 'Invitation resent',
    schema: {
      example: { success: true, message: 'Invitation resent successfully' },
    },
  })
  @ApiResponse({ status: 400, description: 'Invitation is not pending' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Invitation not found' })
  async resendInvite(
    @CurrentUser('id') userId: string,
    @Param('coHostId') coHostId: string,
  ): Promise<{ success: boolean; message: string }> {
    return this.coHostsService.resendInvite(userId, coHostId);
  }

  @Delete(':coHostId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Revoke a co-host by their record ID',
    description:
      'Permanently deletes the co-host record (it no longer appears in either ' +
      'co-host list) and strips the co-host role if the user has no other ' +
      'active co-host access. The same email can then be invited again.',
  })
  @ApiResponse({
    status: 200,
    description: 'Co-host revoked and removed',
    schema: {
      example: { success: true, message: 'Co-host access revoked and removed' },
    },
  })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Co-host record not found' })
  async revokeCoHost(
    @CurrentUser('id') userId: string,
    @Param('coHostId') coHostId: string,
  ): Promise<{ success: boolean; message: string }> {
    return this.coHostsService.revokeCoHost(userId, coHostId);
  }
}
