import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtRefreshGuard } from './jwt-refresh.guard';
import { sha256 } from '../../../utils/hash.util';

const RAW = 'opaque-refresh-token-not-a-jwt';

function ctx(authorization?: string) {
  const req: any = { headers: authorization ? { authorization } : {} };
  return {
    req,
    context: {
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext,
  };
}

function build(stored: any, user: any = { id: 'u1', suspended: false }) {
  const tokens = {
    findOne: jest.fn().mockResolvedValue(stored),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const users = { findOne: jest.fn().mockResolvedValue(user) };
  return { guard: new JwtRefreshGuard(tokens as any, users as any), tokens };
}

const live = () => ({
  id: 't1',
  userId: 'u1',
  familyId: 'f1',
  revokedAt: null,
  expiresAt: new Date(Date.now() + 60_000),
});

describe('JwtRefreshGuard', () => {
  it('accepts an opaque (non-JWT) token by hash and exposes ids on the request', async () => {
    const { guard, tokens } = build(live());
    const { req, context } = ctx(`Bearer ${RAW}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);

    expect(tokens.findOne).toHaveBeenCalledWith({
      where: { tokenHash: sha256(RAW) },
    });
    expect(req.tokenId).toBe('t1');
    expect(req.familyId).toBe('f1');
    expect(req.tokenHash).toBe(sha256(RAW));
  });

  it('rejects a missing bearer', async () => {
    const { guard } = build(live());
    await expect(guard.canActivate(ctx().context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects an unknown token', async () => {
    const { guard } = build(null);
    await expect(
      guard.canActivate(ctx(`Bearer ${RAW}`).context),
    ).rejects.toThrow('Invalid refresh token');
  });

  it('revokes the whole family when a revoked token is replayed', async () => {
    const { guard, tokens } = build({ ...live(), revokedAt: new Date() });
    await expect(
      guard.canActivate(ctx(`Bearer ${RAW}`).context),
    ).rejects.toThrow('Token reuse detected');
    expect(tokens.update).toHaveBeenCalledWith(
      { familyId: 'f1' },
      { revokedAt: expect.any(Date) },
    );
  });

  it('rejects an expired token', async () => {
    const { guard } = build({ ...live(), expiresAt: new Date(Date.now() - 1) });
    await expect(
      guard.canActivate(ctx(`Bearer ${RAW}`).context),
    ).rejects.toThrow('Refresh token expired');
  });

  it('rejects a suspended user', async () => {
    const { guard } = build(live(), { id: 'u1', suspended: true });
    await expect(
      guard.canActivate(ctx(`Bearer ${RAW}`).context),
    ).rejects.toThrow('suspended');
  });
});
