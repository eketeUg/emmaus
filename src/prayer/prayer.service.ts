import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prayer, PrayerDocument } from './prayer.schema';
import { MessagesService } from '../messages/messages.service';
import { UsersService } from '../users/users.service';
import { LlmService } from '../llm/llm.service';

@Injectable()
export class PrayerService {
  private readonly logger = new Logger(PrayerService.name);

  constructor(
    @InjectModel(Prayer.name)
    private readonly prayerModel: Model<Prayer>,
    private readonly usersService: UsersService,
    @Inject(forwardRef(() => MessagesService))
    private readonly messagesService: MessagesService,
    private readonly llmService: LlmService,
  ) {}

  async savePrayer(
    whatsappId: string,
    request: string,
    topic?: string,
  ): Promise<PrayerDocument> {
    const extractedTopic = topic || (await this.extractTopic(request));
    return this.prayerModel.create({
      whatsappId,
      request,
      topic: extractedTopic,
      status: 'active',
      answered: false,
    });
  }

  async markAnswered(
    whatsappId: string,
    query?: string,
    testimony?: string,
  ): Promise<PrayerDocument | null> {
    const filter: any = { whatsappId, status: 'active' };

    if (query) {
      filter.$or = [
        { topic: { $regex: query, $options: 'i' } },
        { request: { $regex: query, $options: 'i' } },
      ];
    }

    const prayer = await this.prayerModel
      .findOneAndUpdate(
        filter,
        {
          $set: {
            status: 'answered',
            answered: true,
            answeredAt: new Date(),
            ...(testimony ? { testimony } : {}),
          },
        },
        { sort: { createdAt: -1 }, new: true },
      )
      .exec();

    return prayer;
  }

  async getActivePrayers(whatsappId: string): Promise<PrayerDocument[]> {
    return this.prayerModel
      .find({ whatsappId, status: 'active' })
      .sort({ createdAt: -1 })
      .limit(10)
      .exec();
  }

  async handlePrayerRequest(
    whatsappId: string,
    text: string,
    topic?: string,
  ): Promise<string> {
    try {
      await this.savePrayer(whatsappId, text, topic);

      const prompt = `
You are Emmaus, a warm, caring, and empathetic Christian companion.
The user has shared this prayer request: "${text}"

Write a prayer that:
1. Is addressed to God/Father, praying on behalf of or alongside the user.
2. Is deeply empathetic, gentle, and scriptural.
3. Expresses hope, peace, and reliance on God.
4. Keeps it concise (1-2 paragraphs), suitable for reading in a WhatsApp message.
5. Closes the prayer with an encouraging word of blessing and reassurance.
`;

      const response = await this.llmService.createChatCompletion({
        messages: [{ role: 'user', content: prompt }],
      });

      return response.choices[0].message.content || '';
    } catch (error) {
      this.logger.error('Error handling prayer request:', error);
      return "I hear your heart and I've noted your prayer. I am holding this before God with you right now. Remember that He is always listening and walking with you. Is there anything else you'd like to share?";
    }
  }

  private async extractTopic(request: string): Promise<string> {
    try {
      const response = await this.llmService.createChatCompletion({
        temperature: 0,
        messages: [
          {
            role: 'system',
            content:
              'Extract a very brief 2-5 word topic title describing this prayer request (e.g., "Peace in marriage", "Healing for Mom", "Job interview"). Return ONLY the topic string.',
          },
          { role: 'user', content: request },
        ],
      });
      return response.choices[0].message.content?.trim() || 'Personal prayer';
    } catch {
      return 'Personal prayer';
    }
  }

  @Cron('0 14 * * *') // Daily at 2:00 PM
  async sendPrayerFollowUps() {
    if (process.env.DAILY_OUTREACH_ENABLED !== 'true') {
      this.logger.log(
        'Daily outreach is off (DAILY_OUTREACH_ENABLED != true).',
      );
      return;
    }
    this.logger.log('Checking for active prayers to follow up on...');
    try {
      const threeDaysAgo = new Date();
      threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

      const fiveDaysAgo = new Date();
      fiveDaysAgo.setDate(fiveDaysAgo.getDate() - 5);

      // Find active prayers older than 3 days, with < 2 follow-ups, and no follow-up in the last 5 days
      const candidates = await this.prayerModel
        .find({
          status: 'active',
          createdAt: { $lte: threeDaysAgo },
          $or: [
            { lastFollowUpAt: { $exists: false } },
            { lastFollowUpAt: { $lte: fiveDaysAgo } },
          ],
          followUpCount: { $lt: 2 },
        })
        .limit(20)
        .exec();

      for (const prayer of candidates) {
        const user = await this.usersService.findByWhatsappId(
          prayer.whatsappId,
        );
        if (
          user?.allowOutboundMessages === false ||
          user?.onboarded === false
        ) {
          continue;
        }
        const userName = user?.name ? ` ${user.name}` : '';
        const topicText = prayer.topic ? ` about *${prayer.topic}*` : '';

        const message = `Hi${userName}, I've been holding you in prayer${topicText}. 🙏\n\nHow is that situation going? If God has answered or brought breakthrough, I'd love to rejoice with you! Or if you're still walking through it, we can keep praying together.`;

        await this.messagesService.sendInteractiveButtons(
          prayer.whatsappId,
          message,
          [
            { id: `prayer_answered_${prayer._id}`, title: '🎉 God Answered!' },
            { id: `prayer_keep_${prayer._id}`, title: '🙏 Still Praying' },
          ],
        );

        prayer.lastFollowUpAt = new Date();
        prayer.followUpCount = (prayer.followUpCount || 0) + 1;
        await prayer.save();
      }
    } catch (error) {
      this.logger.error('Error during scheduled prayer follow-ups:', error);
    }
  }
}
