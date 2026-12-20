import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { toFile } from 'openai';
import { UsersService } from '../users/users.service';
import { IntentsService } from '../intents/intents.service';
import { HardMomentsService } from '../hard-moments/hard-moments.service';
import { MemoryService } from '../memory/memory.service';
import { BibleService } from '../bible/bible.service';
import { PrayerService } from '../prayer/prayer.service';
import { CheckinsService } from '../checkins/checkins.service';
import { DevotionService } from '../devotion/devotion.service';
import { BaileysService } from '../baileys/baileys.service';
import { LlmService } from '../llm/llm.service';
import { HardMomentLevel } from '../hard-moments/hard-moments.types';

@Injectable()
export class MessagesService {
  private readonly logger = new Logger(MessagesService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly intentsService: IntentsService,
    private readonly hardMomentsService: HardMomentsService,
    private readonly memoryService: MemoryService,
    private readonly bibleService: BibleService,
    @Inject(forwardRef(() => PrayerService))
    private readonly prayerService: PrayerService,
    @Inject(forwardRef(() => CheckinsService))
    private readonly checkinsService: CheckinsService,
    @Inject(forwardRef(() => DevotionService))
    private readonly devotionService: DevotionService,
    @Inject(forwardRef(() => BaileysService))
    private readonly baileysService: BaileysService,
    private readonly llmService: LlmService,
    private readonly http: HttpService,
  ) {}

  async handleIncomingMessage(message: any) {
    if (!message) return;

    const from = message.from; // WhatsApp number
    let text = '';

    // Blue ticks + "typing..." indicator (Meta Cloud API)
    await this.markReadAndTypeMeta(message.id);

    // Step 1: Extract content according to message type
    if (message.type === 'text') {
      text = message.text?.body || '';
    } else if (message.type === 'interactive') {
      const buttonId = message.interactive?.button_reply?.id;
      const buttonTitle = message.interactive?.button_reply?.title;

      // Handle custom prayer follow-up button clicks
      if (buttonId?.startsWith('prayer_answered_')) {
        const prayerId = buttonId.replace('prayer_answered_', '');
        await this.prayerService.markAnswered(from, prayerId);
        const praiseReply =
          'Praise God! 🎉 It brings so much joy to celebrate how God is working in your life. Would you like to share what happened, or write a short prayer of thanksgiving?';
        await this.sendMessage(from, praiseReply);
        await this.memoryService.saveMessage(
          from,
          'user',
          `Answered prayer: ${buttonTitle}`,
        );
        await this.memoryService.saveMessage(from, 'assistant', praiseReply);
        return;
      } else if (buttonId?.startsWith('prayer_keep_')) {
        const keepReply =
          'I am standing in faith with you. Let’s keep bringing this before God’s throne of grace. How are you feeling about it today?';
        await this.sendMessage(from, keepReply);
        await this.memoryService.saveMessage(
          from,
          'user',
          `Still praying: ${buttonTitle}`,
        );
        await this.memoryService.saveMessage(from, 'assistant', keepReply);
        return;
      } else if (buttonId === 'onboard_continue') {
        text = 'Continue 🙏';
      } else if (buttonId === 'onboard_pray') {
        text = 'Please lead me in a prayer to start our journey.';
      } else if (buttonId === 'onboard_verse') {
        text = 'Can you share an encouraging Bible verse with me today?';
      } else if (buttonId === 'onboard_devotion') {
        text = "Can you share today's daily devotional with me?";
      } else if (buttonId === 'devotion_pray') {
        text = "Please lead me in a short prayer based on today's devotional.";
      } else if (buttonId === 'devotion_reflect') {
        text =
          "Let's reflect deeper on today's scripture and how it applies to my day.";
      } else if (buttonId?.startsWith('mood_')) {
        text = `I am feeling: ${buttonTitle}`;
      } else {
        text = buttonTitle || '';
      }
    } else if (message.type === 'audio') {
      const audioId = message.audio?.id;
      this.logger.log(
        `Received audio note (${audioId}) from ${from}, transcribing with Whisper...`,
      );
      text = await this.transcribeWhatsAppAudio(audioId);
      if (!text) {
        await this.sendMessage(
          from,
          "I received your voice note, but I couldn't quite transcribe the audio. Feel free to type it out or try sending it again!",
        );
        return;
      }
      this.logger.log(`Transcribed audio from ${from}: "${text}"`);
    }

    if (!text.trim()) return;

    await this.processIncomingTextMessage(from, text, message.type === 'audio');
  }

