import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PushService } from './push.service';
import { RegisterDeviceDto } from './dto/register-device.dto';
import { JwtAuthGuard } from '../../modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

class TestPushDto {
  @ApiPropertyOptional({ description: 'Override the notification title' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  title?: string;

  @ApiPropertyOptional({ description: 'Override the notification body' })
  @IsOptional()
  @IsString()
  @MaxLength(240)
  body?: string;
}

@ApiTags('Devices — Push Notifications')
@Controller('devices')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class DevicesController {
  constructor(private readonly pushService: PushService) {}

  @Post()
  @ApiOperation({
    summary: 'Register this device for push notifications',
    description:
      'Call after login with the FCM token from the Firebase SDK. Idempotent — ' +
      're-registering the same token just refreshes it.',
  })
  @ApiResponse({ status: 201, description: 'Device registered' })
  async register(
    @CurrentUser('id') userId: string,
    @Body() dto: RegisterDeviceDto,
  ): Promise<{ success: boolean }> {
    await this.pushService.registerToken(
      userId,
      dto.token,
      dto.platform,
      dto.device,
    );
    return { success: true };
  }

  @Post('test')
  @ApiOperation({
    summary: 'Send a test push to your own registered devices',
    description:
      'Sends a sample notification to every device registered to the current user. ' +
      'Use it to verify the Firebase service account and your device token are wired ' +
      'up. If `deviceCount` is 0, register a device via POST /devices first. When no ' +
      'Firebase credentials are configured the push is mocked to the server console.',
  })
  @ApiResponse({
    status: 201,
    description: 'Test push dispatched',
    schema: { example: { success: true, deviceCount: 1 } },
  })
  async sendTest(
    @CurrentUser('id') userId: string,
    @Body() dto: TestPushDto,
  ): Promise<{ success: boolean; deviceCount: number }> {
    const deviceCount = await this.pushService.sendToUser(userId, {
      title: dto.title ?? 'RideJoy test 🔔',
      body: dto.body ?? 'Your push notifications are working!',
      data: { type: 'test' },
      inApp: false,
    });
    return { success: true, deviceCount };
  }

  @Get('push-status')
  @ApiOperation({
    summary:
      'Report whether Firebase push is actually configured on the server',
    description:
      'Non-secret diagnostic. `initialized:false` / `credentialSource:"none"` means ' +
      'the FIREBASE_SERVICE_ACCOUNT_JSON (or _PATH) env var is not set on this ' +
      'environment, so every send is silently mocked to the console. Use this to ' +
      'tell an env problem apart from a device/token problem — without sending anything.',
  })
  @ApiResponse({
    status: 200,
    schema: {
      example: {
        initialized: false,
        credentialSource: 'none',
        projectId: null,
        deviceCount: 1,
      },
    },
  })
  async pushStatus(@CurrentUser('id') userId: string) {
    const status = this.pushService.getStatus();
    const deviceCount = await this.pushService.deviceCountForUser(userId);
    return { ...status, deviceCount };
  }

  @Post('diagnose')
  @ApiOperation({
    summary: 'Run an end-to-end push diagnostic for your own devices',
    description:
      'Reports config + actually attempts a live FCM send (when configured) and ' +
      'returns per-token success/failure. `mode:"mock"` → env not set. ' +
      '`mode:"live"` with failures → configured but the token/project is bad.',
  })
  @ApiResponse({
    status: 201,
    schema: {
      example: {
        initialized: true,
        credentialSource: 'json',
        projectId: 'ridejoy-app',
        mode: 'live',
        deviceCount: 1,
        successCount: 1,
        failureCount: 0,
        errors: [],
      },
    },
  })
  diagnose(@CurrentUser('id') userId: string) {
    return this.pushService.diagnose(userId);
  }

  @Delete(':token')
  @ApiOperation({
    summary: 'Unregister a device token',
    description: 'Call on logout so this device stops receiving notifications.',
  })
  @ApiResponse({ status: 200, description: 'Device unregistered' })
  async unregister(
    @CurrentUser('id') userId: string,
    @Param('token') token: string,
  ): Promise<{ success: boolean }> {
    await this.pushService.removeToken(userId, token);
    return { success: true };
  }
}
