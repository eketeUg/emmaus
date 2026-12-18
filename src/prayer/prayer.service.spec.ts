import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { PrayerService } from './prayer.service';
import { Prayer } from './prayer.schema';
import { UsersService } from '../users/users.service';
import { MessagesService } from '../messages/messages.service';
import { LlmService } from '../llm/llm.service';

describe('PrayerService', () => {
  let service: PrayerService;

  const mockPrayerModel = {
    create: jest.fn(),
  };
  const mockUsersService = {
    findByWhatsappId: jest.fn(),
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
        PrayerService,
        {
          provide: getModelToken(Prayer.name),
          useValue: mockPrayerModel,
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

    service = module.get<PrayerService>(PrayerService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
