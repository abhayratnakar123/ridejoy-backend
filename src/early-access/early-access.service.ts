import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EmailService } from '../services/email/email.service';
import { EarlyAccessSignup } from './entities/early-access-signup.entity';
import { CreateEarlyAccessSignupDto } from './dto/create-early-access-signup.dto';

@Injectable()
export class EarlyAccessService {
  private readonly logger = new Logger(EarlyAccessService.name);

  constructor(
    @InjectRepository(EarlyAccessSignup)
    private readonly repo: Repository<EarlyAccessSignup>,
    private readonly emailService: EmailService,
  ) {}

  /**
   * Upserts a signup keyed on email — re-submitting refreshes name/intent
   * instead of erroring, so the public form is safe to submit twice.
   *
   * On a brand-new signup, sends the welcome email to the user and a
   * notification to the team inbox. Both are fire-and-forget: an email
   * failure never fails the signup. Repeat submissions don't re-send.
   */
  async create(dto: CreateEarlyAccessSignupDto): Promise<{ id: string }> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.repo.findOne({ where: { email } });
    if (existing) {
      await this.repo.update(existing.id, {
        name: dto.name,
        intent: dto.intent,
      });
      return { id: existing.id };
    }
    const saved = await this.repo.save(
      this.repo.create({ name: dto.name, email, intent: dto.intent }),
    );

    const emailData = { name: dto.name, email, intent: dto.intent };
    void this.emailService
      .sendEarlyAccessWelcome(emailData)
      .catch((err: unknown) =>
        this.logger.error(`Welcome email failed for ${email}`, err),
      );
    void this.emailService
      .sendEarlyAccessSignupNotification(emailData)
      .catch((err: unknown) =>
        this.logger.error(`Signup notification email failed for ${email}`, err),
      );

    return { id: saved.id };
  }
}
