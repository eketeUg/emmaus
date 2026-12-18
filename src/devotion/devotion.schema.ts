import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import * as mongoose from 'mongoose';

export type DevotionDocument = mongoose.HydratedDocument<Devotion>;

@Schema({ timestamps: true })
export class Devotion {
  @Prop({ required: true, unique: true, index: true })
  date: string; // YYYY-MM-DD

  @Prop({ required: true })
  theme: string;

  @Prop({ required: true })
  scriptureReference: string;

  @Prop({ required: true })
  scriptureText: string;

  @Prop({ required: true })
  reflection: string;

  @Prop({ required: true })
  prayer: string;
}

export const DevotionSchema = SchemaFactory.createForClass(Devotion);
