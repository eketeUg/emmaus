import { Test, TestingModule } from '@nestjs/testing';
import { HttpService } from '@nestjs/axios';
import { BibleService } from './bible.service';
import { LlmService } from '../llm/llm.service';

describe('BibleService', () => {
  let service: BibleService;

  const mockHttpService = {
    get: jest.fn(),
  };
  const mockLlmService = {
    createChatCompletion: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BibleService,
        {
          provide: HttpService,
          useValue: mockHttpService,
        },
        {
          provide: LlmService,
          useValue: mockLlmService,
        },
      ],
    }).compile();

    service = module.get<BibleService>(BibleService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
