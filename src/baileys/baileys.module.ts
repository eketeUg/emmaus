import { Module, forwardRef } from '@nestjs/common';
import { BaileysService } from './baileys.service';
import { MessagesModule } from '../messages/messages.module';

@Module({
  imports: [forwardRef(() => MessagesModule)],
  providers: [BaileysService],
  exports: [BaileysService],
})
export class BaileysModule {}
