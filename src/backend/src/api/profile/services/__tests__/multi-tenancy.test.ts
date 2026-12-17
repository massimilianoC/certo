import multiTenancyFactory from '../multi-tenancy';

describe('Multi-Tenancy Service', () => {
  let service: ReturnType<typeof multiTenancyFactory>;

  beforeEach(() => {
    // Mock strapi service
    global.strapi = {
      entityService: {
        findMany: jest.fn(),
        findOne: jest.fn(),
      },
    } as any;

    service = multiTenancyFactory();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getUserProfiles', () => {
    it('should return profiles owned by a user', async () => {
      const mockProfiles = [
        { id: 1, name: 'Profile 1', owner: { id: 123 } },
        { id: 2, name: 'Profile 2', owner: { id: 123 } },
      ];

      (global.strapi.entityService.findMany as jest.Mock).mockResolvedValue(mockProfiles);

      const result = await service.getUserProfiles(123);

      expect(global.strapi.entityService.findMany).toHaveBeenCalledWith(
        'api::profile.profile',
        {
          filters: { owner: { id: 123 } },
        }
      );
      expect(result).toEqual(mockProfiles);
    });

    // FORK: i profili senza owner non sono più inclusi (policy "solo proprietario")
    it('does not ask for profiles with no owner', async () => {
      (global.strapi.entityService.findMany as jest.Mock).mockResolvedValue([]);
      await service.getUserProfiles(123);
      const filters = (global.strapi.entityService.findMany as jest.Mock).mock.calls[0][1].filters;
      expect(JSON.stringify(filters)).not.toContain('null');
    });

    it('should return empty array if user has no profiles', async () => {
      (global.strapi.entityService.findMany as jest.Mock).mockResolvedValue([]);

      const result = await service.getUserProfiles(999);

      expect(result).toEqual([]);
    });
  });

  describe('userOwnsProfile', () => {
    it('should return true if user owns the profile', async () => {
      const mockProfile = { id: 1, name: 'Profile 1', owner: { id: 123 } };

      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(mockProfile);

      const result = await service.userOwnsProfile(123, 1);

      expect(result).toBe(true);
    });

    it('should return false if user does not own the profile', async () => {
      const mockProfile = { id: 1, name: 'Profile 1', owner: { id: 456 } };

      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(mockProfile);

      const result = await service.userOwnsProfile(123, 1);

      expect(result).toBe(false);
    });

    it('should return false if profile does not exist', async () => {
      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(null);

      const result = await service.userOwnsProfile(123, 999);

      expect(result).toBe(false);
    });

    it('requests the owner relation (fork)', async () => {
      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(null);
      await service.userOwnsProfile(123, 1);
      expect(global.strapi.entityService.findOne).toHaveBeenCalledWith('api::profile.profile', 1, { populate: ['owner'] });
    });

    // FORK: un profilo senza owner non appartiene a nessuno
    it('should return false for a profile with no owner', async () => {
      const mockProfile = { id: 1, name: 'Legacy Profile', owner: null };

      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(mockProfile);

      const result = await service.userOwnsProfile(123, 1);

      expect(result).toBe(false);
    });
  });

  describe('userCanAccessCredential', () => {
    it('should return true if user owns issuer profile', async () => {
      const mockCredential = {
        id: 1,
        credentialId: 'urn:uuid:123',
        issuer: { id: 1, owner: { id: 123 } },
        recipient: { id: 2, owner: { id: 456 } },
      };

      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(mockCredential);

      const result = await service.userCanAccessCredential(123, 1);

      expect(result).toBe(true);
    });

    it('should return true if user owns recipient profile', async () => {
      const mockCredential = {
        id: 1,
        credentialId: 'urn:uuid:123',
        issuer: { id: 1, owner: { id: 456 } },
        recipient: { id: 2, owner: { id: 123 } },
      };

      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(mockCredential);

      const result = await service.userCanAccessCredential(123, 1);

      expect(result).toBe(true);
    });

    it('should return false if user does not own either profile', async () => {
      const mockCredential = {
        id: 1,
        credentialId: 'urn:uuid:123',
        issuer: { id: 1, owner: { id: 456 } },
        recipient: { id: 2, owner: { id: 789 } },
      };

      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(mockCredential);

      const result = await service.userCanAccessCredential(123, 1);

      expect(result).toBe(false);
    });

    it('should return false if credential does not exist', async () => {
      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(null);

      const result = await service.userCanAccessCredential(123, 999);

      expect(result).toBe(false);
    });

    // FORK: emittente senza owner = nessun accesso
    it('should return false if issuer profile has no owner', async () => {
      const mockCredential = {
        id: 1,
        credentialId: 'urn:uuid:legacy',
        issuer: { id: 1, owner: null },
        recipient: { id: 2, owner: { id: 456 } },
      };

      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(mockCredential);

      const result = await service.userCanAccessCredential(123, 1);

      expect(result).toBe(false);
    });

    // FORK: i profili destinatario nascono senza owner: non aprono la credenziale a tutti.
    it('should return false if only the recipient profile has no owner', async () => {
      const mockCredential = {
        id: 1,
        credentialId: 'urn:uuid:legacy',
        issuer: { id: 1, owner: { id: 456 } },
        recipient: { id: 2, owner: null },
      };

      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(mockCredential);

      const result = await service.userCanAccessCredential(123, 1);

      expect(result).toBe(false);
    });

    // FORK: senza populate la relazione owner non arriva e il controllo passava sempre.
    it('requests the nested owner relations', async () => {
      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(null);
      await service.userCanAccessCredential(123, 1);
      expect(global.strapi.entityService.findOne).toHaveBeenCalledWith('api::credential.credential', 1, {
        populate: { issuer: { populate: ['owner'] }, recipient: { populate: ['owner'] } },
      });
    });
  });

  describe('userCanAccessAchievement', () => {
    it('should return true if user owns creator profile', async () => {
      const mockAchievement = {
        id: 1,
        name: 'Achievement 1',
        creator: { id: 1, owner: { id: 123 } },
      };

      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(mockAchievement);

      const result = await service.userCanAccessAchievement(123, 1);

      expect(result).toBe(true);
    });

    it('should return false if user does not own creator profile', async () => {
      const mockAchievement = {
        id: 1,
        name: 'Achievement 1',
        creator: { id: 1, owner: { id: 456 } },
      };

      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(mockAchievement);

      const result = await service.userCanAccessAchievement(123, 1);

      expect(result).toBe(false);
    });

    it('should return false if achievement does not exist', async () => {
      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(null);

      const result = await service.userCanAccessAchievement(123, 999);

      expect(result).toBe(false);
    });

    // FORK: creatore senza owner = nessun accesso
    it('should return false if creator profile has no owner', async () => {
      const mockAchievement = {
        id: 1,
        name: 'Legacy Achievement',
        creator: { id: 1, owner: null },
      };

      (global.strapi.entityService.findOne as jest.Mock).mockResolvedValue(mockAchievement);

      const result = await service.userCanAccessAchievement(123, 1);

      expect(result).toBe(false);
    });
  });

  describe('getUserCredentials', () => {
    it('should return credentials where user owns issuer profile', async () => {
      const mockProfileIds = [1];
      const mockCredentials = [
        {
          id: 1,
          credentialId: 'urn:uuid:123',
          issuer: { id: 1 },
          recipient: { id: 2 },
        },
      ];

      (global.strapi.entityService.findMany as jest.Mock)
        .mockResolvedValueOnce([{ id: 1 }, { id: 9 }]) // accessibili: propri + senza owner
        .mockResolvedValueOnce([{ id: 1 }]) // FORK: solo quelli posseduti
        .mockResolvedValueOnce(mockCredentials);

      const result = await service.getUserCredentials(123);

      expect(result).toEqual(mockCredentials);
      // FORK: il destinatario conta solo se posseduto davvero
      const filters = (global.strapi.entityService.findMany as jest.Mock).mock.calls[2][1].filters;
      expect(filters.$or).toEqual([
        { issuer: { id: { $in: [1, 9] } } },
        { recipient: { id: { $in: [1] } } },
      ]);
    });
  });

  describe('getUserEvidence', () => {
    it('should return evidence for user credentials', async () => {
      const mockCredentials = [{ id: 1 }, { id: 2 }];
      const mockEvidence = [
        { id: 1, credential: { id: 1 } },
        { id: 2, credential: { id: 2 } },
      ];

      (global.strapi.entityService.findMany as jest.Mock)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]) // FORK: profili posseduti
        .mockResolvedValueOnce(mockCredentials)
        .mockResolvedValueOnce(mockEvidence);

      const result = await service.getUserEvidence(123);

      expect(result).toEqual(mockEvidence);
    });

    it('should return empty array if user has no credentials', async () => {
      (global.strapi.entityService.findMany as jest.Mock).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]);

      const result = await service.getUserEvidence(123);

      expect(result).toEqual([]);
    });
  });
});
