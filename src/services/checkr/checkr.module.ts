import { Module, Global } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CheckrMockService } from './checkr.mock.service';
import { CheckrHttpService } from './checkr.http.service';
import { CheckrService } from './checkr.service';
import { CheckrReport } from './entities/checkr-report.entity';
import { User } from '../../users/entities/user.entity';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([CheckrReport, User])],
  providers: [
    {
      provide: CheckrService,
      useFactory: (
        configService: ConfigService,
        checkrRepo: Repository<CheckrReport>,
        userRepo: Repository<User>,
      ) => {
        const isProduction =
          configService.get<string>('NODE_ENV') === 'production';
        const hasApiKey = !!configService.get<string>('CHECKR_API_KEY');

        if (isProduction && hasApiKey) {
          return new CheckrHttpService(configService, checkrRepo, userRepo);
        } else {
          return new CheckrMockService(configService);
        }
      },
      inject: [
        ConfigService,
        getRepositoryToken(CheckrReport),
        getRepositoryToken(User),
      ],
    },
  ],
  exports: [CheckrService],
})
export class CheckrModule {}
