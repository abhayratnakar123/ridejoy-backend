import { Controller, Get, Patch, Param, UseGuards } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, Not } from 'typeorm';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
} from '@nestjs/swagger';
import { AdminGuard } from '../../admin/auth/admin.guard';
import { HostProfileService } from './host-profile.service';
import { User } from '../../users/entities/user.entity';

// AdminGuard (admin-jwt), not JwtAuthGuard: the user-JWT guard deliberately
// waves every /api/v1/admin/* path through, so under it these routes had no
// authentication at all.
@ApiTags('Admin - Host Profiles')
@Controller('admin/hosts')
@UseGuards(AdminGuard)
@ApiBearerAuth()
export class AdminHostProfileController {
  constructor(
    private readonly hostProfileService: HostProfileService,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  @Get('users/pending-doc-verification')
  @ApiOperation({
    summary: 'List users with uploaded but unverified ID documents',
  })
  async getPendingDocVerification() {
    const users = await this.userRepo.find({
      where: {
        idDocumentFrontUrl: Not(IsNull()),
        idDocumentBackUrl: Not(IsNull()),
        idVerified: false,
      },
      select: [
        'id',
        'email',
        'firstName',
        'lastName',
        'idDocumentFrontUrl',
        'idDocumentBackUrl',
        'idDocumentsUploadedAt',
      ],
      order: { idDocumentsUploadedAt: 'DESC' },
    });
    return users;
  }

  @Patch('users/:userId/verify-doc')
  @ApiOperation({ summary: 'Mark a user ID document as verified' })
  @ApiResponse({ status: 200, description: 'Document verified successfully' })
  @ApiResponse({ status: 400, description: 'No documents uploaded' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async verifyIdDoc(@Param('userId') userId: string) {
    return this.hostProfileService.verifyIdDocs(userId);
  }
}
