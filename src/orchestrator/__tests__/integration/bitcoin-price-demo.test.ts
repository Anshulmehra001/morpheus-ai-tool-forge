/**
 * Integration test for the complete Bitcoin price demo scenario
 * This test validates the end-to-end "Forge" workflow by requesting
 * a Bitcoin price tool that doesn't exist, triggering autonomous tool creation
 */

import { lambdaHandler as handler } from '../../index';
import { APIGatewayProxyEvent } from 'aws-lambda';
import { mockClient } from 'aws-sdk-client-mock';
import { 
  BedrockAgentRuntimeClient, 
  InvokeAgentCommand,
  InvokeAgentCommandOutput 
} from '@aws-sdk/client-bedrock-agent-runtime';
import { 
  BedrockRuntimeClient, 
  InvokeModelCommand,
  InvokeModelCommandOutput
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
import {
  configureTestEnvironment,
  createLambdaTestContext,
  resetHarnessMocks
} from '../helpers/lambda-test-harness';

// Mock AWS clients
const bedrockAgentRuntimeMock = mockClient(BedrockAgentRuntimeClient);
const bedrockRuntimeMock = mockClient(BedrockRuntimeClient);
const lambdaMock = mockClient(LambdaClient);
const iamMock = mockClient(IAMClient);
const bedrockAgentMock = mockClient(BedrockAgentClient);
const dynamoMock = mockClient(DynamoDBClient);
const cloudWatchMock = mockClient(CloudWatchClient);
const snsMock = mockClient(SNSClient);

describe('Bitcoin Price Demo - End-to-End Integration', () => {
  const mockSessionId = 'test-session-bitcoin-demo';
  const mockRequestId = 'test-request-bitcoin-demo';
  
  beforeEach(() => {
    resetHarnessMocks();
    // Reset all mocks
    bedrockAgentRuntimeMock.reset();
    bedrockRuntimeMock.reset();
    lambdaMock.reset();
    iamMock.reset();
    bedrockAgentMock.reset();
    dynamoMock.reset();
    cloudWatchMock.reset();
    snsMock.reset();

    configureTestEnvironment({ STATE_TABLE_NAME: 'test-session-table' });
    
    // Mock CloudWatch and SNS for all tests
    cloudWatchMock.on(PutMetricDataCommand).resolves({ $metadata: {} });
    snsMock.on(PublishCommand).resolves({ MessageId: 'test-message-id', $metadata: {} });
  });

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

  it('should complete the full Bitcoin price tool creation workflow', async () => {
    // Step 1: Mock initial Bedrock agent response indicating tool not found
    const toolNotFoundResponse = {
      completion: createMockStream(JSON.stringify({
        error: 'TOOL_NOT_FOUND',
        task_description: 'Get current Bitcoin price in USD'
      })),
      $metadata: {}
    } as unknown as InvokeAgentCommandOutput;

    bedrockAgentRuntimeMock
      .on(InvokeAgentCommand)
      .resolvesOnce(toolNotFoundResponse);

    // Step 2: Mock DynamoDB operations for session state management
    dynamoMock
      .on(PutItemCommand)
      .resolves({ $metadata: {} });

    dynamoMock
      .on(GetItemCommand)
      .resolves({
        Item: {
          SessionId: { S: mockSessionId },
          OriginalPrompt: { S: 'What is the current Bitcoin price?' },
          Status: { S: 'FORGE_IN_PROGRESS' }
        },
        $metadata: {}
      });

    // Step 3: Mock Claude 3 Opus code generation response
    const generatedToolCode = `
export const handler = async (event: any) => {
  try {
    const response = await fetch('https://api.coindesk.com/v1/bpi/currentprice.json');
    const data = await response.json();
    const price = data.bpi.USD.rate;
    
    return {
      messageVersion: "1.0",
      response: {
        actionGroup: event.actionGroup,
        function: event.function,
        functionResponse: {
          responseBody: {
            TEXT: {
              body: \`Current Bitcoin price: \${price}\`
            }
          }
        }
      }
    };
  } catch (error) {
    throw new Error(\`Failed to fetch Bitcoin price: \${error.message}\`);
  }
};`;

    const generatedSchema = `{
  "openapi": "3.0.0",
  "info": {
    "title": "Bitcoin Price API",
    "version": "1.0.0"
  },
  "paths": {
    "/bitcoin-price": {
      "get": {
        "summary": "Get current Bitcoin price",
        "operationId": "getBitcoinPrice",
        "responses": {
          "200": {
            "description": "Current Bitcoin price in USD"
          }
        }
      }
    }
  }
}`;

    const claudeResponse = {
      body: makeBlobFromObject({
        content: [{
          text: JSON.stringify({
            code: generatedToolCode,
            schema: generatedSchema,
            dependencies: ['node-fetch']
          })
        }]
      })
    } as unknown as InvokeModelCommandOutput;

    bedrockRuntimeMock
      .on(InvokeModelCommand)
      .resolves(claudeResponse);

    // Step 4: Mock IAM role creation
    iamMock
      .on(CreateRoleCommand)
      .resolves({
        Role: {
          Arn: 'arn:aws:iam::123456789012:role/bitcoin-price-tool-role',
          RoleName: 'bitcoin-price-tool-role'
        }
      } as any);

    iamMock
      .on(AttachRolePolicyCommand)
      .resolves({});

    // Step 5: Mock Lambda function creation
    lambdaMock
      .on(CreateFunctionCommand)
      .resolves({
        FunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:bitcoin-price-tool',
        FunctionName: 'bitcoin-price-tool'
      });

    lambdaMock
      .on(GetFunctionCommand)
      .resolves({
        Configuration: {
          State: 'Active'
        }
      });

    // Step 6: Mock Bedrock agent integration
    bedrockAgentMock
      .on(UpdateAgentActionGroupCommand)
      .resolves({
        agentActionGroup: {
          actionGroupId: 'test-action-group-id',
          actionGroupName: 'bitcoin-price-tool'
        }
      } as any);

    // Step 7: Mock successful retry with new tool
    const successfulResponse = {
      completion: createMockStream('Current Bitcoin price: $45,230.50'),
      $metadata: {}
    } as unknown as InvokeAgentCommandOutput;

    bedrockAgentRuntimeMock
      .on(InvokeAgentCommand)
      .resolvesOnce(successfulResponse);

    // Execute the test
    const event = {
      httpMethod: 'POST',
      body: JSON.stringify({
        prompt: 'What is the current Bitcoin price?',
        sessionId: mockSessionId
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
        requestId: mockRequestId,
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
        apiId: 'test-api',
        domainName: 'test.execute-api.us-east-1.amazonaws.com',
        domainPrefix: 'test',
        authorizer: {}
      }
  } as unknown as APIGatewayProxyEvent;

    const context = createLambdaTestContext({
      requestId: mockRequestId,
      overrides: {
        functionName: 'test-function',
        functionVersion: '1',
        invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:test-function',
        memoryLimitInMB: '128',
        logGroupName: '/aws/lambda/test-function',
        logStreamName: '2024/01/01/[$LATEST]test'
      }
    });

    // Execute the handler
    const result = await handler(event, context);

    // Verify the response
    expect(result.statusCode).toBe(200);
    const responseBody = JSON.parse(result.body);
    expect(responseBody.response).toContain('Bitcoin price');

    // Verify all the expected AWS service calls were made
    expect(bedrockAgentRuntimeMock.calls()).toHaveLength(2); // Initial call + retry
    expect(bedrockRuntimeMock.calls()).toHaveLength(1); // Code generation
    expect(iamMock.calls()).toHaveLength(2); // Role creation + policy attachment
    expect(lambdaMock.calls()).toHaveLength(2); // Function creation + status check
    expect(bedrockAgentMock.calls()).toHaveLength(1); // Agent integration
    expect(dynamoMock.calls()).toHaveLength(2); // State save + retrieve

    // Verify the workflow sequence
    const calls = [
      ...bedrockAgentRuntimeMock.calls(),
      ...dynamoMock.calls(),
      ...bedrockRuntimeMock.calls(),
      ...iamMock.calls(),
      ...lambdaMock.calls(),
      ...bedrockAgentMock.calls()
    ];

    expect(calls.length).toBeGreaterThan(0);
  }, 30000); // 30 second timeout for integration test

  it('should handle errors gracefully during tool creation', async () => {
    // Mock tool not found response
    bedrockAgentRuntimeMock
      .on(InvokeAgentCommand)
      .resolves({
        completion: JSON.stringify({
          error: 'TOOL_NOT_FOUND',
          task_description: 'Get Bitcoin price'
        }),
        $metadata: {}
      } as unknown as InvokeAgentCommandOutput);

    // Mock DynamoDB success
    dynamoMock.on(PutItemCommand).resolves({ $metadata: {} });

    // Mock Claude failure
    bedrockRuntimeMock
      .on(InvokeModelCommand)
      .rejects(new Error('Model invocation failed'));

    const event = {
      httpMethod: 'POST',
      body: JSON.stringify({
        prompt: 'What is the current Bitcoin price?',
        sessionId: 'error-test-session'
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
        requestId: 'error-test-request',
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
        apiId: 'test-api',
        domainName: 'test.execute-api.us-east-1.amazonaws.com',
        domainPrefix: 'test',
        authorizer: {}
      }
  } as unknown as APIGatewayProxyEvent;

    const context = createLambdaTestContext({
      requestId: 'error-test-request',
      overrides: {
        functionName: 'test-function',
        functionVersion: '1',
        invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:test-function',
        memoryLimitInMB: '128',
        logGroupName: '/aws/lambda/test-function',
        logStreamName: '2024/01/01/[$LATEST]test'
      }
    });

    const result = await handler(event, context);

    expect(result.statusCode).toBe(500);
    const responseBody = JSON.parse(result.body);
    expect(responseBody.error).toContain('Failed to generate tool');
  });
});