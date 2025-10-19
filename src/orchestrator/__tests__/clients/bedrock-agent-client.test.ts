import {
  BedrockAgentRuntimeClient,
  InvokeAgentCommand,
  InvokeAgentCommandOutput,
  ResponseStream
} from '@aws-sdk/client-bedrock-agent-runtime';
import { mockClient } from 'aws-sdk-client-mock';

import { BedrockAgentClient } from '../../clients/bedrock-agent-client';
import { BedrockAgentResponse } from '../../models/interfaces';
import { ErrorHandler } from '../../utils/error-handler';

// Mock the ErrorHandler
jest.mock('../../utils/error-handler', () => ({
  ErrorHandler: {
    createError: jest.fn(),
    handleError: jest.fn(),
    handleForgeError: jest.fn(),
    createErrorResponse: jest.fn()
  }
}));

// Create mock for BedrockAgentRuntimeClient
const mockBedrockAgentClient = mockClient(BedrockAgentRuntimeClient);

describe('BedrockAgentClient', () => {
  let bedrockAgentClient: BedrockAgentClient;
  let mockClient: BedrockAgentRuntimeClient;
  
  const testAgentId = 'test-agent-id';
  const testAgentAliasId = 'test-alias-id';
  const testSessionId = 'test-session-123';
  const testPrompt = 'Hello, can you help me with something?';

  beforeEach(() => {
    // Reset all mocks
    mockBedrockAgentClient.reset();
    jest.clearAllMocks();
    
    // Create a mock client instance
    mockClient = new BedrockAgentRuntimeClient({ region: 'us-east-1' });
    
    // Create BedrockAgentClient with mock client
    bedrockAgentClient = new BedrockAgentClient(
      testAgentId,
      testAgentAliasId,
      mockClient
    );
  });

  describe('constructor', () => {
    it('should initialize with provided agent configuration', () => {
      const agentInfo = bedrockAgentClient.getAgentInfo();
      
      expect(agentInfo.agentId).toBe(testAgentId);
      expect(agentInfo.agentAliasId).toBe(testAgentAliasId);
    });

    it('should create instance without providing client', () => {
      // Mock environment variables to avoid configuration errors
      const originalEnv = process.env;
      process.env = {
        ...originalEnv,
        STATE_TABLE_NAME: 'test-table',
        BEDROCK_AGENT_ID: 'test-agent',
        BEDROCK_AGENT_ALIAS_ID: 'test-alias',
        BEDROCK_MODEL_ID_FOR_CODEGEN: 'test-model',
        AWS_REGION: 'us-east-1'
      };

      try {
        const client = new BedrockAgentClient(testAgentId, testAgentAliasId);
        const agentInfo = client.getAgentInfo();
        
        expect(agentInfo.agentId).toBe(testAgentId);
        expect(agentInfo.agentAliasId).toBe(testAgentAliasId);
      } finally {
        process.env = originalEnv;
      }
    });
  });

  describe('invokeAgent', () => {
    it('should successfully invoke agent and return normal completion', async () => {
      const mockCompletion = 'Hello! I can help you with that task.';
      const mockStream = createMockStream(mockCompletion);
      
      mockBedrockAgentClient.on(InvokeAgentCommand).resolves({
        completion: mockStream
      } as InvokeAgentCommandOutput);

      const result = await bedrockAgentClient.invokeAgent(testPrompt, testSessionId);

      expect(result).toEqual({
        completion: mockCompletion
      });
      
      // Verify the command was called with correct parameters
      expect(mockBedrockAgentClient.commandCalls(InvokeAgentCommand)).toHaveLength(1);
      const call = mockBedrockAgentClient.commandCalls(InvokeAgentCommand)[0];
      expect(call.args[0].input).toEqual({
        agentId: testAgentId,
        agentAliasId: testAgentAliasId,
        sessionId: testSessionId,
        inputText: testPrompt,
        enableTrace: false
      });
    });

    it('should detect TOOL_NOT_FOUND JSON response and return error', async () => {
      const toolNotFoundResponse = JSON.stringify({
        error: 'TOOL_NOT_FOUND',
        task_description: 'Get current Bitcoin price'
      });
      
      const mockStream = createMockStream(toolNotFoundResponse);
      
      mockBedrockAgentClient.on(InvokeAgentCommand).resolves({
        completion: mockStream
      } as InvokeAgentCommandOutput);

      const result = await bedrockAgentClient.invokeAgent(testPrompt, testSessionId);

      expect(result).toEqual({
        error: {
          type: 'TOOL_NOT_FOUND',
          task_description: 'Get current Bitcoin price'
        }
      });
    });

    it('should handle malformed JSON as normal completion', async () => {
      const malformedJson = '{ "error": "TOOL_NOT_FOUND", "task_description": ';
      const mockStream = createMockStream(malformedJson);
      
      mockBedrockAgentClient.on(InvokeAgentCommand).resolves({
        completion: mockStream
      } as InvokeAgentCommandOutput);

      const result = await bedrockAgentClient.invokeAgent(testPrompt, testSessionId);

      expect(result).toEqual({
        completion: malformedJson
      });
    });

    it('should handle JSON response without TOOL_NOT_FOUND as normal completion', async () => {
      const normalJsonResponse = JSON.stringify({
        message: 'Task completed successfully',
        result: 'Here is your answer'
      });
      
      const mockStream = createMockStream(normalJsonResponse);
      
      mockBedrockAgentClient.on(InvokeAgentCommand).resolves({
        completion: mockStream
      } as InvokeAgentCommandOutput);

      const result = await bedrockAgentClient.invokeAgent(testPrompt, testSessionId);

      expect(result).toEqual({
        completion: normalJsonResponse
      });
    });

    it('should enable trace when requested', async () => {
      const mockCompletion = 'Response with trace enabled';
      const mockStream = createMockStream(mockCompletion);
      
      mockBedrockAgentClient.on(InvokeAgentCommand).resolves({
        completion: mockStream
      } as InvokeAgentCommandOutput);

      await bedrockAgentClient.invokeAgent(testPrompt, testSessionId, true);

      const call = mockBedrockAgentClient.commandCalls(InvokeAgentCommand)[0];
      expect(call.args[0].input.enableTrace).toBe(true);
    });

    it('should handle missing completion stream', async () => {
      mockBedrockAgentClient.on(InvokeAgentCommand).resolves({
        // No completion stream
      } as InvokeAgentCommandOutput);

      // Mock ErrorHandler to return a specific error
      const mockError = new Error('No completion stream received from Bedrock agent');
      (ErrorHandler.createError as jest.Mock).mockReturnValue(mockError);

      await expect(
        bedrockAgentClient.invokeAgent(testPrompt, testSessionId)
      ).rejects.toThrow('No completion stream received from Bedrock agent');
    });

    it('should handle AWS SDK errors', async () => {
      const awsError = new Error('AWS service error');
      mockBedrockAgentClient.on(InvokeAgentCommand).rejects(awsError);

      // Mock ErrorHandler static method
      const mockError = new Error('Morpheus error');
      (ErrorHandler.createError as jest.Mock).mockReturnValue(mockError);

      await expect(
        bedrockAgentClient.invokeAgent(testPrompt, testSessionId)
      ).rejects.toThrow('Morpheus error');
      
      // Verify ErrorHandler.createError was called with correct parameters
      expect(ErrorHandler.createError).toHaveBeenCalledWith(
        'Failed to invoke Bedrock agent: AWS service error',
        'BEDROCK_AGENT_INVOCATION_FAILED',
        500,
        expect.objectContaining({
          sessionId: testSessionId,
          agentId: testAgentId
        })
      );
    });

    it('should handle streaming errors', async () => {
      const mockStream = createErrorStream();
      
      mockBedrockAgentClient.on(InvokeAgentCommand).resolves({
        completion: mockStream
      } as InvokeAgentCommandOutput);

      // Mock ErrorHandler to return a specific error for streaming failures
      const mockError = new Error('Failed to process streaming response: Stream processing error');
      (ErrorHandler.createError as jest.Mock).mockReturnValue(mockError);

      await expect(
        bedrockAgentClient.invokeAgent(testPrompt, testSessionId)
      ).rejects.toThrow('Failed to process streaming response: Stream processing error');
    });

    it('should process multiple chunks in streaming response', async () => {
      const chunk1 = 'Hello, ';
      const chunk2 = 'I can help ';
      const chunk3 = 'you with that.';
      const expectedCompletion = chunk1 + chunk2 + chunk3;
      
      const mockStream = createMockStreamWithMultipleChunks([chunk1, chunk2, chunk3]);
      
      mockBedrockAgentClient.on(InvokeAgentCommand).resolves({
        completion: mockStream
      } as InvokeAgentCommandOutput);

      const result = await bedrockAgentClient.invokeAgent(testPrompt, testSessionId);

      expect(result).toEqual({
        completion: expectedCompletion
      });
    });

    it('should handle trace events in streaming response', async () => {
      const mockCompletion = 'Response with trace';
      const mockStream = createMockStreamWithTrace(mockCompletion);
      
      mockBedrockAgentClient.on(InvokeAgentCommand).resolves({
        completion: mockStream
      } as InvokeAgentCommandOutput);

      const result = await bedrockAgentClient.invokeAgent(testPrompt, testSessionId, true);

      expect(result).toEqual({
        completion: mockCompletion
      });
    });
  });

  describe('validateAgentConfiguration', () => {
    it('should return true for valid configuration', async () => {
      const mockCompletion = 'Configuration is valid';
      const mockStream = createMockStream(mockCompletion);
      
      mockBedrockAgentClient.on(InvokeAgentCommand).resolves({
        completion: mockStream
      } as InvokeAgentCommandOutput);

      const isValid = await bedrockAgentClient.validateAgentConfiguration();

      expect(isValid).toBe(true);
    });

    it('should return false for invalid configuration', async () => {
      mockBedrockAgentClient.on(InvokeAgentCommand).rejects(new Error('Invalid agent'));

      const isValid = await bedrockAgentClient.validateAgentConfiguration();

      expect(isValid).toBe(false);
    });
  });

  describe('getAgentInfo', () => {
    it('should return agent configuration details', () => {
      const agentInfo = bedrockAgentClient.getAgentInfo();

      expect(agentInfo).toEqual({
        agentId: testAgentId,
        agentAliasId: testAgentAliasId
      });
    });
  });
});

// Helper functions for creating mock streams
function createMockStream(completion: string): AsyncIterable<any> {
  return {
    async *[Symbol.asyncIterator]() {
      yield {
        chunk: {
          bytes: new TextEncoder().encode(completion)
        }
      };
    }
  };
}

function createMockStreamWithMultipleChunks(chunks: string[]): AsyncIterable<any> {
  return {
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) {
        yield {
          chunk: {
            bytes: new TextEncoder().encode(chunk)
          }
        };
      }
    }
  };
}

function createMockStreamWithTrace(completion: string): AsyncIterable<any> {
  return {
    async *[Symbol.asyncIterator]() {
      // First yield a trace event
      yield {
        trace: {
          orchestrationTrace: {
            invocationInput: {
              traceId: 'test-trace-123'
            }
          }
        }
      };
      
      // Then yield the completion
      yield {
        chunk: {
          bytes: new TextEncoder().encode(completion)
        }
      };
    }
  };
}

function createErrorStream(): AsyncIterable<any> {
  return {
    async *[Symbol.asyncIterator]() {
      throw new Error('Stream processing error');
    }
  };
}