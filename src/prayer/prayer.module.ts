import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PrayerService } from './prayer.service';
import { Prayer, PrayerSchema } from './prayer.schema';
import { UsersModule } from '../users/users.module';
import { MessagesModule } from '../messages/messages.module';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: Prayer.name, schema: PrayerSchema }]),
    UsersModule,
    forwardRef(() => MessagesModule),
  ],
  providers: [PrayerService],
  exports: [PrayerService],
})
export class PrayerModule {}
