import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

// Environment configuration interface
export interface MorpheusConfig {
  stateTableName: string;
  bedrockAgentId: string;
  bedrockAgentAliasId: string;
  bedrockModelIdForCodegen: string;
  awsRegion: string;
}

// Lambda handler types
export interface MorpheusEvent extends APIGatewayProxyEvent {
  body: string;
}

export interface MorpheusResponse extends APIGatewayProxyResult {
  statusCode: number;
  body: string;
  headers: {
    [header: string]: string | number | boolean;
  };
}

// User request interface
export interface UserRequest {
  prompt: string;
  sessionId?: string;
}

// Bedrock Agent response types
export interface BedrockAgentResponse {
  completion?: string;
  error?: {
    type: 'TOOL_NOT_FOUND';
    task_description: string;
  };
}

// Bedrock Agent invocation parameters
export interface AgentInvocationParams {
  prompt: string;
  sessionId: string;
  enableTrace?: boolean;
}

// Session state management
export interface SessionState {
  SessionId: string;
  OriginalPrompt: string;
  Status: 'PENDING' | 'FORGE_IN_PROGRESS' | 'COMPLETED';
  CreatedAt: number;
  TTL: number;
  ForgeSteps?: {
    codeGenerated: boolean;
    toolDeployed: boolean;
    agentIntegrated: boolean;
  };
}

// Tool generation interfaces
export interface GeneratedTool {
  code: string;
  schema: string;
  dependencies: string[];
}

export interface DeploymentResult {
  lambdaArn: string;
  roleArn: string;
  functionName: string;
}

// Error handling
export interface MorpheusError extends Error {
  code: string;
  statusCode: number;
  context?: Record<string, any>;
}

// Forge workflow context
export interface ForgeContext {
  sessionId: string;
  taskDescription: string;
  originalPrompt: string;
  steps: {
    codeGenerated: boolean;
    toolDeployed: boolean;
    agentIntegrated: boolean;
  };
}

// Agent integration interfaces
export interface ActionGroupDefinition {
  actionGroupName: string;
  description: string;
  actionGroupExecutor: {
    lambda: string; // Lambda ARN
  };
  apiSchema: {
    payload: string; // OpenAPI schema as string
  };
  actionGroupState: 'ENABLED' | 'DISABLED';
}

export interface AgentIntegrationResult {
  actionGroupId: string;
  actionGroupName: string;
  status: 'SUCCESS' | 'FAILED';
  error?: string;
}