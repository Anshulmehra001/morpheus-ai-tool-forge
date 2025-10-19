import { APIGatewayProxyEvent, Context } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import {
  BedrockAgentRuntimeClient,
  InvokeAgentCommand
} from '@aws-sdk/client-bedrock-agent-runtime';
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';

import {
  configureTestEnvironment,
  createLambdaTestContext,
  mockForgeOrchestrator,
  resetHarnessMocks
} from './helpers/lambda-test-harness';
import { lambdaHandler, healthCheck } from '../index';
import { EnvironmentConfig } from '../config/environment';

// Mock AWS SDK clients
const mockBedrockClient = mockClient(BedrockAgentRuntimeClient);
const mockDynamoClient = mockClient(DynamoDBDocumentClient);

describe('Morpheus Orchestrator Lambda Handler', () => {
  let mockContext: Context;

  beforeEach(() => {
    resetHarnessMocks();
    mockBedrockClient.reset();
    mockDynamoClient.reset();

    configureTestEnvironment();

    // Mock Lambda context
    mockContext = createLambdaTestContext({ requestId: 'test-request-id-123' });

    // Mock DynamoDB operations
    mockDynamoClient.on(PutCommand).resolves({});
    mockDynamoClient.on(GetCommand).resolves({
      Item: {
        SessionId: 'test-session-123',
        OriginalPrompt: 'Test prompt',
        Status: 'PENDING',
        CreatedAt: Date.now(),
        TTL: Math.floor(Date.now() / 1000) + 86400
      }
    });
    mockDynamoClient.on(UpdateCommand).resolves({});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Standard Workflow (Successful Agent Response)', () => {
    it('should handle successful agent completion without triggering Forge', async () => {
      // Arrange
      const event = createMockEvent({
        prompt: 'What is the weather like today?',
        sessionId: 'test-session-123'
      });

      const mockAgentResponse = 'The weather is sunny and 75°F today.';

      mockBedrockClient.on(InvokeAgentCommand).resolves({
        completion: createMockStreamingResponse(mockAgentResponse)
      });

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(200);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.success).toBe(true);
      expect(responseBody.response).toBe('The weather is sunny and 75°F today.');
      
      // Verify agent was called
      expect(mockBedrockClient.commandCalls(InvokeAgentCommand)).toHaveLength(1);
      
      // Verify Forge was not triggered
  expect(mockForgeOrchestrator.runForge).not.toHaveBeenCalled();
      
      // Verify session was saved and completed
      expect(mockDynamoClient.commandCalls(PutCommand)).toHaveLength(1);
      expect(mockDynamoClient.commandCalls(UpdateCommand)).toHaveLength(1);
    });

    it('should generate session ID when not provided', async () => {
      // Arrange
      const event = createMockEvent({
        prompt: 'Hello, can you help me?'
        // No sessionId provided
      });

      mockBedrockClient.on(InvokeAgentCommand).resolves({
        completion: createMockStreamingResponse('Hello! I can help you with various tasks.')
      });

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(200);
      
      // Verify a session was created (PutCommand called)
      expect(mockDynamoClient.commandCalls(PutCommand)).toHaveLength(1);
      
      const putCall = mockDynamoClient.commandCalls(PutCommand)[0];
      const sessionItem = putCall.args[0].input.Item;
      expect(sessionItem).toBeDefined();
      expect(sessionItem!.SessionId).toMatch(/^morpheus-[0-9a-f-]{36}$/);
    });
  });

  describe('Forge Workflow (TOOL_NOT_FOUND Response)', () => {
    it('should trigger Forge workflow when agent returns TOOL_NOT_FOUND', async () => {
      // Arrange
      const event = createMockEvent({
        prompt: 'Get the current Bitcoin price',
        sessionId: 'test-session-forge'
      });

      // First call returns TOOL_NOT_FOUND
      const toolNotFoundResponse = JSON.stringify({
        error: 'TOOL_NOT_FOUND',
        task_description: 'Get current Bitcoin price from public market data API'
      });

      // Second call (after Forge) returns success
      const successResponse = 'The current Bitcoin price is $45,230.50 USD.';

      mockBedrockClient
        .on(InvokeAgentCommand)
        .resolvesOnce({
          completion: createMockStreamingResponse(toolNotFoundResponse)
        })
        .resolvesOnce({
          completion: createMockStreamingResponse(successResponse)
        });

      // Mock successful Forge workflow
      mockForgeOrchestrator.runForge.mockResolvedValue({
        actionGroupId: 'test-action-group-123',
        actionGroupName: 'bitcoin-price-tool',
        status: 'SUCCESS'
      });

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(200);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.success).toBe(true);
      expect(responseBody.response).toBe('The current Bitcoin price is $45,230.50 USD.');
      
      // Verify Forge workflow was triggered
      expect(mockForgeOrchestrator.runForge).toHaveBeenCalledWith(
        'test-session-forge',
        'Get current Bitcoin price from public market data API'
      );
      
      // Verify agent was called twice (initial + retry)
      expect(mockBedrockClient.commandCalls(InvokeAgentCommand)).toHaveLength(2);
    });

    it('should handle Forge workflow failures gracefully', async () => {
      // Arrange
      const event = createMockEvent({
        prompt: 'Create a complex financial analysis tool',
        sessionId: 'test-session-forge-fail'
      });

      const toolNotFoundResponse = JSON.stringify({
        error: 'TOOL_NOT_FOUND',
        task_description: 'Complex financial analysis with real-time data'
      });

      mockBedrockClient.on(InvokeAgentCommand).resolves({
        completion: createMockStreamingResponse(toolNotFoundResponse)
      });

      // Mock Forge workflow failure
      mockForgeOrchestrator.runForge.mockRejectedValue(
        new Error('Code generation failed: Invalid task description')
      );

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(500);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.success).toBe(false);
      expect(responseBody.error.code).toBe('FORGE_WORKFLOW_FAILED');
      expect(responseBody.error.message).toContain('Code generation failed');
    });

    it('should retry original task with exponential backoff after Forge success', async () => {
      // Arrange
      const event = createMockEvent({
        prompt: 'Get weather data for New York',
        sessionId: 'test-session-retry'
      });

      const toolNotFoundResponse = JSON.stringify({
        error: 'TOOL_NOT_FOUND',
        task_description: 'Get weather data from weather API'
      });

      // Mock retry scenario: first retry still returns TOOL_NOT_FOUND, second succeeds
      mockBedrockClient
        .on(InvokeAgentCommand)
        .resolvesOnce({
          completion: createMockStreamingResponse(toolNotFoundResponse)
        })
        .resolvesOnce({
          completion: createMockStreamingResponse(toolNotFoundResponse)
        })
        .resolvesOnce({
          completion: createMockStreamingResponse('The weather in New York is cloudy, 68°F.')
        });

      mockForgeOrchestrator.runForge.mockResolvedValue({
        actionGroupId: 'weather-tool-123',
        actionGroupName: 'weather-api-tool',
        status: 'SUCCESS'
      });

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(200);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.success).toBe(true);
      expect(responseBody.response).toBe('The weather in New York is cloudy, 68°F.');
      
      // Verify multiple agent calls (initial + 2 retries)
      expect(mockBedrockClient.commandCalls(InvokeAgentCommand)).toHaveLength(3);
    });

    it('should fail after maximum retry attempts', async () => {
      // Arrange
      const event = createMockEvent({
        prompt: 'Get stock prices',
        sessionId: 'test-session-max-retry'
      });

      const toolNotFoundResponse = JSON.stringify({
        error: 'TOOL_NOT_FOUND',
        task_description: 'Get stock prices from financial API'
      });

      // Mock all retries returning TOOL_NOT_FOUND
      mockBedrockClient.on(InvokeAgentCommand).resolves({
        completion: createMockStreamingResponse(toolNotFoundResponse)
      });

      mockForgeOrchestrator.runForge.mockResolvedValue({
        actionGroupId: 'stock-tool-123',
        actionGroupName: 'stock-price-tool',
        status: 'SUCCESS'
      });

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(500);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.success).toBe(false);
      expect(responseBody.error.code).toBe('RETRY_EXHAUSTED');
      
      // Verify maximum retries were attempted (initial + 3 retries = 4 total)
      expect(mockBedrockClient.commandCalls(InvokeAgentCommand)).toHaveLength(4);
    });
  });

  describe('Error Handling', () => {
    it('should handle invalid request format', async () => {
      // Arrange
      const event = createMockEvent(null, 'invalid-json{');

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(400);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.success).toBe(false);
      expect(responseBody.error.code).toBe('INVALID_REQUEST_FORMAT');
      expect(responseBody.error.message).toContain('Request body must be valid JSON');
    });

    it('should handle missing prompt field', async () => {
      // Arrange
      const event = createMockEvent({
        sessionId: 'test-session'
        // Missing prompt field
      });

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(400);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.success).toBe(false);
      expect(responseBody.error.code).toBe('INVALID_REQUEST_FORMAT');
      expect(responseBody.error.message).toContain('Request must include a "prompt" field');
    });

    it('should handle empty prompt', async () => {
      // Arrange
      const event = createMockEvent({
        prompt: '   ', // Empty/whitespace prompt
        sessionId: 'test-session'
      });

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(400);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.success).toBe(false);
      expect(responseBody.error.code).toBe('INVALID_REQUEST_FORMAT');
      expect(responseBody.error.message).toContain('Prompt cannot be empty');
    });

    it('should handle unsupported HTTP methods', async () => {
      // Arrange
      const event = createMockEvent({ prompt: 'Test' });
      event.httpMethod = 'GET';

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(400);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.success).toBe(false);
      expect(responseBody.error.code).toBe('INVALID_REQUEST_FORMAT');
      expect(responseBody.error.message).toContain('Unsupported HTTP method: GET');
    });

    it('should handle Bedrock agent failures', async () => {
      // Arrange
      const event = createMockEvent({
        prompt: 'Test prompt',
        sessionId: 'test-session-bedrock-fail'
      });

      mockBedrockClient.on(InvokeAgentCommand).rejects(
        new Error('Bedrock service unavailable')
      );

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(500);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.success).toBe(false);
      expect(responseBody.error.code).toBe('BEDROCK_INVOCATION_FAILED');
      expect(responseBody.error.message).toContain('Bedrock service unavailable');
    });

    it('should handle DynamoDB failures', async () => {
      // Arrange
      const event = createMockEvent({
        prompt: 'Test prompt',
        sessionId: 'test-session-dynamo-fail'
      });

      mockDynamoClient.on(PutCommand).rejects(
        new Error('DynamoDB table not found')
      );

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.statusCode).toBe(500);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.success).toBe(false);
      expect(responseBody.error.message).toContain('DynamoDB table not found');
    });
  });

  describe('CORS and Response Headers', () => {
    it('should include proper CORS headers in success response', async () => {
      // Arrange
      const event = createMockEvent({
        prompt: 'Test CORS',
        sessionId: 'test-cors'
      });

      mockBedrockClient.on(InvokeAgentCommand).resolves({
        completion: createMockStreamingResponse('CORS test response')
      });

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.headers).toEqual({
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization'
      });
    });

    it('should include proper CORS headers in error response', async () => {
      // Arrange
      const event = createMockEvent({
        prompt: '' // Invalid empty prompt
      });

      // Act
      const result = await lambdaHandler(event, mockContext);

      // Assert
      expect(result.headers).toEqual({
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization'
      });
    });
  });

  describe('Health Check Handler', () => {
    it('should return healthy status with system information', async () => {
      // Act
      const result = await healthCheck();

      // Assert
      expect(result.statusCode).toBe(200);
      
      const responseBody = JSON.parse(result.body);
      expect(responseBody.status).toBe('healthy');
      expect(responseBody.service).toBe('morpheus-orchestrator');
      expect(responseBody.environment.region).toBe('us-east-1');
  const expectedMaskedAgentId = `${process.env.BEDROCK_AGENT_ID?.substring(0, 8)}...`;
  expect(responseBody.environment.agentId).toBe(expectedMaskedAgentId);
      expect(responseBody.timestamp).toBeDefined();
    });

    it('should handle health check failures', async () => {
      // Arrange - Clear environment to cause failure
      const originalEnv = process.env.BEDROCK_AGENT_ID;
      delete process.env.BEDROCK_AGENT_ID;

      // Reset the singleton instance to force re-initialization
  (EnvironmentConfig as unknown as { instance?: EnvironmentConfig }).instance = undefined;

      try {
        // Act
        const result = await healthCheck();

        // Assert
        expect(result.statusCode).toBe(500);
        
        const responseBody = JSON.parse(result.body);
        expect(responseBody.status).toBe('unhealthy');
        expect(responseBody.error).toBeDefined();
      } finally {
        // Restore environment
        if (originalEnv) {
          process.env.BEDROCK_AGENT_ID = originalEnv;
        }
        // Reset singleton again to restore normal state
        (EnvironmentConfig as unknown as { instance?: EnvironmentConfig }).instance = undefined;
      }
    });
  });
});

