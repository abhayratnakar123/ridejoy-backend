import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { ReferralCodeService } from '../../referrals/referral-code.service';

@Injectable()
export class AdminSeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminSeedService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    @InjectRepository(UserRole)
    private readonly userRoles: Repository<UserRole>,
    private readonly config: ConfigService,
    private readonly referralCodeService: ReferralCodeService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const email = this.config.get<string>('ADMIN_SEED_EMAIL');
    const password = this.config.get<string>('ADMIN_SEED_PASSWORD');
    if (!email || !password) return;

    const adminRole = await this.ensureAdminRole();

    const existing = await this.users.findOne({
      where: { email },
      relations: ['userRoles', 'userRoles.role'],
    });
    if (existing) {
      const isAdmin = existing.userRoles?.some(
        (ur) => ur.role.name === 'admin',
      );
      if (!isAdmin || existing.suspended) {
        if (!isAdmin) {
          await this.userRoles.save(
            this.userRoles.create({
              userId: existing.id,
              roleId: adminRole.id,
            }),
          );
        }
        if (existing.suspended) {
          await this.users.update(existing.id, { suspended: false });
        }
        this.logger.log(`Promoted ${email} to active admin.`);
      }
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    // referral_code is NOT NULL for every user row, admins included (they're
    // excluded from the users list, but still live in the users table).
    const newUser = await this.users.save(
      this.users.create({
        email,
        passwordHash,
        suspended: false,
        referralCode: await this.referralCodeService.generateUniqueCode(),
      }),
    );

    await this.userRoles.save(
      this.userRoles.create({
        userId: newUser.id,
        roleId: adminRole.id,
      }),
    );

    this.logger.log(`Seeded initial admin user ${email}.`);
  }

  private async ensureAdminRole(): Promise<Role> {
    const existing = await this.roles.findOne({ where: { name: 'admin' } });
    if (existing) return existing;
    return this.roles.save(
      this.roles.create({
        name: 'admin',
        description: 'Platform administrator',
      }),
    );
  }
}
