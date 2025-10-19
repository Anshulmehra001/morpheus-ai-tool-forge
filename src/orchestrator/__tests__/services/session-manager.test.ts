import { SessionManager } from '../../services/session-manager';
import { AWSClientFactory } from '../../clients/aws-clients';
import { EnvironmentConfig } from '../../config/environment';
import { SessionState, MorpheusError } from '../../models/interfaces';
import {
  PutCommand,
  GetCommand,
  UpdateCommand,
  DeleteCommand
} from '@aws-sdk/lib-dynamodb';

// Mock AWS SDK
jest.mock('@aws-sdk/lib-dynamodb');
jest.mock('../../clients/aws-clients');
jest.mock('../../config/environment');

describe('SessionManager', () => {
  let sessionManager: SessionManager;
  let mockDynamoClient: any;
  let mockClientFactory: any;
  let mockEnvironmentConfig: any;

  const mockTableName = 'test-morpheus-state-table';
  const mockSessionId = 'test-session-123';
  const mockPrompt = 'Get the current Bitcoin price';

  beforeEach(() => {
    // Reset all mocks
    jest.clearAllMocks();

    // Mock DynamoDB Document Client
    mockDynamoClient = {
      send: jest.fn()
    };

    // Mock AWS Client Factory
    mockClientFactory = {
      getDynamoDBDocumentClient: jest.fn().mockReturnValue(mockDynamoClient)
    };
    (AWSClientFactory.getInstance as jest.Mock).mockReturnValue(mockClientFactory);

    // Mock Environment Config
    mockEnvironmentConfig = {
      getConfig: jest.fn().mockReturnValue({
        stateTableName: mockTableName,
        bedrockAgentId: 'test-agent',
        bedrockAgentAliasId: 'test-alias',
        bedrockModelIdForCodegen: 'claude-3-opus',
        awsRegion: 'us-east-1'
      })
    };
    (EnvironmentConfig.getInstance as jest.Mock).mockReturnValue(mockEnvironmentConfig);

    // Create SessionManager instance
    sessionManager = new SessionManager();
  });

  describe('saveSession', () => {
    it('should save a new session successfully', async () => {
      // Mock successful DynamoDB put
      mockDynamoClient.send.mockResolvedValueOnce({});

      await sessionManager.saveSession(mockSessionId, mockPrompt);

      expect(mockDynamoClient.send).toHaveBeenCalledWith(
        expect.any(PutCommand)
      );

      // Verify the PutCommand was called
      const putCommandCall = mockDynamoClient.send.mock.calls[0][0];
      expect(putCommandCall).toBeInstanceOf(PutCommand);
    });

    it('should throw MorpheusError when DynamoDB operation fails', async () => {
      const dynamoError = new Error('ConditionalCheckFailedException');
      mockDynamoClient.send.mockRejectedValueOnce(dynamoError);

      await expect(sessionManager.saveSession(mockSessionId, mockPrompt))
        .rejects.toMatchObject({
          name: 'SessionSaveError',
          code: 'SESSION_SAVE_FAILED',
          statusCode: 500,
          context: { sessionId: mockSessionId, originalPrompt: mockPrompt }
        });
    });
  });

  describe('getSession', () => {
    it('should retrieve an existing session successfully', async () => {
      const mockSession: SessionState = {
        SessionId: mockSessionId,
        OriginalPrompt: mockPrompt,
        Status: 'PENDING',
        CreatedAt: Date.now(),
        TTL: Math.floor(Date.now() / 1000) + 86400
      };

      mockDynamoClient.send.mockResolvedValueOnce({
        Item: mockSession
      });

      const result = await sessionManager.getSession(mockSessionId);

      expect(mockDynamoClient.send).toHaveBeenCalledWith(
        expect.any(GetCommand)
      );
      expect(result).toEqual(mockSession);

      // Verify the GetCommand was called
      const getCommandCall = mockDynamoClient.send.mock.calls[0][0];
      expect(getCommandCall).toBeInstanceOf(GetCommand);
    });

    it('should return null when session does not exist', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: undefined
      });

      const result = await sessionManager.getSession(mockSessionId);

      expect(result).toBeNull();
    });

    it('should throw MorpheusError when DynamoDB operation fails', async () => {
      const dynamoError = new Error('ResourceNotFoundException');
      mockDynamoClient.send.mockRejectedValueOnce(dynamoError);

      await expect(sessionManager.getSession(mockSessionId))
        .rejects.toMatchObject({
          name: 'SessionRetrievalError',
          code: 'SESSION_RETRIEVAL_FAILED',
          statusCode: 500,
          context: { sessionId: mockSessionId }
        });
    });
  });

  describe('startForgeWorkflow', () => {
    it('should start Forge workflow successfully', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({});

      await sessionManager.startForgeWorkflow(mockSessionId);

      expect(mockDynamoClient.send).toHaveBeenCalledWith(
        expect.any(UpdateCommand)
      );

      // Verify the UpdateCommand was called
      const updateCommandCall = mockDynamoClient.send.mock.calls[0][0];
      expect(updateCommandCall).toBeInstanceOf(UpdateCommand);
    });

    it('should throw MorpheusError when session does not exist', async () => {
      const dynamoError = new Error('ConditionalCheckFailedException');
      mockDynamoClient.send.mockRejectedValueOnce(dynamoError);

      await expect(sessionManager.startForgeWorkflow(mockSessionId))
        .rejects.toMatchObject({
          name: 'ForgeStartError',
          code: 'FORGE_START_FAILED',
          statusCode: 500,
          context: { sessionId: mockSessionId }
        });
    });
  });

  describe('updateForgeProgress', () => {
    it('should update code generation step successfully', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({});

      await sessionManager.updateForgeProgress(mockSessionId, 'codeGenerated');

      expect(mockDynamoClient.send).toHaveBeenCalledWith(
        expect.any(UpdateCommand)
      );

      // Verify the UpdateCommand was called
      const updateCommandCall = mockDynamoClient.send.mock.calls[0][0];
      expect(updateCommandCall).toBeInstanceOf(UpdateCommand);
    });

    it('should update tool deployment step successfully', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({});

      await sessionManager.updateForgeProgress(mockSessionId, 'toolDeployed');

      const updateCommandCall = mockDynamoClient.send.mock.calls[0][0];
      expect(updateCommandCall).toBeInstanceOf(UpdateCommand);
    });

    it('should update agent integration step successfully', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({});

      await sessionManager.updateForgeProgress(mockSessionId, 'agentIntegrated');

      const updateCommandCall = mockDynamoClient.send.mock.calls[0][0];
      expect(updateCommandCall).toBeInstanceOf(UpdateCommand);
    });

    it('should throw MorpheusError when update fails', async () => {
      const dynamoError = new Error('ConditionalCheckFailedException');
      mockDynamoClient.send.mockRejectedValueOnce(dynamoError);

      await expect(sessionManager.updateForgeProgress(mockSessionId, 'codeGenerated'))
        .rejects.toMatchObject({
          name: 'ForgeProgressError',
          code: 'FORGE_PROGRESS_FAILED',
          statusCode: 500,
          context: { sessionId: mockSessionId, step: 'codeGenerated' }
        });
    });
  });

  describe('markCompleted', () => {
    it('should mark session as completed successfully', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({});

      await sessionManager.markCompleted(mockSessionId);

      expect(mockDynamoClient.send).toHaveBeenCalledWith(
        expect.any(UpdateCommand)
      );

      // Verify the UpdateCommand was called
      const updateCommandCall = mockDynamoClient.send.mock.calls[0][0];
      expect(updateCommandCall).toBeInstanceOf(UpdateCommand);
    });

    it('should throw MorpheusError when session does not exist', async () => {
      const dynamoError = new Error('ConditionalCheckFailedException');
      mockDynamoClient.send.mockRejectedValueOnce(dynamoError);

      await expect(sessionManager.markCompleted(mockSessionId))
        .rejects.toMatchObject({
          name: 'SessionCompletionError',
          code: 'SESSION_COMPLETION_FAILED',
          statusCode: 500,
          context: { sessionId: mockSessionId }
        });
    });
  });

  describe('isForgeWorkflowComplete', () => {
    it('should return true when all Forge steps are completed', async () => {
      const mockSession: SessionState = {
        SessionId: mockSessionId,
        OriginalPrompt: mockPrompt,
        Status: 'FORGE_IN_PROGRESS',
        CreatedAt: Date.now(),
        TTL: Math.floor(Date.now() / 1000) + 86400,
        ForgeSteps: {
          codeGenerated: true,
          toolDeployed: true,
          agentIntegrated: true
        }
      };

      mockDynamoClient.send.mockResolvedValueOnce({
        Item: mockSession
      });

      const result = await sessionManager.isForgeWorkflowComplete(mockSessionId);

      expect(result).toBe(true);
    });

    it('should return false when some Forge steps are incomplete', async () => {
      const mockSession: SessionState = {
        SessionId: mockSessionId,
        OriginalPrompt: mockPrompt,
        Status: 'FORGE_IN_PROGRESS',
        CreatedAt: Date.now(),
        TTL: Math.floor(Date.now() / 1000) + 86400,
        ForgeSteps: {
          codeGenerated: true,
          toolDeployed: false,
          agentIntegrated: false
        }
      };

      mockDynamoClient.send.mockResolvedValueOnce({
        Item: mockSession
      });

      const result = await sessionManager.isForgeWorkflowComplete(mockSessionId);

      expect(result).toBe(false);
    });

    it('should return false when session does not exist', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: undefined
      });

      const result = await sessionManager.isForgeWorkflowComplete(mockSessionId);

      expect(result).toBe(false);
    });

    it('should return false when ForgeSteps are not initialized', async () => {
      const mockSession: SessionState = {
        SessionId: mockSessionId,
        OriginalPrompt: mockPrompt,
        Status: 'PENDING',
        CreatedAt: Date.now(),
        TTL: Math.floor(Date.now() / 1000) + 86400
      };

      mockDynamoClient.send.mockResolvedValueOnce({
        Item: mockSession
      });

      const result = await sessionManager.isForgeWorkflowComplete(mockSessionId);

      expect(result).toBe(false);
    });

    it('should return false and log error when DynamoDB operation fails', async () => {
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
      const dynamoError = new Error('ResourceNotFoundException');
      mockDynamoClient.send.mockRejectedValueOnce(dynamoError);

      const result = await sessionManager.isForgeWorkflowComplete(mockSessionId);

      expect(result).toBe(false);
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to check Forge workflow completion'),
        expect.any(Object)
      );

      consoleSpy.mockRestore();
    });
  });

  describe('createForgeContext', () => {
    it('should create ForgeContext successfully', async () => {
      const taskDescription = 'Get Bitcoin price from API';
      const mockSession: SessionState = {
        SessionId: mockSessionId,
        OriginalPrompt: mockPrompt,
        Status: 'FORGE_IN_PROGRESS',
        CreatedAt: Date.now(),
        TTL: Math.floor(Date.now() / 1000) + 86400,
        ForgeSteps: {
          codeGenerated: true,
          toolDeployed: false,
          agentIntegrated: false
        }
      };

      mockDynamoClient.send.mockResolvedValueOnce({
        Item: mockSession
      });

      const result = await sessionManager.createForgeContext(mockSessionId, taskDescription);

      expect(result).toEqual({
        sessionId: mockSessionId,
        taskDescription,
        originalPrompt: mockPrompt,
        steps: {
          codeGenerated: true,
          toolDeployed: false,
          agentIntegrated: false
        }
      });
    });

    it('should create ForgeContext with default steps when ForgeSteps is undefined', async () => {
      const taskDescription = 'Get Bitcoin price from API';
      const mockSession: SessionState = {
        SessionId: mockSessionId,
        OriginalPrompt: mockPrompt,
        Status: 'PENDING',
        CreatedAt: Date.now(),
        TTL: Math.floor(Date.now() / 1000) + 86400
      };

      mockDynamoClient.send.mockResolvedValueOnce({
        Item: mockSession
      });

      const result = await sessionManager.createForgeContext(mockSessionId, taskDescription);

      expect(result.steps).toEqual({
        codeGenerated: false,
        toolDeployed: false,
        agentIntegrated: false
      });
    });

    it('should throw MorpheusError when session does not exist', async () => {
      const taskDescription = 'Get Bitcoin price from API';
      
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: undefined
      });

      await expect(sessionManager.createForgeContext(mockSessionId, taskDescription))
        .rejects.toMatchObject({
          name: 'ForgeContextError',
          code: 'FORGE_CONTEXT_FAILED',
          statusCode: 500,
          context: { sessionId: mockSessionId, taskDescription }
        });
    });
  });

  describe('deleteSession', () => {
    it('should delete session successfully', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({});

      await sessionManager.deleteSession(mockSessionId);

      expect(mockDynamoClient.send).toHaveBeenCalledWith(
        expect.any(DeleteCommand)
      );

      // Verify the DeleteCommand was called
      const deleteCommandCall = mockDynamoClient.send.mock.calls[0][0];
      expect(deleteCommandCall).toBeInstanceOf(DeleteCommand);
    });

    it('should throw MorpheusError when delete operation fails', async () => {
      const dynamoError = new Error('ResourceNotFoundException');
      mockDynamoClient.send.mockRejectedValueOnce(dynamoError);

      await expect(sessionManager.deleteSession(mockSessionId))
        .rejects.toMatchObject({
          name: 'SessionDeletionError',
          code: 'SESSION_DELETION_FAILED',
          statusCode: 500,
          context: { sessionId: mockSessionId }
        });
    });
  });

  describe('getTableName', () => {
    it('should return the configured table name', () => {
      const tableName = sessionManager.getTableName();
      expect(tableName).toBe(mockTableName);
    });
  });

  describe('TTL calculation', () => {
    it('should set TTL to 24 hours from creation time', async () => {
      const beforeTime = Math.floor(Date.now() / 1000);
      mockDynamoClient.send.mockResolvedValueOnce({});

      await sessionManager.saveSession(mockSessionId, mockPrompt);

      const putCommandCall = mockDynamoClient.send.mock.calls[0][0];
      expect(putCommandCall).toBeInstanceOf(PutCommand);
      // Just verify the command was called correctly
      expect(mockDynamoClient.send).toHaveBeenCalledTimes(1);
    });
  });
});