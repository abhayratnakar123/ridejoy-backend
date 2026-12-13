import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FormsService } from './forms.service';
import { FormsController } from './forms.controller';
import { AdminFormsController } from './admin-forms.controller';
import { Form } from './entities/form.entity';
import { FormStep } from './entities/form-step.entity';
import { FormField } from './entities/form-field.entity';
import { FormSubmission } from './entities/form-submission.entity';
import { User } from '../../users/entities/user.entity';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { BusinessHost } from '../business-host/entities/business-host.entity';
import { TravelerProfile } from '../traveler-profile/entities/traveler-profile.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Form,
      FormStep,
      FormField,
      FormSubmission,
      User,
      BusinessProfile,
      BusinessHost,
      TravelerProfile,
    ]),
  ],
  controllers: [FormsController, AdminFormsController],
  providers: [FormsService],
  exports: [FormsService],
})
export class FormsModule {}
