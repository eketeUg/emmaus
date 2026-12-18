import { Test, TestingModule } from '@nestjs/testing';
import { IntentsService } from './intents.service';
import { LlmService } from '../llm/llm.service';

describe('IntentsService', () => {
  let service: IntentsService;

  const mockLlmService = {
    createChatCompletion: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IntentsService,
        { provide: LlmService, useValue: mockLlmService },
      ],
    }).compile();

    service = module.get<IntentsService>(IntentsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
