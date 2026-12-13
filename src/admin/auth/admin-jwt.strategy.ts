import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

export interface AdminJwtPayload {
  sub: string; // admin user id
  email: string;
  role: 'admin';
  aud: 'admin';
  iat: number;
  exp: number;
}

@Injectable()
export class AdminJwtStrategy extends PassportStrategy(Strategy, 'admin-jwt') {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('ADMIN_JWT_SECRET'),
      audience: 'admin',
    });
  }

  validate(payload: AdminJwtPayload): AdminJwtPayload {
    if (payload.role !== 'admin' || payload.aud !== 'admin') {
      throw new UnauthorizedException('Not an admin token');
    }
    return payload;
  }
}
