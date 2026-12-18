import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import * as mongoose from 'mongoose';

export type PrayerDocument = mongoose.HydratedDocument<Prayer>;

@Schema({ timestamps: true })
export class Prayer {
  @Prop({ required: true, index: true })
  whatsappId: string;

  @Prop({ required: true })
  request: string;

  @Prop()
  topic?: string;

  @Prop({
    required: true,
    enum: ['active', 'answered', 'archived'],
    default: 'active',
  })
  status: 'active' | 'answered' | 'archived';

  @Prop({ default: false })
  answered: boolean;

  @Prop()
  answeredAt?: Date;

  @Prop()
  testimony?: string;

  @Prop()
  lastFollowUpAt?: Date;

  @Prop({ default: 0 })
  followUpCount?: number;

  @Prop({ default: Date.now })
  createdAt?: Date;
}

export const PrayerSchema = SchemaFactory.createForClass(Prayer);
