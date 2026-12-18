import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import * as mongoose from 'mongoose';

export type UserDocument = mongoose.HydratedDocument<User>;

@Schema({
  timestamps: true,
  toJSON: {
    transform: (doc, ret: any) => {
      ret.id = ret._id.toString();
      delete ret._id;
      delete ret.__v;
      return ret;
    },
  },
})
export class User {
  @Prop({ unique: true, required: true })
  whatsappId: string;

  @Prop()
  name: string;

  @Prop({ default: true })
  allowMemory?: boolean;

  @Prop({ default: 'web' })
  preferredTranslation?: string;

  @Prop({ default: true })
  devotionalEnabled?: boolean;

  @Prop({ default: true })
  checkinEnabled?: boolean;

  @Prop({ default: true })
  allowOutboundMessages?: boolean;

  @Prop()
  lastInteractionAt?: Date;

  @Prop()
  currentSessionId?: string;

  @Prop({ default: false })
  onboarded?: boolean;

  @Prop({ default: 'NOT_STARTED' })
  onboardingStep?: string;

  @Prop()
  spiritualSummary?: string;
}

export const UserSchema = SchemaFactory.createForClass(User);
