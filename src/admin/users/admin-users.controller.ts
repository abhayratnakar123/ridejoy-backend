import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AdminGuard } from '../auth/admin.guard';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import { AdminUsersService } from './admin-users.service';
import { UserListQueryDto } from './dto/user-list-query.dto';
import { SuspendUserBodyDto } from './dto/suspend-user.body.dto';
import { EraseUserBodyDto } from './dto/erase-user.body.dto';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@Controller('admin/users')
@UseGuards(AdminGuard)
export class AdminUsersController {
  constructor(private readonly svc: AdminUsersService) {}

  @Get()
  list(@Query() q: UserListQueryDto) {
    return this.svc.list(q);
  }

  @Get(':id')
  profile(@Param('id') id: string) {
    return this.svc.profile(id);
  }

  @Post(':id/suspend')
  async suspend(
    @Param('id') id: string,
    @Body() body: SuspendUserBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.suspend(id, body.reason, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  @Post(':id/unsuspend')
  async unsuspend(@Param('id') id: string, @Req() req: AuthedRequest) {
    await this.svc.unsuspend(id, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  @Delete(':id')
  async softDelete(@Param('id') id: string, @Req() req: AuthedRequest) {
    await this.svc.softDeleteUser(id, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  /** What a permanent delete would remove and keep, and what blocks it. */
  @Get(':id/erasure')
  erasurePreview(@Param('id') id: string) {
    return this.svc.erasurePreview(id);
  }

  /** Permanently deletes a suspended user. Cannot be undone. */
  @Post(':id/erase')
  async erase(
    @Param('id') id: string,
    @Body() body: EraseUserBodyDto,
    @Req() req: AuthedRequest,
  ) {
    await this.svc.eraseUser(id, body.reason, req.user.sub, req.ip ?? null);
    return { ok: true };
  }

  @Post(':id/restore')
  async restore(@Param('id') id: string, @Req() req: AuthedRequest) {
    await this.svc.restoreUser(id, req.user.sub, req.ip ?? null);
    return { ok: true };
  }
}
