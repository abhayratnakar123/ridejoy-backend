import { ApiProperty } from '@nestjs/swagger';

export class MyCoHostStatusDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  businessId: string;

  @ApiProperty({ nullable: true })
  businessName: string | null;

  @ApiProperty({ description: 'Status: PENDING, ACCEPTED, REVOKED, EXPIRED' })
  status: string;

  @ApiProperty({ nullable: true })
  roleLabel: string | null;

  @ApiProperty()
  invitedAt: string;

  @ApiProperty({ nullable: true })
  acceptedAt: string | null;

  @ApiProperty({ nullable: true })
  revokedAt: string | null;
}
