import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { InsuranceService } from './insurance.service';
import { CreateInsuranceRequestDto } from './dto/create-insurance-request.dto';

@ApiTags('Insurance')
@Controller('insurance')
export class InsuranceController {
  constructor(private readonly insuranceService: InsuranceService) {}

  @Post('request')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Request insurance — emails admin the host contact details',
  })
  @ApiResponse({ status: 200, description: 'Insurance request emailed to admin' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  async request(@Body() dto: CreateInsuranceRequestDto) {
    return this.insuranceService.requestInsurance(dto);
  }
}
