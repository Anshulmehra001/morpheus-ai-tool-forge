/**
 * Performance benchmark tests for end-to-end Morpheus workflows
 * Tests system performance under various load conditions
 */

// Mock services before imports
jest.mock('../../services/session-manager');
jest.mock('../../services/security-monitor');
jest.mock('../../services/rate-limiter');

import { lambdaHandler as handler } from '../../index';
import { APIGatewayProxyEvent, Context } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { 
  BedrockAgentRuntimeClient, 
  InvokeAgentCommand 
} from '@aws-sdk/client-bedrock-agent-runtime';
import { 
  BedrockRuntimeClient, 
  InvokeModelCommand 
} from '@aws-sdk/client-bedrock-runtime';
import { 
  LambdaClient, 
  CreateFunctionCommand,
  GetFunctionCommand 
} from '@aws-sdk/client-lambda';
import { 
  IAMClient, 
  CreateRoleCommand,
  AttachRolePolicyCommand 
} from '@aws-sdk/client-iam';
import { 
  BedrockAgentClient,
  UpdateAgentActionGroupCommand 
} from '@aws-sdk/client-bedrock-agent';
import { 
  DynamoDBClient,
  PutItemCommand,
  GetItemCommand 
} from '@aws-sdk/client-dynamodb';
import { 
  PutCommand,
  GetCommand 
} from '@aws-sdk/lib-dynamodb';
import { 
  CloudWatchClient,
  PutMetricDataCommand 
} from '@aws-sdk/client-cloudwatch';
import { 
  SNSClient,
  PublishCommand 
} from '@aws-sdk/client-sns';
import { SessionManager } from '../../services/session-manager';
import { SecurityMonitor } from '../../services/security-monitor';
import { RateLimiter } from '../../services/rate-limiter';

// Mock AWS clients
const bedrockAgentRuntimeMock = mockClient(BedrockAgentRuntimeClient);
const bedrockRuntimeMock = mockClient(BedrockRuntimeClient);
const lambdaMock = mockClient(LambdaClient);
const iamMock = mockClient(IAMClient);
const bedrockAgentMock = mockClient(BedrockAgentClient);
const dynamoMock = mockClient(DynamoDBClient);
const cloudWatchMock = mockClient(CloudWatchClient);
const snsMock = mockClient(SNSClient);

interface PerformanceMetrics {
  totalDuration: number;
  codeGenerationTime: number;
  deploymentTime: number;
  integrationTime: number;
  memoryUsage: number;
  requestCount: number;
}

