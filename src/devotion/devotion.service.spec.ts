import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { DevotionService } from './devotion.service';
import { Devotion } from './devotion.schema';
import { BibleService } from '../bible/bible.service';
import { UsersService } from '../users/users.service';
import { MessagesService } from '../messages/messages.service';
import { LlmService } from '../llm/llm.service';

describe('DevotionService', () => {
  let service: DevotionService;

  const mockDevotionModel = {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
  };
  const mockBibleService = {
    fetchVerse: jest.fn(),
  };
  const mockUsersService = {
    findAll: jest.fn(),
  };
  const mockMessagesService = {
    sendInteractiveButtons: jest.fn(),
  };
  const mockLlmService = {
    createChatCompletion: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DevotionService,
        {
          provide: getModelToken(Devotion.name),
          useValue: mockDevotionModel,
        },
        {
          provide: BibleService,
          useValue: mockBibleService,
        },
        {
          provide: UsersService,
          useValue: mockUsersService,
        },
        {
          provide: MessagesService,
          useValue: mockMessagesService,
        },
        {
          provide: LlmService,
          useValue: mockLlmService,
        },
      ],
    }).compile();

    service = module.get<DevotionService>(DevotionService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
