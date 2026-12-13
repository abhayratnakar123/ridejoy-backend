import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { AdminAuthService } from './admin-auth.service';
import { AdminLoginDto } from './dto/admin-login.dto';
import { AdminGuard } from './admin.guard';
import type { AdminJwtPayload } from './admin-jwt.strategy';

interface AuthedRequest extends Request {
  user: AdminJwtPayload;
}

@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly svc: AdminAuthService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 900_000 } })
  @Post('login')
  async login(@Body() body: AdminLoginDto, @Req() req: Request) {
    const ip = req.ip ?? null;
    const ua = req.get('user-agent') ?? null;
    return this.svc.login(body.email, body.password, ip, ua);
  }

  /** Cheap session check for the website's server routes (e.g. the Places proxy). */
  @UseGuards(AdminGuard)
  @Get('me')
  me(@Req() req: AuthedRequest) {
    return { id: req.user.sub, email: req.user.email };
  }

  @UseGuards(AdminGuard)
  @Post('logout')
  async logout(@Req() req: AuthedRequest) {
    await this.svc.logout(req.user.sub, req.ip ?? null);
    return { ok: true };
  }
}