// Helper Functions

function createMockEvent(
  requestBody: any,
  rawBody?: string
): APIGatewayProxyEvent {
  return {
    httpMethod: 'POST',
    path: '/invoke',
    pathParameters: null,
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    headers: {
      'Content-Type': 'application/json'
    },
    multiValueHeaders: {},
    body: rawBody || (requestBody ? JSON.stringify(requestBody) : null),
    isBase64Encoded: false,
    requestContext: {
      accountId: '123456789012',
      apiId: 'test-api-id',
      protocol: 'HTTP/1.1',
      httpMethod: 'POST',
      path: '/invoke',
      stage: 'test',
      requestId: 'test-request-id',
      requestTime: '01/Jan/2024:00:00:00 +0000',
      requestTimeEpoch: 1704067200000,
      resourceId: 'test-resource-id',
      resourcePath: '/invoke',
      identity: {
        accessKey: null,
        accountId: null,
        apiKey: null,
        apiKeyId: null,
        caller: null,
        cognitoAuthenticationProvider: null,
        cognitoAuthenticationType: null,
        cognitoIdentityId: null,
        cognitoIdentityPoolId: null,
        principalOrgId: null,
        sourceIp: '127.0.0.1',
        user: null,
        userAgent: 'test-user-agent',
        userArn: null,
        clientCert: null
      },
      authorizer: null
    },
    resource: '/invoke',
    stageVariables: null
  };
}

function createMockStreamingResponse(content: string): AsyncIterable<any> {
  return {
    async *[Symbol.asyncIterator]() {
      // Split content into chunks to simulate streaming
      const chunkSize = 50;
      for (let i = 0; i < content.length; i += chunkSize) {
        const chunk = content.slice(i, i + chunkSize);
        yield {
          chunk: {
            bytes: new TextEncoder().encode(chunk)
          }
        };
      }
    }
  };
}