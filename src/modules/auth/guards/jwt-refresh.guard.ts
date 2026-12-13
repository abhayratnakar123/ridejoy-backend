import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { sha256 } from '../../../utils/hash.util';
import { RefreshToken } from '../entities/refresh-token.entity';
import { User } from '../../../users/entities/user.entity';

/**
 * Authenticates `POST /auth/refresh`.
 *
 * Refresh tokens are opaque random strings (see `generateTokensWithManager`),
 * stored only as a SHA-256 hash — they are not JWTs. This used to be a
 * passport-jwt strategy, which runs `jwt.verify` on the bearer and so rejected
 * every real refresh token as `jwt malformed`; the endpoint could never succeed.
 * The DB row is the sole source of truth: hash match, not revoked, not expired.
 */
@Injectable()
export class JwtRefreshGuard implements CanActivate {
  constructor(
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepo: Repository<RefreshToken>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();

    const header: unknown = req.headers.authorization;
    const refreshToken =
      typeof header === 'string' && header.startsWith('Bearer ')
        ? header.slice('Bearer '.length).trim()
        : '';
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token not provided');
    }

    const tokenHash = sha256(refreshToken);
    const storedToken = await this.refreshTokenRepo.findOne({
      where: { tokenHash },
    });

    if (!storedToken) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (storedToken.revokedAt) {
      // Token reuse detected — revoke the entire family
      await this.refreshTokenRepo.update(
        { familyId: storedToken.familyId },
        { revokedAt: new Date() },
      );
      throw new UnauthorizedException('Token reuse detected');
    }

    if (storedToken.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    const user = await this.userRepo.findOne({
      where: { id: storedToken.userId },
    });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    if (user.suspended) {
      throw new UnauthorizedException('User account is suspended');
    }

    req.user = { id: user.id, email: user.email, phone: user.phone };
    req.tokenId = storedToken.id;
    req.familyId = storedToken.familyId;
    req.tokenHash = tokenHash;
    return true;
  }
}
