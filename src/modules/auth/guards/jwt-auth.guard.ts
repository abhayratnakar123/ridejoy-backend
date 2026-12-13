import { Injectable, ExecutionContext } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import { AdminGuard } from '../../../admin/auth/admin.guard';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  private readonly adminGuard = new AdminGuard();

  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    // Admin realm: tokens use a different secret + audience, so authenticate them
    // with the admin-jwt strategy instead of the user one. Fails closed — an admin
    // controller that forgets @UseGuards(AdminGuard) is still rejected here.
    const req = context.switchToHttp().getRequest<{ path: string }>();
    if (req.path.startsWith('/api/v1/admin/')) {
      return this.adminGuard.canActivate(context);
    }

    return super.canActivate(context);
  }
}
