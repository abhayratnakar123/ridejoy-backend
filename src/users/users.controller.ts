import {
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Request,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { UsersService } from './users.service';

interface RequestWithUser extends Request {
  user: {
    id: string;
  };
}

@ApiTags('Users')
@ApiBearerAuth('bearer')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Delete('me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Permanently delete own account (409 while a booking, refund or payout is open)',
  })
  @ApiResponse({ status: 200, description: 'Account deleted successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async deleteMyAccount(@Request() req: RequestWithUser) {
    await this.usersService.deleteMyAccount(req.user.id);
    return { ok: true, message: 'Account deleted successfully' };
  }
}
