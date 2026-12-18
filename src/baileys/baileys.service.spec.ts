import { Test, TestingModule } from '@nestjs/testing';
import { BaileysService } from './baileys.service';
import { MessagesService } from '../messages/messages.service';

describe('BaileysService', () => {
  let service: BaileysService;

  const mockMessagesService = {
    processIncomingTextMessage: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BaileysService,
        {
          provide: MessagesService,
          useValue: mockMessagesService,
        },
      ],
    }).compile();

    service = module.get<BaileysService>(BaileysService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
