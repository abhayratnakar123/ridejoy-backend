import { Body, Controller, Get, Put, Request, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  LGBTQ_ANSWERS,
  SafetyService,
  type LgbtqAnswer,
  type ViewerIdentity,
} from './safety.service';

class SetIdentityDto {
  @ApiProperty({
    enum: [...LGBTQ_ANSWERS, null],
    nullable: true,
    example: 'yes',
  })
  @IsOptional()
  @IsIn([...LGBTQ_ANSWERS, null])
  lgbtq!: LgbtqAnswer | null;
}

interface RequestWithUser {
  user: { id: string };
}

const view = (i: ViewerIdentity) => ({
  lgbtq: i.lgbtqAnswer,
  /** Ask "Did you feel safe here as a woman?" in this rider's reviews. */
  asksWomenSafety: i.woman,
  /** Ask "Did it feel open and affirming?" in every rider's reviews. */
  asksLgbtqAffirming: true,
});

@ApiTags('Traveler — Profile')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('travelers/identity')
export class SafetyController {
  constructor(private readonly safety: SafetyService) {}

  @Get()
  @ApiOperation({
    summary: "The rider's private safety-heart settings",
    description:
      'lgbtq: yes | no | prefer_not | null. Private: never shown to hosts or other riders. ' +
      'asksWomenSafety / asksLgbtqAffirming say which safety question their reviews show.',
  })
  async get(@Request() req: RequestWithUser) {
    return view(await this.safety.identity(req.user.id));
  }

  @Put()
  @ApiOperation({
    summary:
      'Set "Do you identify as LGBTQ+?" (private; only used for the rainbow heart)',
  })
  async set(@Request() req: RequestWithUser, @Body() dto: SetIdentityDto) {
    return view(await this.safety.setLgbtq(req.user.id, dto.lgbtq ?? null));
  }
}
