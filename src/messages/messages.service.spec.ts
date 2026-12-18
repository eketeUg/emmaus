import { Test, TestingModule } from '@nestjs/testing';
import { HttpService } from '@nestjs/axios';
import { MessagesService } from './messages.service';
import { UsersService } from '../users/users.service';
import { IntentsService } from '../intents/intents.service';
import { HardMomentsService } from '../hard-moments/hard-moments.service';
import { MemoryService } from '../memory/memory.service';
import { BibleService } from '../bible/bible.service';
import { PrayerService } from '../prayer/prayer.service';
import { CheckinsService } from '../checkins/checkins.service';
import { DevotionService } from '../devotion/devotion.service';
import { BaileysService } from '../baileys/baileys.service';
import { LlmService } from '../llm/llm.service';

describe('MessagesService', () => {
  let service: MessagesService;

  const mockUsersService = {};
  const mockIntentsService = {};
  const mockHardMomentsService = {};
  const mockMemoryService = {};
  const mockBibleService = {};
  const mockPrayerService = {};
  const mockCheckinsService = {};
  const mockDevotionService = {};
  const mockBaileysService = {};
  const mockLlmService = {
    createChatCompletion: jest.fn(),
    transcribeAudio: jest.fn(),
  };
  const mockHttpService = {};

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MessagesService,
        { provide: UsersService, useValue: mockUsersService },
        { provide: IntentsService, useValue: mockIntentsService },
        { provide: HardMomentsService, useValue: mockHardMomentsService },
        { provide: MemoryService, useValue: mockMemoryService },
        { provide: BibleService, useValue: mockBibleService },
        { provide: PrayerService, useValue: mockPrayerService },
        { provide: CheckinsService, useValue: mockCheckinsService },
        { provide: DevotionService, useValue: mockDevotionService },
        { provide: BaileysService, useValue: mockBaileysService },
        { provide: LlmService, useValue: mockLlmService },
        { provide: HttpService, useValue: mockHttpService },
      ],
    }).compile();

    service = module.get<MessagesService>(MessagesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
