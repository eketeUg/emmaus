import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Devotion, DevotionSchema } from './devotion.schema';
import { DevotionService } from './devotion.service';
import { BibleModule } from '../bible/bible.module';
import { UsersModule } from '../users/users.module';
import { MessagesModule } from '../messages/messages.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Devotion.name, schema: DevotionSchema },
    ]),
    BibleModule,
    UsersModule,
    forwardRef(() => MessagesModule),
  ],
  providers: [DevotionService],
  exports: [DevotionService],
})
export class DevotionModule {}