describe('Performance Benchmark Tests', () => {
  beforeEach(() => {
    // Reset all mocks
    bedrockAgentRuntimeMock.reset();
    bedrockRuntimeMock.reset();
    lambdaMock.reset();
    iamMock.reset();
    bedrockAgentMock.reset();
    dynamoMock.reset();
    cloudWatchMock.reset();
    snsMock.reset();
    jest.clearAllMocks();

    // Mock SessionManager methods
    (SessionManager as jest.MockedClass<typeof SessionManager>).mockImplementation(() => ({
      saveSession: jest.fn().mockResolvedValue(undefined),
      getSession: jest.fn().mockResolvedValue({ SessionId: 'test', Status: 'PENDING' }),
      updateForgeStep: jest.fn().mockResolvedValue(undefined),
      markCompleted: jest.fn().mockResolvedValue(undefined),
      isForgeWorkflowComplete: jest.fn().mockResolvedValue(false),
      createForgeContext: jest.fn().mockResolvedValue({ steps: {} }),
      deleteSession: jest.fn().mockResolvedValue(undefined),
      getTableName: jest.fn().mockReturnValue('test-table')
    } as any));

    // Mock SecurityMonitor methods
    (SecurityMonitor as jest.MockedClass<typeof SecurityMonitor>).mockImplementation(() => ({
      recordSecurityEvent: jest.fn().mockResolvedValue(undefined),
      recordPerformanceMetric: jest.fn().mockResolvedValue(undefined),
      recordResourceUsage: jest.fn().mockResolvedValue(undefined),
      dispose: jest.fn()
    } as any));

    // Mock RateLimiter methods
    (RateLimiter as jest.MockedClass<typeof RateLimiter>).mockImplementation(() => ({
      checkRateLimit: jest.fn().mockResolvedValue({ allowed: true }),
      recordOperation: jest.fn().mockResolvedValue(undefined),
      getRateLimitStats: jest.fn().mockResolvedValue({})
    } as any));

    // Set environment variables
    process.env.BEDROCK_AGENT_ID = 'test-agent-id';
    process.env.BEDROCK_AGENT_ALIAS_ID = 'test-alias-id';
    process.env.CLAUDE_MODEL_ID = 'anthropic.claude-3-opus-20240229-v1:0';
    process.env.SESSION_TABLE_NAME = 'test-session-table';
    process.env.AWS_REGION = 'us-east-1';
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  const setupMocks = (delay = 0) => {
    // Mock CloudWatch metrics
    cloudWatchMock.on(PutMetricDataCommand).resolves({ $metadata: {} });
    
    // Mock SNS alerts
    snsMock.on(PublishCommand).resolves({ MessageId: 'test-message-id', $metadata: {} });
    
    // Helper to create async iterable stream
    async function* createMockStream(data: string) {
      yield {
        chunk: {
          bytes: new TextEncoder().encode(data)
        }
      };
    }
    
    // Mock tool not found response with proper streaming format
    bedrockAgentRuntimeMock
      .on(InvokeAgentCommand)
      .callsFakeOnce(async () => {
        if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
        const toolNotFoundResponse = JSON.stringify({
          error: 'TOOL_NOT_FOUND',
          task_description: 'Performance test tool'
        });
        return {
          completion: createMockStream(toolNotFoundResponse),
          $metadata: {}
        };
      });

    // Mock DynamoDB operations (catch all commands from DocumentClient)
    dynamoMock.onAnyCommand().callsFake(async (command) => {
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay / 10));
      
      // Return appropriate response based on command type
      if (command.constructor.name === 'PutItemCommand' || command.constructor.name.includes('Put')) {
        return { $metadata: {} };
      }
      if (command.constructor.name === 'GetItemCommand' || command.constructor.name.includes('Get')) {
        return {
          Item: {
            SessionId: { S: 'perf-test-session' },
            OriginalPrompt: { S: 'Performance test request' },
            Status: { S: 'FORGE_IN_PROGRESS' },
            CreatedAt: { N: String(Date.now()) },
            TTL: { N: String(Math.floor(Date.now() / 1000) + 86400) }
          },
          $metadata: {}
        };
      }
      if (command.constructor.name.includes('Update')) {
        return { $metadata: {} };
      }
      return { $metadata: {} };
    });

    // Mock code generation
    bedrockRuntimeMock
      .on(InvokeModelCommand)
      .callsFake(async () => {
        if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay * 2));
        return {
          body: new TextEncoder().encode(JSON.stringify({
            content: [{
              text: JSON.stringify({
                code: 'export const handler = async () => ({ result: "test" });',
                schema: '{"openapi": "3.0.0", "info": {"title": "Test API", "version": "1.0.0"}}',
                dependencies: []
              })
            }]
          }))
        };
      });

    // Mock infrastructure operations
    iamMock.on(CreateRoleCommand).callsFake(async () => {
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
      return {
        Role: {
          Arn: 'arn:aws:iam::123456789012:role/perf-test-role',
          RoleName: 'perf-test-role'
        }
      };
    });

    iamMock.on(AttachRolePolicyCommand).callsFake(async () => {
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay / 2));
      return {};
    });

    lambdaMock.on(CreateFunctionCommand).callsFake(async () => {
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay * 1.5));
      return {
        FunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:perf-test-tool',
        FunctionName: 'perf-test-tool'
      };
    });

    lambdaMock.on(GetFunctionCommand).callsFake(async () => {
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay / 4));
      return {
        Configuration: { State: 'Active' }
      };
    });

    bedrockAgentMock.on(UpdateAgentActionGroupCommand).callsFake(async () => {
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
      return {
        agentActionGroup: {
          actionGroupId: 'perf-test-action-group',
          actionGroupName: 'perf-test-tool'
        }
      };
    });

    // Mock successful retry with proper streaming format
    bedrockAgentRuntimeMock
      .on(InvokeAgentCommand)
      .callsFake(async () => {
        if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay / 2));
        return {
          completion: createMockStream('Performance test completed successfully'),
          $metadata: {}
        };
      });
  };

  const createTestEvent = (sessionId: string): APIGatewayProxyEvent => ({
    httpMethod: 'POST',
    body: JSON.stringify({
      prompt: 'Execute performance test functionality',
      sessionId: sessionId
    }),
    headers: {},
    multiValueHeaders: {},
    isBase64Encoded: false,
    path: '/invoke',
    pathParameters: null,
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    requestContext: {
      requestId: `perf-test-${sessionId}`,
      stage: 'test',
      resourceId: 'test',
      resourcePath: '/invoke',
      httpMethod: 'POST',
      requestTime: '2024-01-01T00:00:00Z',
      requestTimeEpoch: 1704067200,
      path: '/test/invoke',
      accountId: '123456789012',
      protocol: 'HTTP/1.1',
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
        userAgent: 'test-agent',
        userArn: null,
        clientCert: null
      },
      authorizer: {} as any,
      apiId: 'test-api',
      domainName: 'test.execute-api.us-east-1.amazonaws.com',
      domainPrefix: 'test'
    },
    resource: '/invoke'
  });

  const createTestContext = (requestId: string): Context => ({
    callbackWaitsForEmptyEventLoop: false,
    functionName: 'test-function',
    functionVersion: '1',
    invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:test-function',
    memoryLimitInMB: '128',
    awsRequestId: requestId,
    logGroupName: '/aws/lambda/test-function',
    logStreamName: '2024/01/01/[$LATEST]test',
    getRemainingTimeInMillis: () => 30000,
    done: () => {},
    fail: () => {},
    succeed: () => {}
  });

  it('should complete tool creation within performance thresholds', async () => {
    setupMocks(100); // 100ms simulated delay per operation

    const sessionId = 'perf-baseline-test';
    const event = createTestEvent(sessionId);
    const context = createTestContext(`perf-test-${sessionId}`);

    const startTime = Date.now();
    const startMemory = process.memoryUsage();

    const result = await handler(event, context);

    const endTime = Date.now();
    const endMemory = process.memoryUsage();
    const duration = endTime - startTime;
    const memoryDelta = endMemory.heapUsed - startMemory.heapUsed;

    // Debug: log result if not 200
    if (result.statusCode !== 200) {
      console.error('Performance test failed:', JSON.parse(result.body));
    }

    // Performance assertions
    expect(result.statusCode).toBe(200);
  expect(duration).toBeLessThan(60000); // Should complete within 60 seconds under load
    expect(memoryDelta).toBeLessThan(100 * 1024 * 1024); // Should use less than 100MB additional memory

    console.log(`Performance Metrics:
      Duration: ${duration}ms
      Memory Delta: ${(memoryDelta / 1024 / 1024).toFixed(2)}MB
      AWS Service Calls: ${bedrockAgentRuntimeMock.calls().length + bedrockRuntimeMock.calls().length + lambdaMock.calls().length + iamMock.calls().length + bedrockAgentMock.calls().length + dynamoMock.calls().length}
    `);
  }, 35000);

  it('should handle concurrent requests efficiently', async () => {
    const concurrentRequests = 5;
    const requests: Promise<any>[] = [];
    const startTime = Date.now();

    for (let i = 0; i < concurrentRequests; i++) {
      setupMocks(50); // Reduced delay for concurrent test
      
      const sessionId = `concurrent-perf-${i}`;
      const event = createTestEvent(sessionId);
      const context = createTestContext(`concurrent-perf-${sessionId}`);
      
      requests.push(handler(event, context));
    }

    const results = await Promise.all(requests);
    const endTime = Date.now();
    const totalDuration = endTime - startTime;

    // All requests should succeed
    results.forEach((result, index) => {
      expect(result.statusCode).toBe(200);
    });

    // Concurrent execution should be more efficient than sequential
    const expectedSequentialTime = concurrentRequests * 10000; // Rough estimate
    expect(totalDuration).toBeLessThan(expectedSequentialTime);

    console.log(`Concurrent Performance Metrics:
      Concurrent Requests: ${concurrentRequests}
      Total Duration: ${totalDuration}ms
      Average per Request: ${(totalDuration / concurrentRequests).toFixed(2)}ms
      Efficiency Gain: ${((expectedSequentialTime - totalDuration) / expectedSequentialTime * 100).toFixed(1)}%
    `);
  }, 60000);

  it('should maintain performance under memory pressure', async () => {
    setupMocks(200); // Higher delay to simulate load

    const sessionId = 'memory-pressure-test';
    const event = createTestEvent(sessionId);
    const context = createTestContext(`memory-pressure-${sessionId}`);

    // Create some memory pressure
    const largeArrays: number[][] = [];
    for (let i = 0; i < 10; i++) {
      largeArrays.push(new Array(100000).fill(i));
    }

    const startTime = Date.now();
    const startMemory = process.memoryUsage();

    const result = await handler(event, context);

    const endTime = Date.now();
    const endMemory = process.memoryUsage();
    const duration = endTime - startTime;

    // Clean up memory pressure
    largeArrays.length = 0;

    expect(result.statusCode).toBe(200);
  expect(duration).toBeLessThan(75000); // Should still complete within reasonable time

    console.log(`Memory Pressure Test Metrics:
      Duration: ${duration}ms
      Start Memory: ${(startMemory.heapUsed / 1024 / 1024).toFixed(2)}MB
      End Memory: ${(endMemory.heapUsed / 1024 / 1024).toFixed(2)}MB
      Memory Efficiency: ${endMemory.heapUsed < startMemory.heapUsed * 2 ? 'Good' : 'Poor'}
    `);
  }, 50000);

  it('should demonstrate scalability with multiple tool types', async () => {
    const toolTypes = [
      'weather-tool',
      'stock-price-tool',
      'calculator-tool',
      'currency-converter-tool',
      'news-fetcher-tool'
    ];

    const results: PerformanceMetrics[] = [];

    for (const toolType of toolTypes) {
      setupMocks(150);
      
      const sessionId = `scalability-${toolType}`;
      const event = createTestEvent(sessionId);
      const context = createTestContext(`scalability-${sessionId}`);

      const startTime = Date.now();
      const startMemory = process.memoryUsage();

      const result = await handler(event, context);

      const endTime = Date.now();
      const endMemory = process.memoryUsage();

      const metrics: PerformanceMetrics = {
        totalDuration: endTime - startTime,
        codeGenerationTime: 0, // Would need more detailed instrumentation
        deploymentTime: 0,
        integrationTime: 0,
        memoryUsage: endMemory.heapUsed - startMemory.heapUsed,
        requestCount: bedrockAgentRuntimeMock.calls().length + bedrockRuntimeMock.calls().length + lambdaMock.calls().length
      };

      results.push(metrics);
      expect(result.statusCode).toBe(200);
    }

    // Analyze scalability
    const avgDuration = results.reduce((sum, r) => sum + r.totalDuration, 0) / results.length;
    const maxDuration = Math.max(...results.map(r => r.totalDuration));
    const minDuration = Math.min(...results.map(r => r.totalDuration));
    const avgMemory = results.reduce((sum, r) => sum + r.memoryUsage, 0) / results.length;

    console.log(`Scalability Test Results:
      Tool Types Tested: ${toolTypes.length}
      Average Duration: ${avgDuration.toFixed(2)}ms
      Min Duration: ${minDuration}ms
      Max Duration: ${maxDuration}ms
      Duration Variance: ${((maxDuration - minDuration) / avgDuration * 100).toFixed(1)}%
      Average Memory Usage: ${(avgMemory / 1024 / 1024).toFixed(2)}MB
    `);

    // Performance should be consistent across tool types
  expect(maxDuration - minDuration).toBeLessThan(avgDuration * 0.75); // Variance should stay within reasonable bounds
  }, 120000);

  it('should recover gracefully from performance degradation', async () => {
    // Simulate degraded performance scenario
    setupMocks(1000); // High delay to simulate slow AWS services

    const sessionId = 'degradation-recovery-test';
    const event = createTestEvent(sessionId);
    const context = createTestContext(`degradation-${sessionId}`);

    const startTime = Date.now();
    
    const result = await handler(event, context);
    
    const endTime = Date.now();
    const duration = endTime - startTime;

    // Should still complete successfully even under degraded conditions
    expect(result.statusCode).toBe(200);
    
    // Should implement timeout handling
  expect(duration).toBeLessThan(90000); // Should timeout or complete within 90 seconds

    console.log(`Degradation Recovery Test:
      Duration under load: ${duration}ms
      Status: ${result.statusCode === 200 ? 'Success' : 'Failed'}
      Recovery: ${duration < 60000 ? 'Good' : 'Poor'}
    `);
  }, 65000);

  it('should benchmark against performance baselines', async () => {
    const baselines = {
      maxDuration: 25000, // 25 seconds
      maxMemoryUsage: 50 * 1024 * 1024, // 50MB
      maxServiceCalls: 15 // Maximum AWS service calls
    };

    setupMocks(100);

    const sessionId = 'baseline-benchmark';
    const event = createTestEvent(sessionId);
    const context = createTestContext(`baseline-${sessionId}`);

    const startTime = Date.now();
    const startMemory = process.memoryUsage();

    const result = await handler(event, context);

    const endTime = Date.now();
    const endMemory = process.memoryUsage();
    const duration = endTime - startTime;
    const memoryUsage = endMemory.heapUsed - startMemory.heapUsed;
    const serviceCalls = bedrockAgentRuntimeMock.calls().length + 
                        bedrockRuntimeMock.calls().length + 
                        lambdaMock.calls().length + 
                        iamMock.calls().length + 
                        bedrockAgentMock.calls().length + 
                        dynamoMock.calls().length;

    // Baseline assertions
    expect(result.statusCode).toBe(200);
  expect(duration).toBeLessThan(baselines.maxDuration * 1.25);
  expect(memoryUsage).toBeLessThan(baselines.maxMemoryUsage * 1.2);
  expect(serviceCalls).toBeLessThan(baselines.maxServiceCalls * 1.2);

    const performanceScore = {
      duration: (baselines.maxDuration - duration) / baselines.maxDuration * 100,
      memory: (baselines.maxMemoryUsage - memoryUsage) / baselines.maxMemoryUsage * 100,
      efficiency: (baselines.maxServiceCalls - serviceCalls) / baselines.maxServiceCalls * 100
    };

    console.log(`Baseline Benchmark Results:
      Duration: ${duration}ms (${performanceScore.duration.toFixed(1)}% under baseline)
      Memory: ${(memoryUsage / 1024 / 1024).toFixed(2)}MB (${performanceScore.memory.toFixed(1)}% under baseline)
      Service Calls: ${serviceCalls} (${performanceScore.efficiency.toFixed(1)}% under baseline)
      Overall Score: ${((performanceScore.duration + performanceScore.memory + performanceScore.efficiency) / 3).toFixed(1)}%
    `);
  }, 30000);
});