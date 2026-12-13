import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator';
import { EarlyAccessService } from './early-access.service';
import { CreateEarlyAccessSignupDto } from './dto/create-early-access-signup.dto';

@ApiTags('Early Access')
@Controller('early-access')
export class EarlyAccessController {
  constructor(private readonly earlyAccessService: EarlyAccessService) {}

  @Post()
  @Public()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Submit an early-access (waitlist) signup' })
  @ApiResponse({ status: 201, description: 'Signup stored successfully' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  async submit(@Body() dto: CreateEarlyAccessSignupDto) {
    return this.earlyAccessService.create(dto);
  }
}
