import 'dotenv/config';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { DataSource, Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/entities/role.entity';
import { UserRole } from '../../users/entities/user-role.entity';
import { AdminSession } from '../sessions/admin-session.entity';
import { AdminAuditLog } from '../audit/audit-log.entity';
import { AuditLogService } from '../audit/audit-log.service';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './admin-auth.service';
import { AdminJwtStrategy } from './admin-jwt.strategy';
import { envSchema } from '../../config/env.schema';

describe('AdminAuth (e2e)', () => {
  let app: INestApplication;
  let users: Repository<User>;
  let roles: Repository<Role>;
  let userRoles: Repository<UserRole>;
  const TEST_EMAIL = `admintest-${Date.now()}@example.com`;
  const TEST_PASS = 'super-secret-pw';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          validate: (raw) => envSchema.parse(raw),
        }),
        PassportModule.register({ defaultStrategy: 'admin-jwt' }),
        JwtModule.registerAsync({
          inject: [ConfigService],
          useFactory: (c: ConfigService) => ({
            secret: c.getOrThrow<string>('ADMIN_JWT_SECRET'),
            signOptions: { audience: 'admin' },
          }),
        }),
        TypeOrmModule.forRootAsync({
          inject: [ConfigService],
          useFactory: (c: ConfigService) => ({
            type: 'postgres',
            url: c.getOrThrow<string>('DATABASE_URL'),
            entities: [User, Role, UserRole, AdminSession, AdminAuditLog],
            synchronize: false,
          }),
        }),
        TypeOrmModule.forFeature([
          User,
          Role,
          UserRole,
          AdminSession,
          AdminAuditLog,
        ]),
      ],
      controllers: [AdminAuthController],
      providers: [AdminAuthService, AdminJwtStrategy, AuditLogService],
    }).compile();

    app = mod.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();

    const ds = app.get(DataSource);
    users = ds.getRepository(User);
    roles = ds.getRepository(Role);
    userRoles = ds.getRepository(UserRole);

    const adminUser = await users.save(
      users.create({
        email: TEST_EMAIL,
        passwordHash: await bcrypt.hash(TEST_PASS, 10),
        suspended: false,
      }),
    );
    let adminRole = await roles.findOne({ where: { name: 'admin' } });
    if (!adminRole) {
      adminRole = await roles.save(roles.create({ name: 'admin' }));
    }
    await userRoles.save(
      userRoles.create({ userId: adminUser.id, roleId: adminRole.id }),
    );
  });

  afterAll(async () => {
    await users.delete({ email: TEST_EMAIL });
    await app.close();
  });

  it('rejects bad credentials', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .send({ email: TEST_EMAIL, password: 'wrongpassword' });
    expect(res.status).toBe(401);
  });

  it('rejects a non-admin user', async () => {
    const email = `nonadmin-${Date.now()}@example.com`;
    await users.save(
      users.create({
        email,
        passwordHash: await bcrypt.hash(TEST_PASS, 10),
        suspended: false,
      }),
    );
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .send({ email, password: TEST_PASS });
    expect(res.status).toBe(401);
    await users.delete({ email });
  });

  it('issues an admin JWT for valid credentials', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASS });
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.admin.email).toBe(TEST_EMAIL);
    expect(res.body.expiresIn).toBe(12 * 60 * 60);
  });

  it('logout requires the admin JWT', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASS });
    const token = login.body.token as string;

    const noAuth = await request(app.getHttpServer()).post(
      '/api/v1/admin/auth/logout',
    );
    expect(noAuth.status).toBe(401);

    const withAuth = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(withAuth.status).toBe(201);
    expect(withAuth.body.ok).toBe(true);
  });
});
