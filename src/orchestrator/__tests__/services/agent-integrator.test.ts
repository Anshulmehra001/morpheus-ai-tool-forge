import { AgentIntegrator } from '../../services/agent-integrator';
import { AWSClientFactory } from '../../clients/aws-clients';
import { ErrorHandler } from '../../utils/error-handler';

// Mock the dependencies
jest.mock('../../clients/aws-clients');
jest.mock('../../utils/error-handler');

describe('AgentIntegrator', () => {
  let agentIntegrator: AgentIntegrator;
  let mockSend: jest.Mock;
  let mockClientFactory: any;

  const mockConfig = {
    stateTableName: 'test-table',
    bedrockAgentId: 'test-agent-id',
    bedrockAgentAliasId: 'test-alias-id',
    bedrockModelIdForCodegen: 'test-model',
    awsRegion: 'us-east-1'
  };

  const mockLambdaArn = 'arn:aws:lambda:us-east-1:123456789012:function:test-function';
  const mockSchema = JSON.stringify({
    openapi: '3.0.0',
    info: { title: 'Test API', version: '1.0.0' },
    paths: {
      '/test': {
        post: {
          summary: 'Test endpoint',
          responses: { '200': { description: 'Success' } }
        }
      }
    }
  });
  const mockToolName = 'test-tool';

  beforeEach(() => {
    jest.clearAllMocks();

    // Create mock send function
    mockSend = jest.fn();

    // Mock client factory
    mockClientFactory = {
      getInstance: jest.fn().mockReturnThis(),
      getBedrockAgentClient: jest.fn().mockReturnValue({ send: mockSend }),
      getConfig: jest.fn().mockReturnValue(mockConfig)
    };

    (AWSClientFactory.getInstance as jest.Mock).mockReturnValue(mockClientFactory);

    // Mock ErrorHandler
    jest.spyOn(ErrorHandler, 'handleError').mockImplementation(() => ({} as any));

    agentIntegrator = new AgentIntegrator();
  });

  describe('addActionGroup', () => {
    it('should successfully create a new action group', async () => {
      // Mock responses
      mockSend
        .mockResolvedValueOnce({ actionGroupSummaries: [] }) // List call
        .mockResolvedValueOnce({ // Create call
          agentActionGroup: {
            actionGroupId: 'test-id',
            actionGroupName: 'test-name'
          }
        });

      const result = await agentIntegrator.addActionGroup(mockLambdaArn, mockSchema, mockToolName);

      expect(result.status).toBe('SUCCESS');
      expect(result.actionGroupId).toBe('test-id');
      expect(mockSend).toHaveBeenCalledTimes(2);
    });

    it('should handle validation errors', async () => {
      const result = await agentIntegrator.addActionGroup('invalid-arn', mockSchema, mockToolName);

      expect(result.status).toBe('FAILED');
      expect(result.error).toContain('Invalid Lambda ARN provided');
      expect(ErrorHandler.handleError).toHaveBeenCalled();
    });

    it('should handle empty schema', async () => {
      const result = await agentIntegrator.addActionGroup(mockLambdaArn, '', mockToolName);

      expect(result.status).toBe('FAILED');
      expect(result.error).toContain('OpenAPI schema cannot be empty');
    });

    it('should handle invalid JSON schema', async () => {
      const result = await agentIntegrator.addActionGroup(mockLambdaArn, '{ invalid }', mockToolName);

      expect(result.status).toBe('FAILED');
      expect(result.error).toContain('Invalid OpenAPI schema');
    });

    it('should handle AWS service errors', async () => {
      mockSend.mockRejectedValue(new Error('AWS Error'));

      const result = await agentIntegrator.addActionGroup(mockLambdaArn, mockSchema, mockToolName);

      expect(result.status).toBe('FAILED');
      expect(result.error).toContain('AWS Error');
    });
  });

  describe('updateAgentConfiguration', () => {
    it('should successfully update agent configuration', async () => {
      mockSend.mockResolvedValue({
        agent: { agentId: mockConfig.bedrockAgentId }
      });

      await expect(agentIntegrator.updateAgentConfiguration()).resolves.not.toThrow();
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it('should handle agent not found', async () => {
      mockSend.mockResolvedValue({ agent: null });

      await expect(agentIntegrator.updateAgentConfiguration()).rejects.toThrow('Agent not found');
    });
  });

  describe('removeActionGroup', () => {
    it('should successfully remove action group', async () => {
      mockSend.mockResolvedValue({});

      await expect(agentIntegrator.removeActionGroup('test-id')).resolves.not.toThrow();
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it('should handle removal errors', async () => {
      mockSend.mockRejectedValue(new Error('Delete failed'));

      await expect(agentIntegrator.removeActionGroup('test-id')).rejects.toThrow('Delete failed');
    });
  });

  describe('listActionGroups', () => {
    it('should successfully list action groups', async () => {
      const mockGroups = [{ actionGroupId: 'id1', actionGroupName: 'name1' }];
      mockSend.mockResolvedValue({ actionGroupSummaries: mockGroups });

      const result = await agentIntegrator.listActionGroups();

      expect(result).toEqual(mockGroups);
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it('should handle empty list', async () => {
      mockSend.mockResolvedValue({ actionGroupSummaries: undefined });

      const result = await agentIntegrator.listActionGroups();

      expect(result).toEqual([]);
    });
  });
});