import { Controller, Get, Request } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { BusinessProfileService } from './business-profile.service';

interface AuthRequest extends Request {
  user: { id: string; roles: string[] };
}
  
// @ApiTags('Business Profile')
@ApiBearerAuth('bearer')
@Controller('business-profile')
export class BusinessProfileController {
  constructor(
    private readonly businessProfileService: BusinessProfileService,
  ) {}

  @Get('me')
  @ApiOperation({ summary: "Get current user's projected business profile" })
  @ApiResponse({ status: 200, description: 'Business profile data' })
  @ApiResponse({ status: 404, description: 'Business profile not found' })
  async getMe(@Request() req: AuthRequest) {
    return this.businessProfileService.getMyProfile(req.user.id);
  }
}