  async processIncomingTextMessage(
    from: string,
    text: string,
    viaVoiceNote = false,
  ) {
    // Step 2: Ensure user exists and manage session lifecycle
    const user = await this.usersService.findOrCreate(from);
    const now = new Date();
    const lastInteraction = user.lastInteractionAt
      ? new Date(user.lastInteractionAt)
      : null;
    const isSessionExpired =
      !lastInteraction ||
      now.getTime() - lastInteraction.getTime() > 45 * 60 * 1000;

    let sessionId = user.currentSessionId;
    if (!sessionId || isSessionExpired) {
      sessionId = `sess_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      user.currentSessionId = sessionId;
    }
    user.lastInteractionAt = now;
    await user.save();

    this.logger.log(
      `Processing message from ${from} (${user.name || 'Anonymous'}) in session [${sessionId}]: ${text}`,
    );

    // Step 3: Critical crisis safety check (immediate bypass)
    if (this.isCrisis(text)) {
      const reply = this.hardMomentsService.respond(HardMomentLevel.CRISIS);
      this.logger.log(`Triggered safety crisis response for ${from}`);
      await this.sendMessage(from, reply);
      await this.memoryService.saveMessage(from, 'user', text, sessionId);
      await this.memoryService.saveMessage(from, 'assistant', reply, sessionId);
      return;
    }

    // Step 3b: First-time user onboarding flow
    if (!user.onboarded && user.onboardingStep !== 'COMPLETED') {
      const step = user.onboardingStep || 'NOT_STARTED';

      if (step === 'NOT_STARTED') {
        const welcomeText =
          `Welcome to *Emmaus*! 🕊️\n\n` +
          `I am your personal AI Christian faith companion, walking alongside you in your daily walk with God — supporting you with scripture, daily devotionals, guided prayer, and heartfelt encouragement.\n\n` +
          `*Important Note:*\n` +
          `Emmaus is an AI-powered spiritual assistant and is *not* an ordained priest, church pastor, or licensed counselor. I am here to supplement your spiritual journey and always encourage active fellowship with your local church community.\n\n` +
          `Whenever you're ready to get started, tap below!`;

        await this.sendInteractiveButtons(from, welcomeText, [
          { id: 'onboard_continue', title: 'Continue 🙏' },
        ]);

        user.onboardingStep = 'AWAITING_CONFIRMATION';
        await user.save();
        await this.memoryService.saveMessage(from, 'user', text, sessionId);
        await this.memoryService.saveMessage(
          from,
          'assistant',
          welcomeText,
          sessionId,
        );
        return;
      }

      if (step === 'AWAITING_CONFIRMATION') {
        // If the user already provided their name in this message (e.g. "My name is John"), extract it directly
        const explicitNameMatch = text.match(
          /(?:my name is|call me|i am|i'm)\s+([a-zA-Z\s]+)/i,
        );
        if (explicitNameMatch && explicitNameMatch[1]?.trim().length > 1) {
          const rawName = explicitNameMatch[1].trim();
          const cleanedName = this.formatUserName(rawName);
          user.name = cleanedName;
          user.onboarded = true;
          user.onboardingStep = 'COMPLETED';
          await user.save();

          const meetReply =
            `It is such a blessing to meet you, *${cleanedName}*! ✨\n\n` +
            `I will remember your name whenever we speak. I am here for you 24/7 whenever you'd like to pray, explore God's Word, or reflect on your day.\n\n` +
            `How would you like to start today?`;

          await this.sendInteractiveButtons(from, meetReply, [
            { id: 'onboard_pray', title: '🙏 Pray With Me' },
            { id: 'onboard_verse', title: "📖 Today's Verse" },
            { id: 'onboard_devotion', title: '☀️ Daily Devotion' },
          ]);

          await this.memoryService.saveMessage(from, 'user', text, sessionId);
          await this.memoryService.saveMessage(
            from,
            'assistant',
            meetReply,
            sessionId,
          );
          return;
        }

        const promptNameText = `To help us get to know each other better, what name would you prefer me to call you? 😊`;

        await this.sendMessage(from, promptNameText);

        user.onboardingStep = 'AWAITING_NAME';
        await user.save();
        await this.memoryService.saveMessage(from, 'user', text, sessionId);
        await this.memoryService.saveMessage(
          from,
          'assistant',
          promptNameText,
          sessionId,
        );
        return;
      }

      if (step === 'AWAITING_NAME') {
        const cleanedName = this.formatUserName(text);
        user.name = cleanedName;
        user.onboarded = true;
        user.onboardingStep = 'COMPLETED';
        await user.save();

        const meetReply =
          `It is such a blessing to meet you, *${cleanedName}*! ✨\n\n` +
          `I will remember your name whenever we speak. I am here for you 24/7 whenever you'd like to pray, explore God's Word, or reflect on your day.\n\n` +
          `How would you like to start today?`;

        await this.sendInteractiveButtons(from, meetReply, [
          { id: 'onboard_pray', title: '🙏 Pray With Me' },
          { id: 'onboard_verse', title: "📖 Today's Verse" },
          { id: 'onboard_devotion', title: '☀️ Daily Devotion' },
        ]);

        await this.memoryService.saveMessage(from, 'user', text, sessionId);
        await this.memoryService.saveMessage(
          from,
          'assistant',
          meetReply,
          sessionId,
        );
        return;
      }
    }

    // Step 4: Load active session context & spiritual summary
    const recentMessages = await this.memoryService.getRecentContext(
      from,
      sessionId,
      12,
    );
    const activePrayers = await this.prayerService.getActivePrayers(from);
    const activePrayersSummary = activePrayers.length
      ? activePrayers.map((p) => `- ${p.topic || p.request}`).join('\n')
      : 'None currently recorded';

    const spiritualHistory = user.spiritualSummary
      ? `\nOngoing Spiritual Context / Past Journey: ${user.spiritualSummary}`
      : '';

    let reply = '';

    // Step 5: Run agentic OpenAI loop with Tool Calling
    try {
      const userTranslation = user.preferredTranslation || 'web';
      const messages: any[] = [
        {
          role: 'system',
          content: `You are Emmaus, a warm, empathetic, and wise Christian faith companion chatbot walking with the user${user.name ? ` (${user.name})` : ''} on their spiritual journey.${user.name ? ` Address the user by their preferred name (${user.name}) when appropriate and natural.` : ''}

Conversation Flow & Context Guidelines:
1. Active Context Continuity: You must remember the active flow of this conversation. Build naturally on what the user shared earlier in this session (the scripture just discussed, prayers shared, or feelings expressed).
2. Knowing When a Conversation Ends (Natural Closure):
   - When the user sends a closing phrase or farewell (e.g., "Amen", "Amen, thank you", "Goodnight Emmaus", "Thanks for praying with me, talk later", "Bye", "That's all for now", "God bless you"), recognize that the conversation is coming to a close.
   - In response to closure: DO NOT ask open-ended questions like "How else can I help?" or "What else is on your heart?".
   - Instead, offer a warm, comforting Christian benediction / blessing (e.g., "Amen and amen. May the peace of Christ rest upon you tonight, ${user.name || 'my friend'}. Go in peace, and know that I am always here whenever you want to pray or talk.").
3. New Session Awareness: If the user is starting a brand new conversation after time away (e.g., greeting with "Good morning" or "Hi"), greet them freshly and warmly${user.name ? ` using their name (${user.name})` : ''}.
4. Scripture Integrity: Always use 'fetch_bible_verse' when quoting scriptures to ensure exact textual accuracy. The user's preferred Bible translation is "${userTranslation}".
5. Spiritual Frameworks:
   - If user wants guided prayer, you can use the ACTS model (Adoration, Confession, Thanksgiving, Supplication).
   - If user asks to study a scripture passage, you can guide them using the SOAP method (Scripture, Observation, Application, Prayer).
   - If user feels anxious at night or bedtime, offer calming scriptures of God's peace and protection.
6. Active Prayers Awareness:
   Here are the user's currently active prayer topics:
   ${activePrayersSummary}${spiritualHistory}
   When appropriate, gently acknowledge or remember these situations.
7. Church & Community: Remind users that while Emmaus is a digital companion, local church fellowship and pastoral care are essential blessings in Christ's body.
8. User Liberty & Notification Preferences: Users have full freedom to turn off bot-initiated messages. If a user asks not to be messaged first, or wants to turn off daily automated texts/check-ins, call 'update_user_preferences' with allowOutboundMessages: false, and reassure them that you will only reply when they message you first.
9. WhatsApp Markup & Formatting Rules:
   - In WhatsApp, bold (*word*) and italics (_word_) CANNOT span across multiple line breaks (\n).
   - NEVER wrap an entire multi-line Bible verse in asterisks (*...*).
   - Full Bible Verse Display: Always format scripture passages using a monospace code box with the reference in bold, exactly like this:
     📖 *Isaiah 41:10 (WEB)*
     \`\`\`
     "Don't you be afraid, for I am with you.
     Don't be dismayed, for I am your God.
     I will strengthen you.
     Yes, I will help you.
     Yes, I will uphold you with the right hand of my righteousness."
     \`\`\`
   - Use bold (*text*) strictly for single-line headings or key phrases, not whole multi-line paragraphs.
   - Keep paragraphs short, readable, and beautifully spaced.
10. Voice Notes: Users CAN send voice notes. They are automatically transcribed to text before you see them. If a user asks whether you received or can understand their voice note, say yes warmly.${viaVoiceNote ? ' The latest user message below was sent as a voice note and has been transcribed for you. Respond to its content naturally, and do not say you cannot process voice notes.' : ''}`,
        },
        ...recentMessages,
        { role: 'user', content: text },
      ];

      const response = await this.llmService.createChatCompletion({
        messages,
        tools: [
          {
            type: 'function',
            function: {
              name: 'fetch_bible_verse',
              description:
                'Fetch the exact text of a Bible verse or passage (e.g. John 3:16, Psalm 23, Romans 8:28) to ensure textual accuracy.',
              parameters: {
                type: 'object',
                properties: {
                  reference: {
                    type: 'string',
                    description:
                      'The Bible reference to look up, e.g., "John 3:16" or "Psalm 23:1-3".',
                  },
                  translation: {
                    type: 'string',
                    description:
                      'Optional translation (e.g. web, kjv, bbe). Defaults to user preference.',
                  },
                },
                required: ['reference'],
              },
            },
          },
          {
            type: 'function',
            function: {
              name: 'save_prayer_request',
              description:
                "Record a user's prayer request in the database so we can pray for them and follow up on it.",
              parameters: {
                type: 'object',
                properties: {
                  request: {
                    type: 'string',
                    description: 'The detailed prayer request description.',
                  },
                  topic: {
                    type: 'string',
                    description:
                      'A short 2-5 word title for the prayer (e.g., "Mom healing", "New job search").',
                  },
                },
                required: ['request'],
              },
            },
          },
          {
            type: 'function',
            function: {
              name: 'mark_prayer_answered',
              description:
                'Mark an active prayer request as answered when the user shares good news, praise, or an answered prayer.',
              parameters: {
                type: 'object',
                properties: {
                  topicOrQuery: {
                    type: 'string',
                    description:
                      'The topic or keywords of the prayer that was answered.',
                  },
                  testimony: {
                    type: 'string',
                    description:
                      'Optional testimony or story of how God answered.',
                  },
                },
              },
            },
          },
          {
            type: 'function',
            function: {
              name: 'get_active_prayers',
              description:
                "Retrieve the list of the user's active prayer requests.",
              parameters: {
                type: 'object',
                properties: {},
              },
            },
          },
          {
            type: 'function',
            function: {
              name: 'log_mood_checkin',
              description:
                "Log the user's current emotional/spiritual mood and sentiment in the database to track their well-being.",
              parameters: {
                type: 'object',
                properties: {
                  moodText: {
                    type: 'string',
                    description:
                      'The details of how the user is feeling today.',
                  },
                  sentiment: {
                    type: 'string',
                    enum: ['positive', 'neutral', 'distressed'],
                    description:
                      'The classified emotional sentiment of the user.',
                  },
                },
                required: ['moodText', 'sentiment'],
              },
            },
          },
          {
            type: 'function',
            function: {
              name: 'get_daily_devotion',
              description:
                "Get today's daily devotional or generate an uplifting devotion on a specific spiritual theme.",
              parameters: {
                type: 'object',
                properties: {
                  theme: {
                    type: 'string',
                    description: 'Optional theme or topic for the devotion.',
                  },
                },
              },
            },
          },
          {
            type: 'function',
            function: {
              name: 'update_user_preferences',
              description:
                "Update the user's personal preferences like their name, preferred Bible translation, or devotional settings.",
              parameters: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: 'User preferred name' },
                  preferredTranslation: {
                    type: 'string',
                    description:
                      'Preferred Bible translation (web, kjv, bbe, etc.)',
                  },
                  devotionalEnabled: {
                    type: 'boolean',
                    description: 'Whether to receive morning devotions',
                  },
                  checkinEnabled: {
                    type: 'boolean',
                    description: 'Whether to receive daily heart check-ins',
                  },
                  allowOutboundMessages: {
                    type: 'boolean',
                    description:
                      'Whether the bot can initiate unprompted outbound messages/check-ins. Set to false if user requests no unprompted messages or wants the bot to only reply when they message first.',
                  },
                },
              },
            },
          },
        ],
      });

      const assistantMessage = response.choices[0].message;
      messages.push(assistantMessage);

      if (
        assistantMessage.tool_calls &&
        assistantMessage.tool_calls.length > 0
      ) {
        for (const toolCall of assistantMessage.tool_calls) {
          const tc = toolCall as any;
          const args = JSON.parse(tc.function.arguments || '{}');
          let toolOutput = '';

          if (tc.function.name === 'fetch_bible_verse') {
            const trans =
              args.translation || user.preferredTranslation || 'web';
            const verse = await this.bibleService.fetchVerse(
              args.reference,
              trans,
            );
            toolOutput = verse
              ? `[${args.reference} (${trans.toUpperCase()})]: "${verse}"`
              : `Could not retrieve verse ${args.reference}.`;
          } else if (tc.function.name === 'save_prayer_request') {
            await this.prayerService.savePrayer(from, args.request, args.topic);
            toolOutput = `Prayer request "${args.topic || 'Prayer'}" successfully recorded in active prayers.`;
          } else if (tc.function.name === 'mark_prayer_answered') {
            const prayer = await this.prayerService.markAnswered(
              from,
              args.topicOrQuery,
              args.testimony,
            );
            toolOutput = prayer
              ? `Prayer for "${prayer.topic || prayer.request}" marked as answered! Praise God!`
              : 'Could not find a matching active prayer, but praised God for the testimony.';
          } else if (tc.function.name === 'get_active_prayers') {
            const prayers = await this.prayerService.getActivePrayers(from);
            toolOutput = prayers.length
              ? `Active Prayers:\n${prayers.map((p, i) => `${i + 1}. ${p.topic || p.request} (since ${p.createdAt ? new Date(p.createdAt).toLocaleDateString() : 'recent'})`).join('\n')}`
              : 'No active prayer requests currently recorded.';
          } else if (tc.function.name === 'log_mood_checkin') {
            await this.checkinsService.logCheckin(
              from,
              args.moodText,
              args.sentiment,
            );
            toolOutput = 'Mood check-in successfully logged.';
          } else if (tc.function.name === 'get_daily_devotion') {
            const devotion = args.theme
              ? await this.devotionService.generateDevotion(args.theme)
              : await this.devotionService.getTodayDevotion();
            toolOutput = this.devotionService.formatDevotionMessage(
              devotion,
              user.name,
            );
          } else if (tc.function.name === 'update_user_preferences') {
            await this.usersService.updatePreferences(from, args);
            toolOutput = 'User preferences successfully updated.';
          }

          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            name: tc.function.name,
            content: toolOutput,
          });
        }

        const secondResponse = await this.llmService.createChatCompletion({
          messages,
        });

        reply = secondResponse.choices[0].message.content || '';
      } else {
        reply = assistantMessage.content || '';
      }
    } catch (error) {
      this.logger.error('Error in agentic reasoning loop:', error);
      reply =
        'Hello! I am Emmaus. I am here walking with you. How is your heart doing today?';
    }

    // Step 6: Send response via WhatsApp
    await this.sendMessage(from, reply);

    // Step 7: Save user message and reply to session memory
    await this.memoryService.saveMessage(from, 'user', text, sessionId);
    await this.memoryService.saveMessage(from, 'assistant', reply, sessionId);
  }

  private isCrisis(text: string): boolean {
    const msg = text.toLowerCase();
    return (
      msg.includes('kill myself') ||
      msg.includes('suicide') ||
      msg.includes('end my life') ||
      msg.includes('i want to die')
    );
  }

  private getWhatsAppProvider(): 'meta' | 'baileys' {
    const configured = (process.env.WHATSAPP_PROVIDER || '')
      .trim()
      .toLowerCase();
    if (
      configured === 'meta' ||
      configured === 'cloud' ||
      configured === 'cloud_api'
    ) {
      return 'meta';
    }
    return 'baileys';
  }

  private cleanPhoneForMeta(to: string): string {
    return to.includes('@')
      ? to.split('@')[0].replace(/[^0-9]/g, '')
      : to.replace(/[^0-9]/g, '');
  }

  // WhatsApp Sending Method (Plain Text)
  async sendMessage(to: string, message: string) {
    const provider = this.getWhatsAppProvider();

    if (provider === 'meta') {
      return this.sendMetaMessage(to, message);
    } else {
      // Baileys provider
      if (this.baileysService && this.baileysService.isReady()) {
        return this.baileysService.sendMessage(to, message);
      }
      this.logger.debug(
        'Baileys not active/connected, trying Meta Cloud API fallback...',
      );
      return this.sendMetaMessage(to, message);
    }
  }

  // Marks an incoming message as read and shows the typing indicator.
  // Meta clears the indicator when we reply, or after 25 seconds.
  private async markReadAndTypeMeta(messageId?: string) {
    if (
      !messageId ||
      !process.env.WHATSAPP_PHONE_ID ||
      !process.env.WHATSAPP_TOKEN
    ) {
      return;
    }
    try {
      const url = `https://graph.facebook.com/v22.0/${process.env.WHATSAPP_PHONE_ID}/messages`;
      await firstValueFrom(
        this.http.post(
          url,
          {
            messaging_product: 'whatsapp',
            status: 'read',
            message_id: messageId,
            typing_indicator: { type: 'text' },
          },
          {
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
            },
          },
        ),
      );
    } catch (error) {
      this.logger.debug(
        `Failed to send read/typing indicator: ${JSON.stringify(error.response?.data || error.message)}`,
      );
    }
  }

  private async sendMetaMessage(to: string, message: string) {
    if (!process.env.WHATSAPP_PHONE_ID || !process.env.WHATSAPP_TOKEN) {
      this.logger.warn(
        'Meta WhatsApp credentials missing in .env (WHATSAPP_PHONE_ID or WHATSAPP_TOKEN)',
      );
      return;
    }

    try {
      const recipient = this.cleanPhoneForMeta(to);
      const url = `https://graph.facebook.com/v22.0/${process.env.WHATSAPP_PHONE_ID}/messages`;

      const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        type: 'text',
        to: recipient,
        text: { body: message },
      };

      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
      };

      const response = await firstValueFrom(
        this.http.post(url, payload, { headers }),
      );

      this.logger.log(`Sent Meta API text message to ${recipient}`);
      return response.data;
    } catch (error) {
      this.logger.error(
        'Failed to send WhatsApp message via Meta API:',
        error.response?.data || error.message,
      );
    }
  }

  // WhatsApp Interactive Buttons Method
  async sendInteractiveButtons(
    to: string,
    bodyText: string,
    buttons: { id: string; title: string }[],
  ) {
    const provider = this.getWhatsAppProvider();

    if (provider === 'meta') {
      return this.sendMetaInteractiveButtons(to, bodyText, buttons);
    } else {
      // Baileys provider
      if (this.baileysService && this.baileysService.isReady()) {
        return this.baileysService.sendInteractiveButtons(
          to,
          bodyText,
          buttons,
        );
      }
      this.logger.debug(
        'Baileys not active/connected, trying Meta Cloud API fallback...',
      );
      return this.sendMetaInteractiveButtons(to, bodyText, buttons);
    }
  }

  private async sendMetaInteractiveButtons(
    to: string,
    bodyText: string,
    buttons: { id: string; title: string }[],
  ) {
    if (!process.env.WHATSAPP_PHONE_ID || !process.env.WHATSAPP_TOKEN) {
      this.logger.warn(
        'Meta WhatsApp credentials missing in .env (WHATSAPP_PHONE_ID or WHATSAPP_TOKEN)',
      );
      return;
    }

    try {
      const recipient = this.cleanPhoneForMeta(to);
      const url = `https://graph.facebook.com/v22.0/${process.env.WHATSAPP_PHONE_ID}/messages`;

      const formattedButtons = buttons.slice(0, 3).map((btn) => ({
        type: 'reply',
        reply: {
          id: btn.id,
          title: btn.title.slice(0, 20),
        },
      }));

      const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        type: 'interactive',
        to: recipient,
        interactive: {
          type: 'button',
          body: { text: bodyText },
          action: {
            buttons: formattedButtons,
          },
        },
      };

      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
      };

      const response = await firstValueFrom(
        this.http.post(url, payload, { headers }),
      );

      this.logger.log(`Sent Meta API interactive buttons to ${recipient}`);
      return response.data;
    } catch (error) {
      this.logger.error(
        'Failed to send Meta API interactive buttons (falling back to plain text):',
        error.response?.data || error.message,
      );
      await this.sendMetaMessage(to, bodyText);
    }
  }

  // Transcribe WhatsApp Voice Note with Whisper
  private async transcribeWhatsAppAudio(audioId: string): Promise<string> {
    try {
      // 1. Get media URL from WhatsApp API
      const mediaUrlRes = await firstValueFrom(
        this.http.get(`https://graph.facebook.com/v22.0/${audioId}`, {
          headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` },
        }),
      );

      const downloadUrl = mediaUrlRes.data?.url;
      if (!downloadUrl) {
        throw new Error('Media URL not found in WhatsApp response');
      }

      // 2. Download the binary audio data
      const audioBufferRes = await firstValueFrom(
        this.http.get(downloadUrl, {
          responseType: 'arraybuffer',
          headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` },
        }),
      );

      const audioBuffer = Buffer.from(audioBufferRes.data);

      // 3. Convert buffer to OpenAI file format and transcribe with Whisper
      const file = await toFile(audioBuffer, 'voice_message.ogg');
      const transcription = await this.llmService.transcribeAudio(file);

      return transcription.text?.trim() || '';
    } catch (error) {
      this.logger.error(
        'Error downloading or transcribing WhatsApp audio:',
        error,
      );
      return '';
    }
  }

  private formatUserName(raw: string): string {
    let name = raw.trim();
    name = name
      .replace(
        /^(my\s+name\s+is|i\s*['’]?m|i\s+am|call\s+me|you\s+can\s+call\s+me|it\s*['’]?s)\s+/i,
        '',
      )
      .replace(/[.!?,]+$/, '')
      .trim();

    const lower = name.toLowerCase();
    const genericGreetings = [
      'hello',
      'hi',
      'hey',
      'yo',
      'good morning',
      'good afternoon',
      'good evening',
      'continue',
      'start',
      'yes',
      'ok',
      'okay',
      'sure',
      'amen',
      'friend',
    ];

    if (!name || genericGreetings.includes(lower)) {
      return 'Friend';
    }

    if (name.length > 30) {
      name = name.substring(0, 30).trim();
    }

    return name
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }
}
