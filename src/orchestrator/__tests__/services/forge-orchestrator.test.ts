import { ForgeOrchestrator } from '../../services/forge-orchestrator';
import { ToolGenerator } from '../../services/tool-generator';
import { InfrastructureManager } from '../../services/infrastructure-manager';
import { AgentIntegrator } from '../../services/agent-integrator';
import { SessionManager } from '../../services/session-manager';
import { ErrorHandler } from '../../utils/error-handler';
import {
  GeneratedTool,
  DeploymentResult,
  AgentIntegrationResult,
  ForgeContext,
  MorpheusError
} from '../../models/interfaces';

// Mock all dependencies
jest.mock('../../services/tool-generator');
jest.mock('../../services/infrastructure-manager');
jest.mock('../../services/agent-integrator');
jest.mock('../../services/session-manager');
jest.mock('../../utils/error-handler');
jest.mock('../../clients/aws-clients', () => ({
  AWSClientFactory: {
    getInstance: jest.fn(() => ({
      getLambdaClient: jest.fn(),
      getIAMClient: jest.fn(),
      getBedrockAgentClient: jest.fn(),
      getDynamoDBDocumentClient: jest.fn(),
      getConfig: jest.fn()
    }))
  }
}));

describe('ForgeOrchestrator', () => {
  let forgeOrchestrator: ForgeOrchestrator;
  let mockToolGenerator: jest.Mocked<ToolGenerator>;
  let mockInfrastructureManager: jest.Mocked<InfrastructureManager>;
  let mockAgentIntegrator: jest.Mocked<AgentIntegrator>;
  let mockSessionManager: jest.Mocked<SessionManager>;

  const mockSessionId = 'test-session-123';
  const mockTaskDescription = 'Get current Bitcoin price from CoinGecko API';

  const mockGeneratedTool: GeneratedTool = {
    code: 'export const handler = async (event) => { /* Bitcoin price code */ }',
    schema: '{"openapi": "3.0.0", "info": {"title": "Bitcoin Price Tool"}}',
    dependencies: ['axios', '@types/aws-lambda']
  };

  const mockDeploymentResult: DeploymentResult = {
    lambdaArn: 'arn:aws:lambda:us-east-1:123456789012:function:morpheus-tool-bitcoin-price-123456',
    roleArn: 'arn:aws:iam::123456789012:role/morpheus-bitcoin-price-execution-role',
    functionName: 'morpheus-tool-bitcoin-price-123456'
  };

  const mockIntegrationResult: AgentIntegrationResult = {
    actionGroupId: 'action-group-123',
    actionGroupName: 'morpheus-bitcoin-price-123456',
    status: 'SUCCESS'
  };

  const mockForgeContext: ForgeContext = {
    sessionId: mockSessionId,
    taskDescription: mockTaskDescription,
    originalPrompt: 'What is the current Bitcoin price?',
    steps: {
      codeGenerated: false,
      toolDeployed: false,
      agentIntegrated: false
    }
  };

  beforeEach(() => {
    jest.clearAllMocks();
    
    // Setup mocks
    mockToolGenerator = new ToolGenerator() as jest.Mocked<ToolGenerator>;
    mockInfrastructureManager = new InfrastructureManager({} as any, {} as any) as jest.Mocked<InfrastructureManager>;
    mockAgentIntegrator = new AgentIntegrator() as jest.Mocked<AgentIntegrator>;
    mockSessionManager = new SessionManager() as jest.Mocked<SessionManager>;

    // Mock constructor dependencies
    (ToolGenerator as jest.MockedClass<typeof ToolGenerator>).mockImplementation(() => mockToolGenerator);
    (InfrastructureManager as jest.MockedClass<typeof InfrastructureManager>).mockImplementation(() => mockInfrastructureManager);
    (AgentIntegrator as jest.MockedClass<typeof AgentIntegrator>).mockImplementation(() => mockAgentIntegrator);
    (SessionManager as jest.MockedClass<typeof SessionManager>).mockImplementation(() => mockSessionManager);

    // Mock ErrorHandler methods
    (ErrorHandler.validateResourceLifecycle as jest.Mock) = jest.fn().mockReturnValue({
      canCleanupInfrastructure: true,
      canCleanupAgent: true,
      requiresManualCleanup: true
    });
    (ErrorHandler.createResourceTags as jest.Mock) = jest.fn().mockReturnValue({
      'MorpheusGenerated': 'true',
      'SessionId': 'test-session',
      'CreatedBy': 'morpheus-meta-agent'
    });

    forgeOrchestrator = new ForgeOrchestrator();
  });

  describe('runForge - Success Path', () => {
    beforeEach(() => {
      // Setup successful mocks
      mockSessionManager.startForgeWorkflow.mockResolvedValue();
      mockSessionManager.createForgeContext.mockResolvedValue(mockForgeContext);
      mockSessionManager.updateForgeProgress.mockResolvedValue();
      mockSessionManager.markCompleted.mockResolvedValue();
      
      mockToolGenerator.generateTool.mockResolvedValue(mockGeneratedTool);
      mockInfrastructureManager.deployNewTool.mockResolvedValue(mockDeploymentResult);
      mockAgentIntegrator.addActionGroup.mockResolvedValue(mockIntegrationResult);
      mockAgentIntegrator.updateAgentConfiguration.mockResolvedValue();
    });

    it('should complete the full Forge workflow successfully', async () => {
      const result = await forgeOrchestrator.runForge(mockSessionId, mockTaskDescription);

      expect(result).toEqual(mockIntegrationResult);
      
      // Verify workflow initialization
      expect(mockSessionManager.startForgeWorkflow).toHaveBeenCalledWith(mockSessionId);
      expect(mockSessionManager.createForgeContext).toHaveBeenCalledWith(mockSessionId, mockTaskDescription);
      
      // Verify Step 1: Code Generation
      expect(mockToolGenerator.generateTool).toHaveBeenCalledWith(mockTaskDescription);
      expect(mockSessionManager.updateForgeProgress).toHaveBeenCalledWith(mockSessionId, 'codeGenerated');
      
      // Verify Step 2: Deployment
      expect(mockInfrastructureManager.deployNewTool).toHaveBeenCalledWith(
        mockGeneratedTool.code,
        mockGeneratedTool.dependencies,
        expect.stringContaining('bitcoin-price'),
        expect.stringContaining('Morpheus generated tool')
      );
      expect(mockSessionManager.updateForgeProgress).toHaveBeenCalledWith(mockSessionId, 'toolDeployed');
      
      // Verify Step 3: Integration
      expect(mockAgentIntegrator.addActionGroup).toHaveBeenCalledWith(
        mockDeploymentResult.lambdaArn,
        mockGeneratedTool.schema,
        expect.stringContaining('bitcoin-price')
      );
      expect(mockAgentIntegrator.updateAgentConfiguration).toHaveBeenCalled();
      expect(mockSessionManager.updateForgeProgress).toHaveBeenCalledWith(mockSessionId, 'agentIntegrated');
      
      // Verify completion
      expect(mockSessionManager.markCompleted).toHaveBeenCalledWith(mockSessionId);
    });

    it('should generate appropriate tool names from task descriptions', async () => {
      // Update the forge context to use the new task description
      const weatherForgeContext = {
        ...mockForgeContext,
        taskDescription: 'Get weather data for New York City!'
      };
      mockSessionManager.createForgeContext.mockResolvedValue(weatherForgeContext);

      await forgeOrchestrator.runForge(mockSessionId, 'Get weather data for New York City!');

      expect(mockInfrastructureManager.deployNewTool).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(Array),
        expect.stringMatching(/^get-weather-data-for-new-york--\d{6}$/),
        expect.any(String)
      );
    });

    it('should handle long task descriptions by truncating tool names', async () => {
      const longTaskDescription = 'This is a very long task description that should be truncated to fit AWS naming constraints and requirements';
      
      // Update the forge context to use the new task description
      const longForgeContext = {
        ...mockForgeContext,
        taskDescription: longTaskDescription
      };
      mockSessionManager.createForgeContext.mockResolvedValue(longForgeContext);
      
      await forgeOrchestrator.runForge(mockSessionId, longTaskDescription);

      expect(mockInfrastructureManager.deployNewTool).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(Array),
        expect.stringMatching(/^this-is-a-very-long-task-descr-\d{6}$/),
        expect.any(String)
      );
    });
  });

  describe('runForge - Error Scenarios', () => {
    beforeEach(() => {
      // Setup basic successful mocks
      mockSessionManager.startForgeWorkflow.mockResolvedValue();
      mockSessionManager.createForgeContext.mockResolvedValue(mockForgeContext);
    });

    it('should handle code generation failures', async () => {
      const codeGenError = new Error('Claude API is unavailable');
      mockToolGenerator.generateTool.mockRejectedValue(codeGenError);
      
      const mockMorpheusError = new Error('Code generation failed') as MorpheusError;
      mockMorpheusError.code = 'FORGE_CODE_GENERATION_FAILED';
      mockMorpheusError.statusCode = 500;
      
      (ErrorHandler.createError as jest.Mock).mockImplementation(() => {
        throw mockMorpheusError;
      });
      (ErrorHandler.handleForgeError as jest.Mock).mockResolvedValue(undefined);

      await expect(forgeOrchestrator.runForge(mockSessionId, mockTaskDescription))
        .rejects.toThrow('Code generation failed');

      expect(ErrorHandler.createError).toHaveBeenCalledWith(
        expect.stringContaining('Code generation failed'),
        'FORGE_CODE_GENERATION_FAILED',
        500,
        expect.objectContaining({
          sessionId: mockSessionId,
          taskDescription: mockTaskDescription,
          step: 'codeGeneration'
        })
      );
    });

    it('should handle deployment failures', async () => {
      mockToolGenerator.generateTool.mockResolvedValue(mockGeneratedTool);
      mockSessionManager.updateForgeProgress.mockResolvedValue();
      
      const deploymentError = new Error('IAM role creation failed');
      mockInfrastructureManager.deployNewTool.mockRejectedValue(deploymentError);
      
      const mockMorpheusError = new Error('Tool deployment failed') as MorpheusError;
      mockMorpheusError.code = 'FORGE_DEPLOYMENT_FAILED';
      mockMorpheusError.statusCode = 500;
      
      (ErrorHandler.createError as jest.Mock).mockImplementation(() => {
        throw mockMorpheusError;
      });
      (ErrorHandler.handleForgeError as jest.Mock).mockResolvedValue(undefined);

      await expect(forgeOrchestrator.runForge(mockSessionId, mockTaskDescription))
        .rejects.toThrow('Tool deployment failed');

      expect(ErrorHandler.createError).toHaveBeenCalledWith(
        expect.stringContaining('Tool deployment failed'),
        'FORGE_DEPLOYMENT_FAILED',
        500,
        expect.objectContaining({
          sessionId: mockSessionId,
          step: 'deployment'
        })
      );
    });

    it('should handle integration failures', async () => {
      mockToolGenerator.generateTool.mockResolvedValue(mockGeneratedTool);
      mockInfrastructureManager.deployNewTool.mockResolvedValue(mockDeploymentResult);
      mockSessionManager.updateForgeProgress.mockResolvedValue();
      
      const failedIntegrationResult: AgentIntegrationResult = {
        actionGroupId: '',
        actionGroupName: 'test-tool',
        status: 'FAILED',
        error: 'Agent not found'
      };
      
      mockAgentIntegrator.addActionGroup.mockResolvedValue(failedIntegrationResult);
      
      const mockMorpheusError = new Error('Agent integration failed') as MorpheusError;
      mockMorpheusError.code = 'FORGE_INTEGRATION_FAILED';
      mockMorpheusError.statusCode = 500;
      
      (ErrorHandler.createError as jest.Mock).mockImplementation(() => {
        throw mockMorpheusError;
      });
      (ErrorHandler.handleForgeError as jest.Mock).mockResolvedValue(undefined);

      await expect(forgeOrchestrator.runForge(mockSessionId, mockTaskDescription))
        .rejects.toThrow('Agent integration failed');

      expect(ErrorHandler.createError).toHaveBeenCalledWith(
        expect.stringContaining('Agent integration failed'),
        'FORGE_INTEGRATION_FAILED',
        500,
        expect.objectContaining({
          sessionId: mockSessionId,
          step: 'integration'
        })
      );
    });

    it('should handle session management failures', async () => {
      const sessionError = new Error('DynamoDB table not found');
      mockSessionManager.startForgeWorkflow.mockRejectedValue(sessionError);

      await expect(forgeOrchestrator.runForge(mockSessionId, mockTaskDescription))
        .rejects.toThrow(sessionError);

      expect(mockToolGenerator.generateTool).not.toHaveBeenCalled();
    });

    it('should handle cleanup errors gracefully', async () => {
      const codeGenError = new Error('Code generation failed');
      mockToolGenerator.generateTool.mockRejectedValue(codeGenError);
      
      // Mock cleanup error
      (ErrorHandler.handleForgeError as jest.Mock).mockRejectedValue(new Error('Cleanup failed'));
      
      const mockMorpheusError = new Error('Code generation failed') as MorpheusError;
      mockMorpheusError.code = 'FORGE_CODE_GENERATION_FAILED';
      mockMorpheusError.statusCode = 500;
      
      (ErrorHandler.createError as jest.Mock).mockImplementation(() => {
        throw mockMorpheusError;
      });

      // Should still throw the original error, not the cleanup error
      await expect(forgeOrchestrator.runForge(mockSessionId, mockTaskDescription))
        .rejects.toThrow('Code generation failed');
    });
  });

  describe('isForgeReady', () => {
    it('should return true when all dependencies are ready', async () => {
      mockSessionManager.getTableName.mockReturnValue('morpheus-state-table');

      const result = await forgeOrchestrator.isForgeReady();

      expect(result).toBe(true);
      expect(mockSessionManager.getTableName).toHaveBeenCalled();
    });

    it('should return false when session manager is not configured', async () => {
      mockSessionManager.getTableName.mockReturnValue('');

      const result = await forgeOrchestrator.isForgeReady();

      expect(result).toBe(false);
    });

    it('should return false when readiness check throws error', async () => {
      mockSessionManager.getTableName.mockImplementation(() => {
        throw new Error('Configuration error');
      });

      const result = await forgeOrchestrator.isForgeReady();

      expect(result).toBe(false);
    });
  });

  describe('getWorkflowStats', () => {
    it('should return workflow statistics for existing session', async () => {
      const mockSession = {
        SessionId: mockSessionId,
        OriginalPrompt: 'Test prompt',
        Status: 'FORGE_IN_PROGRESS' as const,
        CreatedAt: Date.now(),
        TTL: Date.now() + 86400,
        ForgeSteps: {
          codeGenerated: true,
          toolDeployed: true,
          agentIntegrated: false
        }
      };

      mockSessionManager.getSession.mockResolvedValue(mockSession);
      mockSessionManager.isForgeWorkflowComplete.mockResolvedValue(false);

      const result = await forgeOrchestrator.getWorkflowStats(mockSessionId);

      expect(result).toEqual({
        sessionId: mockSessionId,
        status: 'FORGE_IN_PROGRESS',
        steps: {
          codeGenerated: true,
          toolDeployed: true,
          agentIntegrated: false
        },
        isComplete: false
      });
    });

    it('should handle missing session', async () => {
      mockSessionManager.getSession.mockResolvedValue(null);

      await expect(forgeOrchestrator.getWorkflowStats(mockSessionId))
        .rejects.toThrow(`Session ${mockSessionId} not found`);
    });

    it('should handle session without ForgeSteps', async () => {
      const mockSession = {
        SessionId: mockSessionId,
        OriginalPrompt: 'Test prompt',
        Status: 'PENDING' as const,
        CreatedAt: Date.now(),
        TTL: Date.now() + 86400
      };

      mockSessionManager.getSession.mockResolvedValue(mockSession);
      mockSessionManager.isForgeWorkflowComplete.mockResolvedValue(false);

      const result = await forgeOrchestrator.getWorkflowStats(mockSessionId);

      expect(result.steps).toEqual({
        codeGenerated: false,
        toolDeployed: false,
        agentIntegrated: false
      });
    });
  });

  describe('Integration Test Scenarios', () => {
    it('should handle the complete Bitcoin price demo scenario', async () => {
      // Setup for Bitcoin price tool creation
      const bitcoinTaskDescription = 'Get current Bitcoin price from CoinGecko API';
      const bitcoinGeneratedTool: GeneratedTool = {
        code: `
          export const handler = async (event) => {
            const axios = require('axios');
            try {
              const response = await axios.get('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd');
              return {
                messageVersion: '1.0',
                response: {
                  actionGroup: event.actionGroup,
                  function: event.function,
                  functionResponse: {
                    responseBody: {
                      TEXT: {
                        body: JSON.stringify({
                          bitcoin_price_usd: response.data.bitcoin.usd,
                          timestamp: new Date().toISOString()
                        })
                      }
                    }
                  }
                }
              };
            } catch (error) {
              throw new Error('Failed to fetch Bitcoin price: ' + error.message);
            }
          };
        `,
        schema: JSON.stringify({
          openapi: '3.0.0',
          info: {
            title: 'Bitcoin Price Tool',
            version: '1.0.0'
          },
          paths: {
            '/bitcoin-price': {
              get: {
                summary: 'Get current Bitcoin price',
                responses: {
                  '200': {
                    description: 'Current Bitcoin price in USD'
                  }
                }
              }
            }
          }
        }),
        dependencies: ['axios']
      };

      // Setup mocks for Bitcoin scenario
      mockSessionManager.startForgeWorkflow.mockResolvedValue();
      mockSessionManager.createForgeContext.mockResolvedValue({
        ...mockForgeContext,
        taskDescription: bitcoinTaskDescription
      });
      mockSessionManager.updateForgeProgress.mockResolvedValue();
      mockSessionManager.markCompleted.mockResolvedValue();
      
      mockToolGenerator.generateTool.mockResolvedValue(bitcoinGeneratedTool);
      mockInfrastructureManager.deployNewTool.mockResolvedValue({
        ...mockDeploymentResult,
        functionName: 'morpheus-tool-bitcoin-price-123456'
      });
      mockAgentIntegrator.addActionGroup.mockResolvedValue({
        ...mockIntegrationResult,
        actionGroupName: 'morpheus-bitcoin-price-123456'
      });
      mockAgentIntegrator.updateAgentConfiguration.mockResolvedValue();

      const result = await forgeOrchestrator.runForge(mockSessionId, bitcoinTaskDescription);

      expect(result.status).toBe('SUCCESS');
      expect(result.actionGroupName).toContain('bitcoin-price');
      
      // Verify the tool was generated with Bitcoin-specific code
      expect(mockToolGenerator.generateTool).toHaveBeenCalledWith(bitcoinTaskDescription);
      
      // Verify deployment with correct parameters
      expect(mockInfrastructureManager.deployNewTool).toHaveBeenCalledWith(
        bitcoinGeneratedTool.code,
        ['axios'],
        expect.stringContaining('bitcoin-price'),
        expect.stringContaining('Bitcoin price')
      );
    });

    it('should handle multiple tool generation workflow', async () => {
      // Simulate creating multiple tools in sequence
      const tools = [
        'Get weather data for a city',
        'Calculate compound interest',
        'Convert currencies using exchange rates'
      ];

      for (let i = 0; i < tools.length; i++) {
        const sessionId = `session-${i}`;
        const taskDescription = tools[i];
        
        // Reset mocks for each iteration
        mockSessionManager.startForgeWorkflow.mockResolvedValue();
        mockSessionManager.createForgeContext.mockResolvedValue({
          sessionId,
          taskDescription,
          originalPrompt: `User wants to ${taskDescription}`,
          steps: { codeGenerated: false, toolDeployed: false, agentIntegrated: false }
        });
        mockSessionManager.updateForgeProgress.mockResolvedValue();
        mockSessionManager.markCompleted.mockResolvedValue();
        
        mockToolGenerator.generateTool.mockResolvedValue({
          ...mockGeneratedTool,
          code: `// Generated code for: ${taskDescription}`
        });
        mockInfrastructureManager.deployNewTool.mockResolvedValue({
          ...mockDeploymentResult,
          functionName: `morpheus-tool-${i}`
        });
        mockAgentIntegrator.addActionGroup.mockResolvedValue({
          ...mockIntegrationResult,
          actionGroupName: `morpheus-tool-${i}`
        });
        mockAgentIntegrator.updateAgentConfiguration.mockResolvedValue();

        const result = await forgeOrchestrator.runForge(sessionId, taskDescription);
        expect(result.status).toBe('SUCCESS');
      }

      // Verify all tools were processed
      expect(mockToolGenerator.generateTool).toHaveBeenCalledTimes(3);
      expect(mockInfrastructureManager.deployNewTool).toHaveBeenCalledTimes(3);
      expect(mockAgentIntegrator.addActionGroup).toHaveBeenCalledTimes(3);
    });

    it('should handle partial failure recovery scenarios', async () => {
      // Test scenario where deployment succeeds but integration fails
      mockSessionManager.startForgeWorkflow.mockResolvedValue();
      mockSessionManager.createForgeContext.mockResolvedValue(mockForgeContext);
      mockSessionManager.updateForgeProgress.mockResolvedValue();
      
      mockToolGenerator.generateTool.mockResolvedValue(mockGeneratedTool);
      mockInfrastructureManager.deployNewTool.mockResolvedValue(mockDeploymentResult);
      
      // Integration fails - return a failed result instead of rejecting
      const failedIntegrationResult: AgentIntegrationResult = {
        actionGroupId: '',
        actionGroupName: 'test-tool',
        status: 'FAILED',
        error: 'Bedrock agent not found'
      };
      
      mockAgentIntegrator.addActionGroup.mockResolvedValue(failedIntegrationResult);
      
      const mockMorpheusError = new Error('Agent integration failed') as MorpheusError;
      mockMorpheusError.code = 'FORGE_INTEGRATION_FAILED';
      mockMorpheusError.statusCode = 500;
      
      (ErrorHandler.createError as jest.Mock).mockImplementation(() => {
        throw mockMorpheusError;
      });
      (ErrorHandler.handleForgeError as jest.Mock).mockResolvedValue(undefined);

      await expect(forgeOrchestrator.runForge(mockSessionId, mockTaskDescription))
        .rejects.toThrow('Agent integration failed');

      // Verify that code generation and deployment succeeded
      expect(mockToolGenerator.generateTool).toHaveBeenCalled();
      expect(mockInfrastructureManager.deployNewTool).toHaveBeenCalled();
      expect(mockSessionManager.updateForgeProgress).toHaveBeenCalledWith(mockSessionId, 'codeGenerated');
      expect(mockSessionManager.updateForgeProgress).toHaveBeenCalledWith(mockSessionId, 'toolDeployed');
      
      // But integration failed
      expect(mockSessionManager.updateForgeProgress).not.toHaveBeenCalledWith(mockSessionId, 'agentIntegrated');
      expect(mockSessionManager.markCompleted).not.toHaveBeenCalled();
      
      // Cleanup should have been attempted
      expect(ErrorHandler.handleForgeError).toHaveBeenCalled();
    });
  });
});