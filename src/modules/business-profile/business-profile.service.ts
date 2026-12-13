import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { BusinessProfile } from './entities/business-profile.entity';

@Injectable()
export class BusinessProfileService {
  constructor(
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(BusinessProfile)
    private readonly profileRepo: Repository<BusinessProfile>,
  ) {}

  async getMyProfile(userId: string) {
    const profile = await this.profileRepo.findOne({ where: { userId } });
    if (!profile)
      throw new NotFoundException(
        'Business profile not found. Submit the business onboarding form first.',
      );
    return profile;
  }
}
