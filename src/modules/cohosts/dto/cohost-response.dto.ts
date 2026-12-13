import { ApiProperty } from '@nestjs/swagger';

export class CoHostResponseDto {
  @ApiProperty({ description: 'Co-host invitation ID' })
  id: string;

  @ApiProperty({ description: 'Business ID this co-host has access to' })
  businessId: string;

  @ApiProperty({ description: 'Primary host ID' })
  primaryHostId: string;

  @ApiProperty({ description: 'Co-host user ID (null if not accepted)' })
  coHostUserId: string | null;

  @ApiProperty({ description: 'Invited email' })
  inviteEmail: string;

  @ApiProperty({ description: 'Role label' })
  roleLabel: string | null;

  @ApiProperty({ description: 'Status: PENDING, ACCEPTED, REVOKED, EXPIRED' })
  status: string;

  @ApiProperty({ description: 'Invitation timestamp' })
  invitedAt: string;

  @ApiProperty({ description: 'Accepted timestamp (null if not accepted)' })
  acceptedAt: string | null;

  @ApiProperty({ description: 'Revoked timestamp (null if not revoked)' })
  revokedAt: string | null;
}
