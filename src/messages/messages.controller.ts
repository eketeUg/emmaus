import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Logger,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { MessagesService } from './messages.service';

@Controller('messages')
export class MessagesController {
  private readonly logger = new Logger(MessagesController.name);
  // In-memory message deduplication set with timestamps
  private readonly processedMessageIds = new Map<string, number>();

  constructor(private readonly messagesService: MessagesService) {
    // Periodically clean up message IDs older than 10 minutes
    const timer = setInterval(
      () => {
        const now = Date.now();
        for (const [id, timestamp] of this.processedMessageIds.entries()) {
          if (now - timestamp > 10 * 60 * 1000) {
            this.processedMessageIds.delete(id);
          }
        }
      },
      5 * 60 * 1000,
    );
    if (timer.unref) {
      timer.unref();
    }
  }

  @Get('webhook')
  verifyWebhook(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
  ) {
    if (mode === 'subscribe' && token === process.env.WHATSAPP_VERIFY_TOKEN) {
      this.logger.log('WhatsApp webhook verified successfully.');
      return challenge;
    }
    this.logger.warn('WhatsApp webhook verification failed.');
    return 'Verification failed';
  }

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  receiveMessage(@Body() body: any) {
    this.logger.log(`Received incoming webhook POST: ${JSON.stringify(body)}`);

    const message = body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!message) {
      this.logger.log(
        'Webhook event received, but no user message payload found (likely a delivery status update).',
      );
      return { status: 'NO_MESSAGE' };
    }

    const messageId = message.id;
    if (messageId && this.processedMessageIds.has(messageId)) {
      this.logger.log(`Ignoring duplicate webhook message: ${messageId}`);
      return { status: 'DUPLICATE_IGNORED' };
    }

    if (messageId) {
      this.processedMessageIds.set(messageId, Date.now());
    }

    // Process asynchronously without blocking WhatsApp webhook delivery acknowledgment
    this.messagesService.handleIncomingMessage(message).catch((error) => {
      this.logger.error('Error handling incoming WhatsApp message:', error);
    });

    return { status: 'EVENT_RECEIVED' };
  }
}
