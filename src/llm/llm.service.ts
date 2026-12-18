import { Injectable, Logger } from '@nestjs/common';
import OpenAI from 'openai';

export type ChatCompletionParams = Omit<
  OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
  'model'
> & {
  model?: string;
};

export type AudioTranscriptionFile =
  Parameters<OpenAI['audio']['transcriptions']['create']>[0]['file'];

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);

  readonly client: OpenAI;
  readonly model: string;
  readonly baseUrl?: string;

  readonly sttClient: OpenAI;
  readonly sttModel: string;

  constructor() {
    this.baseUrl = process.env.LLM_BASE_URL?.trim() || undefined;
    this.model = process.env.LLM_MODEL?.trim() || 'gpt-4o-mini';

    const apiKey =
      process.env.LLM_API_KEY?.trim() ||
      process.env.OPENAI_API_KEY?.trim() ||
      (this.baseUrl ? 'not-required' : undefined);

    this.client = new OpenAI({
      apiKey,
      ...(this.baseUrl ? { baseURL: this.baseUrl } : {}),
    });

    const sttBaseUrl = process.env.LLM_STT_BASE_URL?.trim() || undefined;
    const sttApiKey = process.env.LLM_STT_API_KEY?.trim() || undefined;
    this.sttModel = process.env.LLM_STT_MODEL?.trim() || 'whisper-1';

    if (sttBaseUrl || sttApiKey) {
      const resolvedSttBaseUrl = sttBaseUrl || this.baseUrl;
      const resolvedSttApiKey =
        sttApiKey ||
        process.env.OPENAI_API_KEY?.trim() ||
        apiKey ||
        (resolvedSttBaseUrl ? 'not-required' : undefined);

      this.sttClient = new OpenAI({
        apiKey: resolvedSttApiKey,
        ...(resolvedSttBaseUrl ? { baseURL: resolvedSttBaseUrl } : {}),
      });
    } else {
      this.sttClient = this.client;
    }

    if (process.env.NODE_ENV !== 'test') {
      this.logger.log(
        `LLM configured: model="${this.model}", baseURL="${this.baseUrl || 'https://api.openai.com/v1'}", sttModel="${this.sttModel}"`,
      );
    }
  }

  createChatCompletion(
    params: ChatCompletionParams,
  ): Promise<OpenAI.Chat.Completions.ChatCompletion> {
    return this.client.chat.completions.create({
      ...params,
      model: params.model || this.model,
    });
  }

  transcribeAudio(
    file: AudioTranscriptionFile,
    model?: string,
  ): Promise<OpenAI.Audio.Transcriptions.Transcription> {
    return this.sttClient.audio.transcriptions.create({
      file,
      model: model || this.sttModel,
    });
  }
}
