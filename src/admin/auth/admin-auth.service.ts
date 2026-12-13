import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { AdminSession } from '../sessions/admin-session.entity';
import { AuditLogService } from '../audit/audit-log.service';

export interface AdminLoginResult {
  token: string;
  expiresIn: number;
  admin: { id: string; email: string };
}

@Injectable()
export class AdminAuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(AdminSession)
    private readonly sessions: Repository<AdminSession>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditLogService,
  ) {}

  async login(
    email: string,
    password: string,
    ipAddress: string | null,
    userAgent: string | null,
  ): Promise<AdminLoginResult> {
    const user = await this.users.findOne({
      where: { email },
      relations: ['userRoles', 'userRoles.role'],
    });
    if (
      !user ||
      !user.userRoles?.some((ur) => ur.role.name === 'admin') ||
      user.suspended
    ) {
      throw new UnauthorizedException('Invalid credentials');
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Invalid credentials');

    if (!user.email) throw new Error('Admin user has no email address');

    const expiresIn = 12 * 60 * 60; // 12 hours
    const token = await this.jwt.signAsync(
      { sub: user.id, email: user.email, role: 'admin' as const },
      {
        secret: this.config.getOrThrow<string>('ADMIN_JWT_SECRET'),
        audience: 'admin',
        expiresIn,
      },
    );

    await this.sessions.save(
      this.sessions.create({ adminUserId: user.id, ipAddress, userAgent }),
    );
    await this.audit.write({
      adminUserId: user.id,
      action: 'admin.login',
      ipAddress: ipAddress ?? undefined,
    });

    return { token, expiresIn, admin: { id: user.id, email: user.email } };
  }

  async logout(adminUserId: string, ipAddress: string | null): Promise<void> {
    await this.sessions
      .createQueryBuilder()
      .update(AdminSession)
      .set({ endedAt: () => 'now()' })
      .where('admin_user_id = :id AND ended_at IS NULL', { id: adminUserId })
      .execute();
    await this.audit.write({
      adminUserId,
      action: 'admin.logout',
      ipAddress: ipAddress ?? undefined,
    });
  }
}
