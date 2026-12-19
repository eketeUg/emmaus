import {
  Injectable,
  Logger,
  OnModuleInit,
  Inject,
  forwardRef,
} from '@nestjs/common';
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  Browsers,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import * as qrcode from 'qrcode-terminal';
import pino from 'pino';
import { MessagesService } from '../messages/messages.service';

@Injectable()
export class BaileysService implements OnModuleInit {
  private readonly logger = new Logger(BaileysService.name);
  private sock: any = null;

  constructor(
    @Inject(forwardRef(() => MessagesService))
    private readonly messagesService: MessagesService,
  ) {}

  isReady(): boolean {
    return !!this.sock;
  }

  async onModuleInit() {
    const provider = (process.env.WHATSAPP_PROVIDER || 'baileys').toLowerCase();
    if (
      provider === 'meta' ||
      provider === 'cloud' ||
      provider === 'cloud_api'
    ) {
      this.logger.log(
        '📱 WhatsApp provider is set to "meta" (Cloud API). Baileys gateway is idle.',
      );
      return;
    }

    // Only connect if not in test environment
    if (process.env.NODE_ENV !== 'test') {
      await this.connectToWhatsApp();
    }
  }

  async connectToWhatsApp() {
    try {
      const { state, saveCreds } =
        await useMultiFileAuthState('baileys_auth_info');

      let version: [number, number, number] = [2, 3000, 1015901307];
      try {
        const versionInfo = await fetchLatestBaileysVersion();
        if (versionInfo && versionInfo.version) {
          version = versionInfo.version;
          this.logger.log(
            `Using latest WhatsApp Web version: v${version.join('.')}`,
          );
        }
      } catch {
        this.logger.debug('Using default WA web version.');
      }

      this.sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }) as any,
        printQRInTerminal: false,
        browser: Browsers
          ? Browsers.macOS('Desktop')
          : ['Ubuntu', 'Chrome', '20.0.04'],
        connectTimeoutMs: 60_000,
        keepAliveIntervalMs: 15_000,
        syncFullHistory: false,
      });

      this.sock.ev.on('creds.update', saveCreds);

      this.logger.log('Initializing WhatsApp Baileys connection...');

      this.sock.ev.on('connection.update', (update: any) => {
        const { connection, lastDisconnect, qr } = update;

        if (connection === 'connecting') {
          this.logger.log('Connecting to WhatsApp Web gateway...');
        }

        if (qr) {
          this.logger.log('⚡ QR Code generated! Please scan below:');
          console.log(
            '\n======================================================',
          );
          console.log(' Scan this QR code in WhatsApp (Linked Devices):');
          console.log(
            '======================================================\n',
          );
          qrcode.generate(qr, { small: true });
          console.log(
            '\n======================================================\n',
          );
        }

        if (connection === 'close') {
          const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;
          const isLoggedOut = statusCode === DisconnectReason.loggedOut;
          this.logger.warn(
            `Connection closed (status: ${statusCode || 'unknown'}). Reason: ${lastDisconnect?.error?.message || lastDisconnect?.error}`,
          );

          if (!isLoggedOut) {
            this.logger.log('Attempting to reconnect in 3 seconds...');
            setTimeout(() => {
              this.connectToWhatsApp();
            }, 3000);
          } else {
            this.logger.error(
              'WhatsApp session logged out. Please remove the "baileys_auth_info" directory and restart to scan a new QR code.',
            );
          }
        } else if (connection === 'open') {
          this.logger.log(
            '✅ Emmaus is successfully connected to WhatsApp via Baileys!',
          );
        }
      });

      this.sock.ev.on('messages.upsert', async (m) => {
        if (m.type !== 'notify') return;

        for (const msg of m.messages) {
          if (!msg.message || msg.key.fromMe) continue;

          const remoteJid = msg.key.remoteJid;
          if (!remoteJid || remoteJid.includes('@g.us')) continue; // Skip group chats for now

          // Extract text content
          const text =
            msg.message.conversation ||
            msg.message.extendedTextMessage?.text ||
            msg.message.imageMessage?.caption ||
            '';

          if (!text.trim()) continue;

          const userIdentifier = remoteJid;
          this.logger.log(`Received message from ${userIdentifier}: "${text}"`);

          // Blue ticks + "typing..." while the reply is prepared
          await this.markRead(msg.key);
          await this.setPresence(remoteJid, 'composing');
          // WhatsApp drops "typing" after ~10s, so refresh it while working
          const typingTimer = setInterval(
            () => void this.setPresence(remoteJid, 'composing'),
            8000,
          );

          try {
            await this.messagesService.processIncomingTextMessage(
              userIdentifier,
              text,
            );
          } finally {
            // Stop typing even if no reply was sent or an error happened
            clearInterval(typingTimer);
            await this.setPresence(remoteJid, 'paused');
          }
        }
      });
    } catch (error) {
      this.logger.error('Error connecting to WhatsApp via Baileys:', error);
    }
  }

  async markRead(key: any) {
    try {
      await this.sock?.readMessages([key]);
    } catch (error) {
      this.logger.debug(`Failed to mark message as read: ${error}`);
    }
  }

  async setPresence(jid: string, state: 'composing' | 'paused') {
    try {
      await this.sock?.sendPresenceUpdate(state, jid);
    } catch (error) {
      this.logger.debug(`Failed to set presence: ${error}`);
    }
  }

  async sendMessage(to: string, message: string) {
    if (!this.sock) {
      this.logger.warn('Baileys socket is not connected yet.');
      return;
    }

    try {
      const jid = to.includes('@') ? to : `${to}@s.whatsapp.net`;

      await this.sock.sendMessage(jid, { text: message });
      await this.setPresence(jid, 'paused');
      this.logger.log(`Sent Baileys message to ${jid}`);
    } catch (error) {
      this.logger.error(`Failed to send Baileys message to ${to}:`, error);
    }
  }

  async sendInteractiveButtons(
    to: string,
    bodyText: string,
    buttons: { id: string; title: string }[],
  ) {
    // Format buttons as readable menu for standard WhatsApp
    const buttonList = buttons.map((b, i) => `👉 *${b.title}*`).join('\n');
    const fullText = `${bodyText}\n\n${buttonList}`;

    await this.sendMessage(to, fullText);
  }
}
