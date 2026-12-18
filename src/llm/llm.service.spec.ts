import { LlmService } from './llm.service';

describe('LlmService', () => {
  const envKeys = [
    'OPENAI_API_KEY',
    'LLM_API_KEY',
    'LLM_BASE_URL',
    'LLM_MODEL',
    'LLM_STT_API_KEY',
    'LLM_STT_BASE_URL',
    'LLM_STT_MODEL',
  ];
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of envKeys) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of envKeys) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it('defaults to OpenAI settings using OPENAI_API_KEY', () => {
    process.env.OPENAI_API_KEY = 'openai-test-key';

    const service = new LlmService();

    expect(service.model).toBe('gpt-4o-mini');
    expect(service.sttModel).toBe('whisper-1');
    expect(service.baseUrl).toBeUndefined();
    expect(service.client.apiKey).toBe('openai-test-key');
    expect(service.sttClient).toBe(service.client);
  });

  it('uses LLM_* variables for any OpenAI-compatible provider', () => {
    process.env.OPENAI_API_KEY = 'openai-test-key';
    process.env.LLM_API_KEY = 'groq-test-key';
    process.env.LLM_BASE_URL = 'https://api.groq.com/openai/v1';
    process.env.LLM_MODEL = 'llama-3.3-70b-versatile';

    const service = new LlmService();

    expect(service.model).toBe('llama-3.3-70b-versatile');
    expect(service.baseUrl).toBe('https://api.groq.com/openai/v1');
    expect(service.client.apiKey).toBe('groq-test-key');
    expect(service.client.baseURL).toBe('https://api.groq.com/openai/v1');
    expect(service.sttClient).toBe(service.client);
  });

  it('uses a placeholder key for local endpoints when no API key is set', () => {
    process.env.LLM_BASE_URL = 'http://localhost:11434/v1';
    process.env.LLM_MODEL = 'llama3.2';

    const service = new LlmService();

    expect(service.baseUrl).toBe('http://localhost:11434/v1');
    expect(service.client.apiKey).toBe('not-required');
    expect(service.model).toBe('llama3.2');
  });

  it('configures a separate STT client when LLM_STT_* variables are set', () => {
    process.env.LLM_BASE_URL = 'https://openrouter.ai/api/v1';
    process.env.LLM_API_KEY = 'openrouter-key';
    process.env.LLM_STT_BASE_URL = 'https://api.openai.com/v1';
    process.env.LLM_STT_API_KEY = 'stt-key';
    process.env.LLM_STT_MODEL = 'whisper-large-v3-turbo';

    const service = new LlmService();

    expect(service.sttClient).not.toBe(service.client);
    expect(service.sttClient.apiKey).toBe('stt-key');
    expect(service.sttClient.baseURL).toBe('https://api.openai.com/v1');
    expect(service.sttModel).toBe('whisper-large-v3-turbo');
  });

  it('ignores blank LLM_BASE_URL and LLM_MODEL values', () => {
    process.env.OPENAI_API_KEY = 'openai-test-key';
    process.env.LLM_BASE_URL = '   ';
    process.env.LLM_MODEL = '  ';

    const service = new LlmService();

    expect(service.baseUrl).toBeUndefined();
    expect(service.model).toBe('gpt-4o-mini');
  });

  it('passes the configured model to chat completions and audio transcriptions', async () => {
    process.env.OPENAI_API_KEY = 'openai-test-key';
    process.env.LLM_MODEL = 'custom-chat-model';
    process.env.LLM_STT_MODEL = 'custom-stt-model';

    const service = new LlmService();
    const chatSpy = jest
      .spyOn(service.client.chat.completions, 'create')
      .mockResolvedValue({} as any);
    const sttSpy = jest
      .spyOn(service.sttClient.audio.transcriptions, 'create')
      .mockResolvedValue({ text: 'hello' } as any);

    await service.createChatCompletion({
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(chatSpy).toHaveBeenCalledWith({
      model: 'custom-chat-model',
      messages: [{ role: 'user', content: 'hi' }],
    });

    await service.transcribeAudio('mock-file' as any);
    expect(sttSpy).toHaveBeenCalledWith({
      file: 'mock-file',
      model: 'custom-stt-model',
    });
  });
});
