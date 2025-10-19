/**
 * Integration test for multiple tool generation scenarios
 * Tests complex workflow interactions with multiple tools being created
 * in sequence and parallel scenarios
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
  InvokeAgentCommand,
  InvokeAgentCommandOutput 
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

// Helper to create async streaming responses expected by Bedrock Agent wrapper
async function* createMockStream(data: string) {
  yield { chunk: { bytes: new TextEncoder().encode(data) } };
}

// Helper to build a Uint8Array-like object compatible with Uint8ArrayBlobAdapter for tests
function makeBlobFromObject(obj: any): any {
  const text = JSON.stringify(obj);
  const bytes: any = new TextEncoder().encode(text);
  bytes.transformToString = async () => text;
  return bytes;
}

describe('Multiple Tool Generation - Complex Workflow Integration', () => {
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

  // Set environment variables
    process.env.BEDROCK_AGENT_ID = 'test-agent-id';
    process.env.BEDROCK_AGENT_ALIAS_ID = 'test-alias-id';
    process.env.CLAUDE_MODEL_ID = 'anthropic.claude-3-opus-20240229-v1:0';
    process.env.SESSION_TABLE_NAME = 'test-session-table';
    process.env.AWS_REGION = 'us-east-1';
    
    // Mock CloudWatch and SNS for all tests
    cloudWatchMock.on(PutMetricDataCommand).resolves({ $metadata: {} });
    snsMock.on(PublishCommand).resolves({ MessageId: 'test-message-id', $metadata: {} });

    // Mock service classes to avoid real AWS calls
    const { SessionManager } = jest.requireActual('../../services/session-manager');
    (SessionManager as unknown as jest.Mock).mockImplementation?.(() => ({
      saveSession: jest.fn().mockResolvedValue(undefined),
      getSession: jest.fn().mockResolvedValue({ SessionId: 'test', Status: 'PENDING' }),
      updateForgeStep: jest.fn().mockResolvedValue(undefined),
      markCompleted: jest.fn().mockResolvedValue(undefined),
      isForgeWorkflowComplete: jest.fn().mockResolvedValue(false),
      createForgeContext: jest.fn().mockResolvedValue({ steps: {} }),
      deleteSession: jest.fn().mockResolvedValue(undefined),
      getTableName: jest.fn().mockReturnValue('test-table')
    } as any));
    const { SecurityMonitor } = jest.requireActual('../../services/security-monitor');
    (SecurityMonitor as unknown as jest.Mock).mockImplementation?.(() => ({
      recordSecurityEvent: jest.fn().mockResolvedValue(undefined),
      recordPerformanceMetric: jest.fn().mockResolvedValue(undefined),
      recordResourceUsage: jest.fn().mockResolvedValue(undefined),
      dispose: jest.fn()
    } as any));
    const { RateLimiter } = jest.requireActual('../../services/rate-limiter');
    (RateLimiter as unknown as jest.Mock).mockImplementation?.(() => ({
      checkRateLimit: jest.fn().mockResolvedValue({ allowed: true }),
      recordOperation: jest.fn().mockResolvedValue(undefined),
      getRateLimitStats: jest.fn().mockResolvedValue({})
    } as any));
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should handle sequential tool creation for weather and stock price', async () => {
    // Helper to create async streaming responses expected by Bedrock Agent wrapper
    async function* createMockStream(data: string) {
      yield { chunk: { bytes: new TextEncoder().encode(data) } };
    }
    const sessionId = 'multi-tool-session-1';

    // Mock DynamoDB operations
    dynamoMock.on(PutItemCommand).resolves({ $metadata: {} });
    dynamoMock.on(GetItemCommand).resolves({
      Item: {
        SessionId: { S: sessionId },
        OriginalPrompt: { S: 'Get weather for NYC and AAPL stock price' },
        Status: { S: 'FORGE_IN_PROGRESS' }
      },
      $metadata: {}
    });

    // First request: Weather tool not found
    bedrockAgentRuntimeMock
      .on(InvokeAgentCommand)
      .resolvesOnce({
        completion: createMockStream(JSON.stringify({
          error: 'TOOL_NOT_FOUND',
          task_description: 'Get current weather for New York City'
        })),
        $metadata: {}
      });

    // Mock weather tool generation
    const weatherToolCode = `
export const handler = async (event: any) => {
  const { city } = event.parameters;
  const response = await fetch(\`https://api.openweathermap.org/data/2.5/weather?q=\${city}&appid=API_KEY\`);
  const data = await response.json();
  
  return {
    messageVersion: "1.0",
    response: {
      actionGroup: event.actionGroup,
      function: event.function,
      functionResponse: {
        responseBody: {
          TEXT: {
            body: \`Weather in \${city}: \${data.weather[0].description}, \${Math.round(data.main.temp - 273.15)}°C\`
          }
        }
      }
    }
  };
};`;

    bedrockRuntimeMock
      .on(InvokeModelCommand)
      .resolvesOnce({
        body: makeBlobFromObject({
          content: [{
            text: JSON.stringify({
              code: weatherToolCode,
              schema: '{"openapi": "3.0.0", "info": {"title": "Weather API", "version": "1.0.0"}}',
              dependencies: []
            })
          }]
        })
      } as any);

    // Mock infrastructure creation for weather tool
    iamMock.on(CreateRoleCommand).resolvesOnce({
      Role: {
        Arn: 'arn:aws:iam::123456789012:role/weather-tool-role',
        RoleName: 'weather-tool-role'
      }
    } as any);

    iamMock.on(AttachRolePolicyCommand).resolves({});

    lambdaMock.on(CreateFunctionCommand).resolvesOnce({
      FunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:weather-tool',
      FunctionName: 'weather-tool'
    });

    lambdaMock.on(GetFunctionCommand).resolves({
      Configuration: { State: 'Active' }
    });

    bedrockAgentMock.on(UpdateAgentActionGroupCommand).resolvesOnce({
      agentActionGroup: {
        actionGroupId: 'weather-action-group',
        actionGroupName: 'weather-tool'
      }
    } as any);

    // Second request: Stock tool not found (after weather tool is created)
    bedrockAgentRuntimeMock
      .on(InvokeAgentCommand)
      .resolvesOnce({
        completion: createMockStream(JSON.stringify({
          error: 'TOOL_NOT_FOUND',
          task_description: 'Get AAPL stock price'
        })),
        $metadata: {}
      });

    // Mock stock tool generation
    const stockToolCode = `
export const handler = async (event: any) => {
  const { symbol } = event.parameters;
  const response = await fetch(\`https://api.polygon.io/v2/aggs/ticker/\${symbol}/prev?apikey=API_KEY\`);
  const data = await response.json();
  
  return {
    messageVersion: "1.0",
    response: {
      actionGroup: event.actionGroup,
      function: event.function,
      functionResponse: {
        responseBody: {
          TEXT: {
            body: \`\${symbol} stock price: $\${data.results[0].c}\`
          }
        }
      }
    }
  };
};`;

    bedrockRuntimeMock
      .on(InvokeModelCommand)
      .resolvesOnce({
        body: makeBlobFromObject({
          content: [{
            text: JSON.stringify({
              code: stockToolCode,
              schema: '{"openapi": "3.0.0", "info": {"title": "Stock API", "version": "1.0.0"}}',
              dependencies: []
            })
          }]
        })
      } as any);

    // Mock infrastructure creation for stock tool
    iamMock.on(CreateRoleCommand).resolvesOnce({
      Role: {
        Arn: 'arn:aws:iam::123456789012:role/stock-tool-role',
        RoleName: 'stock-tool-role'
      }
    } as any);

    lambdaMock.on(CreateFunctionCommand).resolvesOnce({
      FunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:stock-tool',
      FunctionName: 'stock-tool'
    });

    bedrockAgentMock.on(UpdateAgentActionGroupCommand).resolvesOnce({
      agentActionGroup: {
        actionGroupId: 'stock-action-group',
        actionGroupName: 'stock-tool'
      }
    } as any);

    // Final successful response with both tools
    bedrockAgentRuntimeMock
      .on(InvokeAgentCommand)
      .resolvesOnce({
        completion: createMockStream('Weather in NYC: Clear sky, 22°C. AAPL stock price: $185.43'),
        $metadata: {}
      });

    // Execute first request (weather tool creation)
    const weatherEvent: APIGatewayProxyEvent = {
      httpMethod: 'POST',
      body: JSON.stringify({
        prompt: 'What is the weather in New York City?',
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
        requestId: 'weather-request',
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
    };

    const context: Context = {
      callbackWaitsForEmptyEventLoop: false,
      functionName: 'test-function',
      functionVersion: '1',
      invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:test-function',
      memoryLimitInMB: '128',
      awsRequestId: 'weather-request',
      logGroupName: '/aws/lambda/test-function',
      logStreamName: '2024/01/01/[$LATEST]test',
      getRemainingTimeInMillis: () => 30000,
      done: () => {},
      fail: () => {},
      succeed: () => {}
    };

    const weatherResult = await handler(weatherEvent, context);
    expect(weatherResult.statusCode).toBe(200);

    // Execute second request (stock tool creation)
    const stockEvent: APIGatewayProxyEvent = {
      ...weatherEvent,
      body: JSON.stringify({
        prompt: 'What is the AAPL stock price?',
        sessionId: sessionId + '-stock'
      }),
      requestContext: {
        ...weatherEvent.requestContext,
        requestId: 'stock-request',
        authorizer: {} as any
      }
    };

    const stockContext: Context = {
      ...context,
      awsRequestId: 'stock-request'
    };

    const stockResult = await handler(stockEvent, stockContext);
    expect(stockResult.statusCode).toBe(200);

    // Verify both tools were created
    expect(lambdaMock.calls()).toHaveLength(4); // 2 creates + 2 status checks
    expect(bedrockAgentMock.calls()).toHaveLength(2); // 2 integrations
    expect(bedrockRuntimeMock.calls()).toHaveLength(2); // 2 code generations
  }, 45000);

  it('should handle concurrent tool creation requests', async () => {
    // This test simulates multiple users requesting different tools simultaneously
    const sessions = ['concurrent-1', 'concurrent-2', 'concurrent-3'];
    
    // Mock responses for each concurrent request
    sessions.forEach((sessionId, index) => {
      bedrockAgentRuntimeMock
        .on(InvokeAgentCommand)
        .resolvesOnce({
          completion: createMockStream(JSON.stringify({
            error: 'TOOL_NOT_FOUND',
            task_description: `Tool ${index + 1} functionality`
          })),
          $metadata: {}
        } as any);

      dynamoMock.on(PutItemCommand).resolves({ $metadata: {} });
      dynamoMock.on(GetItemCommand).resolves({
        Item: {
          SessionId: { S: sessionId },
          OriginalPrompt: { S: `Request ${index + 1}` },
          Status: { S: 'FORGE_IN_PROGRESS' }
        },
        $metadata: {}
      });

      bedrockRuntimeMock
        .on(InvokeModelCommand)
        .resolves({
          body: makeBlobFromObject({
            content: [{
              text: JSON.stringify({
                code: `export const handler = async () => ({ result: "Tool ${index + 1}" });`,
                schema: `{"openapi": "3.0.0", "info": {"title": "Tool ${index + 1}", "version": "1.0.0"}}`,
                dependencies: []
              })
            }]
          })
        } as any);

      iamMock.on(CreateRoleCommand).resolves({
        Role: {
          Arn: `arn:aws:iam::123456789012:role/tool-${index + 1}-role`,
          RoleName: `tool-${index + 1}-role`
        }
      } as any);

      lambdaMock.on(CreateFunctionCommand).resolves({
        FunctionArn: `arn:aws:lambda:us-east-1:123456789012:function:tool-${index + 1}`,
        FunctionName: `tool-${index + 1}`
      });

      bedrockAgentMock.on(UpdateAgentActionGroupCommand).resolves({
        agentActionGroup: {
          actionGroupId: `action-group-${index + 1}`,
          actionGroupName: `tool-${index + 1}`
        }
      } as any);

      bedrockAgentRuntimeMock
        .on(InvokeAgentCommand)
        .resolves({
          completion: createMockStream(`Tool ${index + 1} response`),
          $metadata: {}
        } as any);
    });

    iamMock.on(AttachRolePolicyCommand).resolves({});
    lambdaMock.on(GetFunctionCommand).resolves({
      Configuration: { State: 'Active' }
    });

    // Create concurrent requests
    const requests = sessions.map((sessionId, index) => {
      const event: APIGatewayProxyEvent = {
        httpMethod: 'POST',
        body: JSON.stringify({
          prompt: `Execute tool ${index + 1} functionality`,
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
          requestId: `concurrent-request-${index + 1}`,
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
      };

      const context: Context = {
        callbackWaitsForEmptyEventLoop: false,
        functionName: 'test-function',
        functionVersion: '1',
        invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:test-function',
        memoryLimitInMB: '128',
        awsRequestId: `concurrent-request-${index + 1}`,
        logGroupName: '/aws/lambda/test-function',
        logStreamName: '2024/01/01/[$LATEST]test',
        getRemainingTimeInMillis: () => 30000,
        done: () => {},
        fail: () => {},
        succeed: () => {}
      };

      return handler(event, context);
    });

    // Execute all requests concurrently
    const results = await Promise.all(requests);

    // Verify all requests succeeded
    results.forEach((result, index) => {
      expect(result.statusCode).toBe(200);
      const responseBody = JSON.parse(result.body);
      expect(responseBody.response).toContain(`Tool ${index + 1}`);
    });

    // Verify infrastructure was created for all tools
    expect(lambdaMock.calls()).toHaveLength(6); // 3 creates + 3 status checks
    expect(bedrockAgentMock.calls()).toHaveLength(3); // 3 integrations
  }, 60000);

  it('should handle tool creation failure and recovery', async () => {
    const sessionId = 'failure-recovery-session';

    // Mock initial tool not found
    bedrockAgentRuntimeMock
      .on(InvokeAgentCommand)
      .resolvesOnce({
        completion: createMockStream(JSON.stringify({
          error: 'TOOL_NOT_FOUND',
          task_description: 'Complex calculation tool'
        })),
        $metadata: {}
      } as any);

    dynamoMock.on(PutItemCommand).resolves({ $metadata: {} });
    dynamoMock.on(GetItemCommand).resolves({
      Item: {
        SessionId: { S: sessionId },
        OriginalPrompt: { S: 'Perform complex calculation' },
        Status: { S: 'FORGE_IN_PROGRESS' }
      },
      $metadata: {}
    });

    // Mock code generation success
    bedrockRuntimeMock
      .on(InvokeModelCommand)
      .resolves({
        body: makeBlobFromObject({
          content: [{
            text: JSON.stringify({
              code: 'export const handler = async () => ({ result: "calculation" });',
              schema: '{"openapi": "3.0.0", "info": {"title": "Calc API", "version": "1.0.0"}}',
              dependencies: []
            })
          }]
        })
      } as any);

    // Mock IAM success
    iamMock.on(CreateRoleCommand).resolves({
      Role: {
        Arn: 'arn:aws:iam::123456789012:role/calc-tool-role',
        RoleName: 'calc-tool-role'
      }
    } as any);
    iamMock.on(AttachRolePolicyCommand).resolves({});

    // Mock Lambda deployment failure then success
    lambdaMock
      .on(CreateFunctionCommand)
      .rejectsOnce(new Error('Deployment failed'))
      .resolvesOnce({
        FunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:calc-tool',
        FunctionName: 'calc-tool'
      });

    lambdaMock.on(GetFunctionCommand).resolves({
      Configuration: { State: 'Active' }
    });

    bedrockAgentMock.on(UpdateAgentActionGroupCommand).resolves({
      agentActionGroup: {
        actionGroupId: 'calc-action-group',
        actionGroupName: 'calc-tool'
      }
    } as any);

    bedrockAgentRuntimeMock
      .on(InvokeAgentCommand)
      .resolves({
        completion: createMockStream('Calculation completed successfully'),
        $metadata: {}
      } as any);

    const event: APIGatewayProxyEvent = {
      httpMethod: 'POST',
      body: JSON.stringify({
        prompt: 'Perform a complex calculation',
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
        requestId: 'failure-recovery-request',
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
    };

    const context: Context = {
      callbackWaitsForEmptyEventLoop: false,
      functionName: 'test-function',
      functionVersion: '1',
      invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:test-function',
      memoryLimitInMB: '128',
      awsRequestId: 'failure-recovery-request',
      logGroupName: '/aws/lambda/test-function',
      logStreamName: '2024/01/01/[$LATEST]test',
      getRemainingTimeInMillis: () => 30000,
      done: () => {},
      fail: () => {},
      succeed: () => {}
    };

    const result = await handler(event, context);

    // Should eventually succeed after retry
    expect(result.statusCode).toBe(200);
    const responseBody = JSON.parse(result.body);
    expect(responseBody.response).toContain('Calculation completed');

    // Verify retry occurred
    expect(lambdaMock.calls()).toHaveLength(3); // 1 failed + 1 successful create + 1 status check
  }, 45000);
});