import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Memory } from './memory.schema';

@Injectable()
export class MemoryService {
  constructor(
    @InjectModel(Memory.name) private readonly memoryModel: Model<Memory>,
  ) {}

  async saveMessage(
    whatsappId: string,
    role: 'user' | 'assistant',
    content: string,
    sessionId?: string,
    isClosure = false,
  ): Promise<void> {
    await this.memoryModel.create({
      whatsappId,
      role,
      content,
      sessionId,
      isClosure,
    });
  }

  async getRecentContext(
    whatsappId: string,
    sessionId?: string,
    limit = 12,
  ): Promise<{ role: 'user' | 'assistant'; content: string }[]> {
    const filter: any = { whatsappId };
    if (sessionId) {
      filter.sessionId = sessionId;
    }

    const docs = await this.memoryModel
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .exec();

    // Reverse to get chronological order (oldest first)
    return docs.reverse().map((doc) => ({
      role: doc.role,
      content: doc.content,
    }));
  }

  async getSessionMessages(whatsappId: string, sessionId: string) {
    return this.memoryModel
      .find({ whatsappId, sessionId })
      .sort({ createdAt: 1 })
      .exec();
  }
}
