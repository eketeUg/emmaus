import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Cron } from '@nestjs/schedule';
import { Devotion, DevotionDocument } from './devotion.schema';
import { BibleService } from '../bible/bible.service';
import { UsersService } from '../users/users.service';
import { MessagesService } from '../messages/messages.service';
import { LlmService } from '../llm/llm.service';

@Injectable()
export class DevotionService {
  private readonly logger = new Logger(DevotionService.name);

  constructor(
    @InjectModel(Devotion.name)
    private readonly devotionModel: Model<Devotion>,
    private readonly bibleService: BibleService,
    private readonly usersService: UsersService,
    @Inject(forwardRef(() => MessagesService))
    private readonly messagesService: MessagesService,
    private readonly llmService: LlmService,
  ) {}

  async getTodayDevotion(): Promise<DevotionDocument> {
    const today = new Date().toISOString().split('T')[0];
    const existing = await this.devotionModel.findOne({ date: today }).exec();

    if (existing) {
      return existing as DevotionDocument;
    }

    return await this.generateDevotion();
  }

  async generateDevotion(customTheme?: string): Promise<DevotionDocument> {
    const today = new Date().toISOString().split('T')[0];

    const prompt = `
You are a wise and spiritually grounding Christian devotional writer.
${customTheme ? `The requested theme is: "${customTheme}"` : 'Choose an uplifting theme suitable for daily spiritual encouragement (e.g., God’s faithfulness, peace in anxiety, joy in trials, walking in love, rest in Christ).'}

Generate a devotional with:
1. "theme": A short inspirational title (e.g., "The God Who Sees You").
2. "scriptureReference": A specific Bible reference (e.g., "Psalm 46:10", "Philippians 4:6-7", "Isaiah 40:31").
3. "reflection": A warm, deeply practical 2-3 sentence reflection that connects the verse to real daily life.
4. "prayer": A 1-2 sentence heartfelt closing prayer.

Return ONLY valid JSON matching:
{
  "theme": "string",
  "scriptureReference": "string",
  "reflection": "string",
  "prayer": "string"
}
`;

    const response = await this.llmService.createChatCompletion({
      temperature: 0.7,
      messages: [{ role: 'system', content: prompt }],
    });

    const parsed = JSON.parse(response.choices[0].message.content || '{}');
    const reference = parsed.scriptureReference || 'Proverbs 3:5-6';
    const verseText =
      (await this.bibleService.fetchVerse(reference)) ||
      'Trust in the Lord with all your heart and lean not on your own understanding; in all your ways submit to him, and he will make your paths straight.';

    const devotion = await this.devotionModel.findOneAndUpdate(
      { date: today },
      {
        date: today,
        theme: parsed.theme || 'Walking in Faith',
        scriptureReference: reference,
        scriptureText: verseText,
        reflection:
          parsed.reflection ||
          'God is with you in every step you take today. Rest in His unfailing love and know that your path is secure in His hands.',
        prayer:
          parsed.prayer ||
          'Lord, guide my thoughts, words, and steps today. May my heart stay anchored in Your peace. Amen.',
      },
      { upsert: true, new: true },
    );

    return devotion as DevotionDocument;
  }

  formatDevotionMessage(devotion: DevotionDocument, userName?: string): string {
    const nameGreeting = userName
      ? `Good morning ${userName}! ☀️`
      : 'Good morning! ☀️';
    return `${nameGreeting}
*Today’s Devotional: ${devotion.theme}*

📖 *${devotion.scriptureReference}*
\`\`\`
"${devotion.scriptureText}"
\`\`\`

🌱 *Reflection:*
${devotion.reflection}

🙏 *Prayer:*
_${devotion.prayer}_`;
  }

  @Cron('0 8 * * *') // Daily at 8:00 AM
  async sendDailyDevotions() {
    if (process.env.DAILY_OUTREACH_ENABLED !== 'true') {
      this.logger.log(
        'Daily outreach is off (DAILY_OUTREACH_ENABLED != true).',
      );
      return;
    }
    this.logger.log('Starting daily morning devotional delivery...');
    try {
      const todayDevotion = await this.getTodayDevotion();
      const users = await this.usersService.findAll();

      for (const user of users) {
        if (
          user.allowOutboundMessages === false ||
          user.devotionalEnabled === false ||
          user.onboarded === false
        ) {
          continue;
        }

        const message = this.formatDevotionMessage(todayDevotion, user.name);

        await this.messagesService.sendInteractiveButtons(
          user.whatsappId,
          message,
          [
            { id: 'devotion_pray', title: '🙏 Pray With Me' },
            { id: 'devotion_reflect', title: '💭 Share Heart' },
          ],
        );
      }
      this.logger.log('Finished delivering daily devotions.');
    } catch (error) {
      this.logger.error('Error broadcasting daily devotionals:', error);
    }
  }
}
