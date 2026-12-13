import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CancellationPoliciesService } from './cancellation-policies.service';
import { SubmitCancellationPolicyDto } from './dto/submit-cancellation-policy.dto';
import { SetCancellationPresetDto } from './dto/set-cancellation-preset.dto';

@ApiTags('Host Cancellation Policies')
@Controller('host/listings/:listingId/cancellation-policy')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HostCancellationPoliciesController {
  constructor(private readonly service: CancellationPoliciesService) {}

  @Get()
  @ApiOperation({
    summary: "Get this listing's cancellation policy state",
    description:
      '`mode` is `custom` only while an approved policy is attached; otherwise `preset` and the legacy ' +
      '`flexible`/`moderate`/`strict` window applies. `pending` is the open submission awaiting admin ' +
      'review, if any, and `history` is every version ever submitted, newest first.',
  })
  @ApiParam({ name: 'listingId', type: String })
  @ApiResponse({ status: 200, description: 'Policy state for the listing' })
  @ApiResponse({ status: 404, description: 'Listing not found' })
  get(
    @Param('listingId', ParseUUIDPipe) listingId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.service.getForListing(listingId, userId);
  }

  @Post()
  @ApiOperation({
    summary: 'Submit a cancellation policy for review',
    description:
      'Creates a new version in `pending` and sends it to the admin review queue. It does NOT take ' +
      'effect until an admin approves it — the currently approved policy (or the preset) keeps ' +
      'applying until then, and bookings already taken keep the terms they were taken under. ' +
      'Returns 409 if a submission is already awaiting review; edit or withdraw that one instead.',
  })
  @ApiParam({ name: 'listingId', type: String })
  @ApiResponse({ status: 201, description: 'Submitted for review' })
  @ApiResponse({ status: 409, description: 'A submission is already open' })
  submit(
    @Param('listingId', ParseUUIDPipe) listingId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: SubmitCancellationPolicyDto,
  ) {
    return this.service.submitForListing(listingId, userId, dto);
  }

  @Patch('pending')
  @ApiOperation({
    summary: 'Edit the submission awaiting review',
    description:
      'Replaces the tiers and notes on the open submission and resets its place in the review queue. ' +
      'An approved policy cannot be edited — submit a new version instead.',
  })
  @ApiParam({ name: 'listingId', type: String })
  @ApiResponse({ status: 200, description: 'Submission updated' })
  @ApiResponse({ status: 404, description: 'No submission awaiting review' })
  updatePending(
    @Param('listingId', ParseUUIDPipe) listingId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: SubmitCancellationPolicyDto,
  ) {
    return this.service.updateListingPending(listingId, userId, dto);
  }

  @Delete('pending')
  @ApiOperation({
    summary: 'Withdraw the submission awaiting review',
    description:
      'Removes it from the admin queue. Any previously approved policy stays in force.',
  })
  @ApiParam({ name: 'listingId', type: String })
  @ApiResponse({ status: 200, description: 'Submission withdrawn' })
  @ApiResponse({ status: 404, description: 'No submission awaiting review' })
  withdrawPending(
    @Param('listingId', ParseUUIDPipe) listingId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.service.withdrawListingPending(listingId, userId);
  }

  @Put('preset')
  @ApiOperation({
    summary: 'Override this listing with a standard policy',
    description:
      'Sets one of the three RideJoy windows on this listing only, replacing whatever it was ' +
      'following. Takes effect immediately — a standard policy needs no review. Bookings already ' +
      'taken are unaffected: they keep the terms they were taken under.',
  })
  @ApiParam({ name: 'listingId', type: String })
  @ApiResponse({ status: 200, description: 'Override applied' })
  setPreset(
    @Param('listingId', ParseUUIDPipe) listingId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: SetCancellationPresetDto,
  ) {
    return this.service.setListingPreset(listingId, userId, dto.preset);
  }

  @Delete('override')
  @ApiOperation({
    summary: 'Follow the account policy again',
    description:
      "Clears this listing's override and re-freezes it on the host's account default as it " +
      'stands now. Returns 409 if the listing is already following the account default.',
  })
  @ApiParam({ name: 'listingId', type: String })
  @ApiResponse({ status: 200, description: 'Now following the account default' })
  @ApiResponse({ status: 409, description: 'Listing already inherits' })
  clearOverride(
    @Param('listingId', ParseUUIDPipe) listingId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.service.clearListingOverride(listingId, userId);
  }
}
