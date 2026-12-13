import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Post,
  Put,
  Request,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CancellationPoliciesService } from './cancellation-policies.service';
import { SubmitCancellationPolicyDto } from './dto/submit-cancellation-policy.dto';
import { SetCancellationPresetDto } from './dto/set-cancellation-preset.dto';

interface RequestWithUser extends Request {
  user: { id: string };
}

/**
 * The host's account-wide cancellation policy — the default every listing they
 * create inherits.
 *
 * Mounted at `hosts/cancellation-policy`, deliberately NOT under
 * `hosts/profile/`: `HostProfileController` declares `GET hosts/profile/:id`
 * with a `ParseUUIDPipe` before its literal routes, so anything nested under
 * `profile/` is shadowed by it unless declared above — a trap the next person
 * to add a route there would not know about.
 *
 * Owner-only by construction: the host id comes from the JWT and is never
 * accepted as a parameter. A co-host can still manage per-listing overrides
 * through the sibling controller, but the account default belongs to the owner
 * — changing it affects every listing they have, including the ones the
 * co-host does not manage.
 */
@ApiTags('Host Cancellation Policy (account)')
@Controller('hosts/cancellation-policy')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HostAccountCancellationPolicyController {
  constructor(private readonly service: CancellationPoliciesService) {}

  @Get()
  @ApiOperation({
    summary: 'Get the account-wide cancellation policy',
    description:
      '`mode` is `custom` while an approved ladder is in force, otherwise `preset`. ' +
      '`pending` is a submission awaiting review and `lastRejected` carries the reason the last ' +
      'one was turned down. `listingCounts` says how many listings still follow this default ' +
      'versus override it, which is what "apply to all" would move.',
  })
  @ApiResponse({ status: 200, description: 'Account policy state' })
  get(@Request() req: RequestWithUser) {
    return this.service.getForHost(req.user.id);
  }

  @Put('preset')
  @ApiOperation({
    summary: 'Choose the standard account policy',
    description:
      'Sets which RideJoy window applies by default. This is also the policy that applies while a ' +
      'custom ladder is under review, and after one is rejected — so setting it does NOT stand ' +
      'down an approved custom policy. Use revert-to-preset for that.',
  })
  @ApiResponse({ status: 200, description: 'Default preset updated' })
  setPreset(
    @Request() req: RequestWithUser,
    @Body() dto: SetCancellationPresetDto,
  ) {
    return this.service.setHostPreset(req.user.id, dto.preset);
  }

  @Post()
  @ApiOperation({
    summary: 'Submit a custom account policy for review',
    description:
      'Creates a new version in `pending`. It does not take effect until an admin approves it — ' +
      'your standard preset keeps applying until then. Approval attaches it to your account but ' +
      'does NOT move listings you already have; use apply-to-all for that. ' +
      'Returns 409 if a submission is already awaiting review.',
  })
  @ApiResponse({ status: 201, description: 'Submitted for review' })
  @ApiResponse({ status: 409, description: 'A submission is already open' })
  submit(
    @Request() req: RequestWithUser,
    @Body() dto: SubmitCancellationPolicyDto,
  ) {
    return this.service.submitForHost(req.user.id, dto);
  }

  @Patch('pending')
  @ApiOperation({ summary: 'Edit the submission awaiting review' })
  @ApiResponse({ status: 200, description: 'Submission updated' })
  @ApiResponse({ status: 404, description: 'No submission awaiting review' })
  updatePending(
    @Request() req: RequestWithUser,
    @Body() dto: SubmitCancellationPolicyDto,
  ) {
    return this.service.updateHostPending(req.user.id, dto);
  }

  @Delete('pending')
  @ApiOperation({ summary: 'Withdraw the submission awaiting review' })
  @ApiResponse({ status: 200, description: 'Submission withdrawn' })
  @ApiResponse({ status: 404, description: 'No submission awaiting review' })
  withdrawPending(@Request() req: RequestWithUser) {
    return this.service.withdrawHostPending(req.user.id);
  }

  @Post('revert-to-preset')
  @ApiOperation({
    summary: 'Stand down the custom account policy',
    description:
      'Your standard preset becomes the account default again. Listings already frozen on the ' +
      'custom policy keep it — their travelers’ terms do not change underneath them. Move those ' +
      'with apply-to-all.',
  })
  @ApiResponse({ status: 201, description: 'Reverted to the preset' })
  @ApiResponse({ status: 409, description: 'Already using a preset' })
  revertToPreset(@Request() req: RequestWithUser) {
    return this.service.revertHostToPreset(req.user.id);
  }

  @Post('apply-to-listings')
  @ApiOperation({
    summary: 'Apply the account policy to all my listings',
    description:
      'Moves every listing that still follows your account default onto the current version. ' +
      'Listings you overrode individually are left alone and reported in `skipped`. ' +
      'Bookings already taken are never affected — they keep the terms they were taken under. ' +
      'Returns 409 if your custom policy is still under review.',
  })
  @ApiResponse({
    status: 201,
    description: 'Rollout complete — returns { updated, skipped }',
  })
  @ApiResponse({ status: 409, description: 'Policy still under review' })
  applyToListings(@Request() req: RequestWithUser) {
    return this.service.applyToAllListings(req.user.id);
  }
}
