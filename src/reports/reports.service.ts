import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { StayMemory } from '../memories/entities/stay-memory.entity';
import { Message } from '../messaging/entities/message.entity';
import { MessagingService } from '../messaging/messaging.service';
import { User } from '../users/entities/user.entity';
import { CreateReportDto } from './dto/create-report.dto';
import { Report } from './entities/report.entity';

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    @InjectRepository(Report) private readonly reports: Repository<Report>,
    @InjectRepository(Message) private readonly messages: Repository<Message>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(StayMemory)
    private readonly memories: Repository<StayMemory>,
    private readonly messaging: MessagingService,
  ) {}

  async create(reporterId: string, dto: CreateReportDto): Promise<Report> {
    if (!dto.messageId && !dto.memoryId && !dto.reportedUserId) {
      throw new BadRequestException(
        'Provide one of messageId, memoryId or reportedUserId',
      );
    }

    const target = await this.resolveTarget(reporterId, dto);

    if (target.reportedUserId === reporterId) {
      throw new BadRequestException(
        dto.memoryId
          ? 'You cannot report your own reel'
          : 'You cannot report yourself',
      );
    }

    // Only the user-level path needs this: the message and reel paths derived
    // the id from a row that exists.
    if (!dto.messageId && !dto.memoryId) {
      const exists = await this.users.exists({
        where: { id: target.reportedUserId },
      });
      if (!exists) throw new NotFoundException('Reported user not found');
    }

    // One open report per reporter per target. Without this, tapping "report"
    // twice on a flaky connection puts two identical rows in the moderation
    // queue and an admin resolves the same complaint twice.
    const duplicate = await this.reports.findOne({
      where: {
        reporterId,
        status: In(['open', 'in_review']),
        ...(dto.messageId
          ? { messageId: dto.messageId }
          : dto.memoryId
            ? { memoryId: dto.memoryId }
            : {
                reportedUserId: target.reportedUserId,
                messageId: IsNull(),
                memoryId: IsNull(),
              }),
      },
    });
    if (duplicate) return duplicate;

    const report = this.reports.create({
      reporterId,
      reportedUserId: target.reportedUserId,
      messageId: dto.messageId ?? null,
      memoryId: dto.memoryId ?? null,
      conversationId: target.conversationId,
      bookingId: dto.bookingId ?? null,
      category: dto.category,
      body: dto.body,
      screenshots: dto.screenshots ?? null,
      status: 'open',
    });
    const saved = await this.reports.save(report);

    this.logger.log(
      `Report ${saved.id} filed by ${reporterId} against ${target.reportedUserId}` +
        (dto.messageId ? ` for message ${dto.messageId}` : '') +
        (dto.memoryId ? ` for reel ${dto.memoryId}` : ''),
    );
    return saved;
  }

  private resolveTarget(
    reporterId: string,
    dto: CreateReportDto,
  ): Promise<{ reportedUserId: string; conversationId: string | null }> {
    if (dto.messageId)
      return this.resolveMessageTarget(reporterId, dto.messageId);
    if (dto.memoryId) return this.resolveMemoryTarget(dto.memoryId);
    return Promise.resolve({
      reportedUserId: dto.reportedUserId!,
      conversationId: null,
    });
  }

  /**
   * Turns a reel id into its author. Unlike messages there is no participant
   * check — reels are a public feed, so anyone who can watch one can report it.
   *
   * Already-removed reels are still reportable: the queue is where an admin
   * decides whether the author needs action beyond the takedown.
   */
  private async resolveMemoryTarget(
    memoryId: string,
  ): Promise<{ reportedUserId: string; conversationId: string | null }> {
    const memory = await this.memories.findOne({
      where: { id: memoryId },
      select: ['id', 'authorId'],
    });
    if (!memory) throw new NotFoundException('Reel not found');

    return { reportedUserId: memory.authorId, conversationId: null };
  }

  /**
   * Turns a message id into the pair the report needs, refusing anything the
   * reporter shouldn't be able to see. `resolveAccess` is the same participant
   * check the chat read path uses, so co-hosts are handled and non-participants
   * can't probe message ids to learn who is talking to whom.
   */
  private async resolveMessageTarget(
    reporterId: string,
    messageId: string,
  ): Promise<{ reportedUserId: string; conversationId: string }> {
    const message = await this.messages.findOne({ where: { id: messageId } });
    if (!message) throw new NotFoundException('Message not found');

    // Throws Forbidden if the reporter isn't a participant. Deliberately after
    // the lookup so a non-participant can't distinguish "no such message" from
    // "not yours" — both surface as an error with no thread details.
    await this.messaging.resolveAccess(reporterId, message.conversationId);

    if (!message.senderId) {
      throw new BadRequestException(
        'System messages cannot be reported — report the user instead',
      );
    }

    return {
      reportedUserId: message.senderId,
      conversationId: message.conversationId,
    };
  }

  /** The reporter's own history, so the app can show "already reported". */
  async listMine(reporterId: string): Promise<Report[]> {
    return this.reports.find({
      where: { reporterId },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }
}
