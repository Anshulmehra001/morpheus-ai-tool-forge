import { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from 'aws-lambda';
import { v4 as uuidv4 } from 'uuid';

import { BedrockAgentClient } from './clients/bedrock-agent-client';
import { SessionManager } from './services/session-manager';
import { ForgeOrchestrator } from './services/forge-orchestrator';
import { EnvironmentConfig } from './config/environment';
import { ErrorHandler } from './utils/error-handler';
import { PerformanceCache } from './services/performance-cache';
import { LambdaLayerManager } from './services/lambda-layer-manager';
import { InputValidator } from './services/input-validator';
import { RateLimiter } from './services/rate-limiter';
import { SecurityMonitor } from './services/security-monitor';
import { AWSClientFactory } from './clients/aws-clients';
import {
  MorpheusEvent,
  MorpheusResponse,
  UserRequest,
  BedrockAgentResponse,
  MorpheusError
} from './models/interfaces';

/**
 * Main Lambda handler for Morpheus Meta-Agent
 * Processes API Gateway events and manages dual workflow routing:
 * 1. Standard workflow: Direct agent invocation for existing capabilities
 * 2. Forge workflow: Autonomous tool creation when capabilities are missing
 */
// Initialize performance optimizations and security services on cold start
let performanceInitialized = false;
let securityServices: {
  rateLimiter: RateLimiter;
  securityMonitor: SecurityMonitor;
} | null = null;

const initializePerformanceOptimizations = async (): Promise<void> => {
  if (performanceInitialized) return;
  
  try {
    console.log('🚀 Initializing performance optimizations and security services...');
    
    // Initialize performance cache and preload common templates
    const cache = new PerformanceCache();
    
    // Initialize Lambda layer manager
    const layerManager = new LambdaLayerManager();
    // Note: Layer initialization is done lazily to avoid cold start delays
    
    // Initialize security services
  const awsClients = AWSClientFactory.getInstance();
    const config = EnvironmentConfig.getInstance().getConfig();
    
    securityServices = {
      rateLimiter: new RateLimiter(
  awsClients.getDynamoDBClient(),
  config.stateTableName,
        {
          maxRequestsPerMinute: parseInt(process.env.MAX_REQUESTS_PER_MINUTE || '10'),
          maxRequestsPerHour: parseInt(process.env.MAX_REQUESTS_PER_HOUR || '100'),
          maxRequestsPerDay: parseInt(process.env.MAX_REQUESTS_PER_DAY || '500'),
          maxToolGenerationsPerDay: parseInt(process.env.MAX_TOOL_GENERATIONS_PER_DAY || '20'),
          maxConcurrentForgeOperations: parseInt(process.env.MAX_CONCURRENT_FORGE_OPERATIONS || '3')
        }
      ),
      securityMonitor: new SecurityMonitor(
        awsClients.getCloudWatchClient(),
        awsClients.getSNSClient(),
        {
          cloudWatchNamespace: 'Morpheus/Security',
          snsTopicArn: process.env.SECURITY_ALERTS_SNS_TOPIC,
          alertThresholds: {
            suspiciousInputsPerHour: parseInt(process.env.SUSPICIOUS_INPUTS_THRESHOLD || '10'),
            rateLimitExceededPerHour: parseInt(process.env.RATE_LIMIT_THRESHOLD || '20'),
            dangerousCodeGeneratedPerDay: parseInt(process.env.DANGEROUS_CODE_THRESHOLD || '5'),
            systemErrorsPerMinute: parseInt(process.env.SYSTEM_ERRORS_THRESHOLD || '5')
          }
        }
      )
    };
    
    performanceInitialized = true;
    console.log('✅ Performance optimizations and security services initialized');
  } catch (error) {
    console.warn('⚠️ Performance optimization initialization failed:', error);
    // Continue execution even if performance optimizations fail
  }
};

export const lambdaHandler = async (
  event: APIGatewayProxyEvent,
  context: Context
): Promise<APIGatewayProxyResult> => {
  const startTime = Date.now();
  console.log(`🚀 Morpheus orchestrator invoked - Request ID: ${context.awsRequestId}`);
  console.log(`📥 Event: ${JSON.stringify(event, null, 2)}`);

  // Initialize performance optimizations on first invocation
  await initializePerformanceOptimizations();

  let sessionId: string | undefined;
  let clientIdentifier: string | undefined;
  
  try {
    // Initialize environment configuration
    const config = EnvironmentConfig.getInstance().getConfig();
    console.log(`⚙️ Configuration loaded - Agent ID: ${config.bedrockAgentId}`);

    // Extract client identifier for rate limiting
    clientIdentifier = extractClientIdentifier(event);

    // Parse and validate the incoming request with security checks
    const userRequest = await parseAndValidateUserRequest(event, clientIdentifier);
    sessionId = userRequest.sessionId || generateSessionId();
    
    console.log(`🎯 Processing request for session: ${sessionId}`);
    console.log(`💬 User prompt: ${userRequest.prompt.substring(0, 100)}${userRequest.prompt.length > 100 ? '...' : ''}`);

    // Initialize core services
    const sessionManager = new SessionManager();
    const bedrockClient = new BedrockAgentClient(
      config.bedrockAgentId,
      config.bedrockAgentAliasId
    );
    const forgeOrchestrator = new ForgeOrchestrator();

    // Save session state for tracking
    await sessionManager.saveSession(sessionId, userRequest.prompt);

    // Execute dual workflow routing
    const response = await executeDualWorkflow(
      userRequest,
      sessionId,
      bedrockClient,
      sessionManager,
      forgeOrchestrator
    );

    // Record successful operation metrics
    const duration = Date.now() - startTime;
    if (securityServices) {
      await securityServices.securityMonitor.recordPerformanceMetric('RequestProcessing', duration, true);
      await securityServices.rateLimiter.recordOperation(clientIdentifier || 'unknown', 'request');
    }

    console.log(`✅ Request completed successfully for session: ${sessionId} in ${duration}ms`);
    return createSuccessResponse(response);

  } catch (error) {
    console.error(`❌ Request failed for session: ${sessionId}`, error);
    
    // Record failed operation metrics
    const duration = Date.now() - startTime;
    if (securityServices) {
      await securityServices.securityMonitor.recordPerformanceMetric('RequestProcessing', duration, false);
      
      // Record security event for certain error types
      if (error instanceof Error) {
        await securityServices.securityMonitor.recordSecurityEvent({
          type: 'SYSTEM_ERROR',
          severity: 'MEDIUM',
          source: 'OrchestratorHandler',
          details: {
            error: error.message,
            duration,
            sessionId
          },
          sessionId,
          userIdentifier: clientIdentifier
        });
      }
    }
    
    // Handle errors gracefully with detailed logging
    const errorResponse = await handleRequestError(error, sessionId);
    return errorResponse;
  }
};

/**
 * Execute the dual workflow routing logic
 * Determines whether to use standard agent invocation or trigger Forge workflow
 */
async function executeDualWorkflow(
  userRequest: UserRequest,
  sessionId: string,
  bedrockClient: BedrockAgentClient,
  sessionManager: SessionManager,
  forgeOrchestrator: ForgeOrchestrator
): Promise<string> {
  
  // Step 1: Try standard agent invocation first
  console.log(`🤖 Step 1: Attempting standard agent invocation for session: ${sessionId}`);
  
  const agentResponse = await invokeBedrockAgent(
    bedrockClient,
    userRequest.prompt,
    sessionId
  );

  // Step 2: Check if agent completed the task successfully
  if (agentResponse.completion) {
    console.log(`✅ Standard workflow completed successfully for session: ${sessionId}`);
    await sessionManager.markCompleted(sessionId);
    return agentResponse.completion;
  }

  // Step 3: Handle TOOL_NOT_FOUND - trigger Forge workflow
  if (agentResponse.error?.type === 'TOOL_NOT_FOUND') {
    console.log(`🔧 TOOL_NOT_FOUND detected - triggering Forge workflow for session: ${sessionId}`);
    
    const taskDescription = agentResponse.error.task_description;
    console.log(`📋 Task requiring new tool: ${taskDescription}`);

    // Execute "The Forge" workflow to create the missing tool
    const forgeResult = await executeForgeWorkflow(
      forgeOrchestrator,
      sessionId,
      taskDescription
    );

    // Step 4: Retry original request with newly created tool
    console.log(`🔄 Retrying original request with new tool for session: ${sessionId}`);
    
    const retryResponse = await retryOriginalTask(
      bedrockClient,
      userRequest.prompt,
      sessionId,
      sessionManager
    );

    return retryResponse;
  }

  // If we get here, something unexpected happened
  throw ErrorHandler.createError(
    'Agent response was neither completion nor TOOL_NOT_FOUND error',
    'UNEXPECTED_AGENT_RESPONSE',
    500,
    { sessionId, agentResponse }
  );
}

/**
 * Invoke the Bedrock agent and handle the response
 */
async function invokeBedrockAgent(
  bedrockClient: BedrockAgentClient,
  prompt: string,
  sessionId: string
): Promise<BedrockAgentResponse> {
  
  try {
    const response = await bedrockClient.invokeAgent(prompt, sessionId, false);
    
    if (response.completion) {
      console.log(`📝 Agent returned completion (${response.completion.length} chars)`);
    } else if (response.error?.type === 'TOOL_NOT_FOUND') {
      console.log(`🔍 Agent identified missing capability: ${response.error.task_description}`);
    }
    
    return response;
    
  } catch (error) {
    console.error(`❌ Bedrock agent invocation failed:`, error);
    throw ErrorHandler.createError(
      `Failed to invoke Bedrock agent: ${error instanceof Error ? error.message : 'Unknown error'}`,
      'BEDROCK_INVOCATION_FAILED',
      500,
      { sessionId, prompt: prompt.substring(0, 100) }
    );
  }
}

/**
 * Execute "The Forge" workflow to create a new tool with security checks
 */
async function executeForgeWorkflow(
  forgeOrchestrator: ForgeOrchestrator,
  sessionId: string,
  taskDescription: string
): Promise<void> {
  
  try {
    console.log(`🔥 Starting "The Forge" workflow for session: ${sessionId}`);
    
    // Security validation of task description
    const taskValidation = InputValidator.validateTaskDescription(taskDescription);
    if (!taskValidation.isValid) {
      if (securityServices) {
        await securityServices.securityMonitor.recordSecurityEvent({
          type: 'SUSPICIOUS_INPUT',
          severity: 'HIGH',
          source: 'ForgeWorkflow',
          details: {
            taskDescription: taskDescription.substring(0, 200),
            errors: taskValidation.errors
          },
          sessionId
        });
      }
      
      throw new Error(`Invalid task description: ${taskValidation.errors.join(', ')}`);
    }

    // Rate limiting check for tool generation
    if (securityServices) {
      const clientId = sessionId; // Use session ID as client identifier for tool generation
      const rateLimitResult = await securityServices.rateLimiter.checkRateLimit(clientId, 'tool_generation');
      
      if (!rateLimitResult.allowed) {
        await securityServices.securityMonitor.recordSecurityEvent({
          type: 'RATE_LIMIT_EXCEEDED',
          severity: 'HIGH',
          source: 'ForgeWorkflow',
          details: {
            reason: rateLimitResult.reason,
            sessionId
          },
          sessionId
        });
        
        throw new Error(rateLimitResult.reason || 'Tool generation rate limit exceeded');
      }

      // Check concurrent forge operations
      const forgeRateLimit = await securityServices.rateLimiter.checkRateLimit(clientId, 'forge_operation');
      if (!forgeRateLimit.allowed) {
        throw new Error(forgeRateLimit.reason || 'Too many concurrent forge operations');
      }

      // Record forge operation start
      await securityServices.rateLimiter.recordOperation(clientId, 'forge_start');
    }
    
    // Check if Forge is ready before starting
    const isForgeReady = await forgeOrchestrator.isForgeReady();
    if (!isForgeReady) {
      throw new Error('Forge workflow is not ready - check system configuration');
    }
    
    // Execute the complete Forge workflow
    const integrationResult = await forgeOrchestrator.runForge(sessionId, taskValidation.sanitized);
    
    if (integrationResult.status === 'FAILED') {
      throw new Error(integrationResult.error || 'Forge workflow failed');
    }

    // Record successful tool generation
    if (securityServices) {
      const clientId = sessionId;
      await securityServices.rateLimiter.recordOperation(clientId, 'tool_generation');
      await securityServices.rateLimiter.recordOperation(clientId, 'forge_end');
      
      await securityServices.securityMonitor.recordSecurityEvent({
        type: 'SYSTEM_ERROR', // Using SYSTEM_ERROR type for positive events too
        severity: 'LOW',
        source: 'ForgeWorkflow',
        details: {
          message: 'Tool generation completed successfully',
          actionGroupName: integrationResult.actionGroupName,
          sessionId
        },
        sessionId
      });
    }
    
    console.log(`🎉 Forge workflow completed - New tool "${integrationResult.actionGroupName}" created`);
    
  } catch (error) {
    // Record forge operation end even on failure
    if (securityServices) {
      const clientId = sessionId;
      await securityServices.rateLimiter.recordOperation(clientId, 'forge_end');
    }
    
    console.error(`❌ Forge workflow failed for session ${sessionId}:`, error);
    throw ErrorHandler.createError(
      `Forge workflow failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
      'FORGE_WORKFLOW_FAILED',
      500,
      { sessionId, taskDescription }
    );
  }
}

/**
 * Retry the original task after new tool creation
 * Implements retry mechanism with exponential backoff
 */
async function retryOriginalTask(
  bedrockClient: BedrockAgentClient,
  originalPrompt: string,
  sessionId: string,
  sessionManager: SessionManager,
  maxRetries: number = 3
): Promise<string> {
  
  console.log(`🔄 Retrying original task for session: ${sessionId}`);
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(`🎯 Retry attempt ${attempt}/${maxRetries} for session: ${sessionId}`);
      
      // Add a small delay to allow agent configuration to propagate
      if (attempt > 1) {
        const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000); // Exponential backoff, max 5s
        console.log(`⏳ Waiting ${delay}ms before retry attempt ${attempt}`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
      
      const retryResponse = await bedrockClient.invokeAgent(
        originalPrompt,
        sessionId,
        false
      );
      
      if (retryResponse.completion) {
        console.log(`✅ Retry successful on attempt ${attempt} for session: ${sessionId}`);
        await sessionManager.markCompleted(sessionId);
        return retryResponse.completion;
      }
      
      if (retryResponse.error?.type === 'TOOL_NOT_FOUND') {
        console.log(`⚠️ Still getting TOOL_NOT_FOUND on attempt ${attempt} - tool may not be ready yet`);
        
        if (attempt === maxRetries) {
          throw new Error('New tool is not available after maximum retries - agent configuration may not have propagated');
        }
        continue; // Try again
      }
      
      // Unexpected response type
      throw new Error(`Unexpected response type on retry attempt ${attempt}`);
      
    } catch (error) {
      console.error(`❌ Retry attempt ${attempt} failed:`, error);
      
      if (attempt === maxRetries) {
        throw ErrorHandler.createError(
          `All retry attempts failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
          'RETRY_EXHAUSTED',
          500,
          { sessionId, originalPrompt: originalPrompt.substring(0, 100), attempts: maxRetries }
        );
      }
    }
  }
  
  // This should never be reached due to the throw in the loop
  throw new Error('Retry logic error - this should not happen');
}

/**
 * Extract client identifier for rate limiting and security monitoring
 */
function extractClientIdentifier(event: APIGatewayProxyEvent): string {
  // Try to get client IP from various headers (considering load balancers, proxies)
  const clientIP = 
    event.headers['X-Forwarded-For']?.split(',')[0]?.trim() ||
    event.headers['X-Real-IP'] ||
    event.headers['CF-Connecting-IP'] || // Cloudflare
    event.requestContext?.identity?.sourceIp ||
    'unknown';

  // Include user agent for additional fingerprinting
  const userAgent = event.headers['User-Agent'] || 'unknown';
  
  // Create a composite identifier
  return `${clientIP}:${userAgent.substring(0, 50)}`;
}

/**
 * Parse and validate the incoming API Gateway event with comprehensive security checks
 */
async function parseAndValidateUserRequest(event: APIGatewayProxyEvent, clientIdentifier: string): Promise<UserRequest> {
  try {
    // Handle different HTTP methods
    if (event.httpMethod !== 'POST') {
      throw new Error(`Unsupported HTTP method: ${event.httpMethod}. Only POST is supported.`);
    }
    
    // Rate limiting check
    if (securityServices) {
      const rateLimitResult = await securityServices.rateLimiter.checkRateLimit(clientIdentifier, 'request');
      if (!rateLimitResult.allowed) {
        await securityServices.securityMonitor.recordSecurityEvent({
          type: 'RATE_LIMIT_EXCEEDED',
          severity: 'MEDIUM',
          source: 'RequestValidator',
          details: {
            reason: rateLimitResult.reason,
            retryAfter: rateLimitResult.retryAfter,
            clientIdentifier
          },
          userIdentifier: clientIdentifier
        });
        
        throw ErrorHandler.createError(
          rateLimitResult.reason || 'Rate limit exceeded',
          'RATE_LIMIT_EXCEEDED',
          429,
          { retryAfter: rateLimitResult.retryAfter }
        );
      }
    }
    
    // Parse request body
    if (!event.body) {
      throw new Error('Request body is required');
    }
    
    let requestBody: any;
    try {
      requestBody = JSON.parse(event.body);
    } catch (parseError) {
      throw new Error('Request body must be valid JSON');
    }
    
    // Validate required fields
    if (!requestBody.prompt || typeof requestBody.prompt !== 'string') {
      throw new Error('Request must include a "prompt" field with a string value');
    }
    
    if (requestBody.prompt.trim().length === 0) {
      throw new Error('Prompt cannot be empty');
    }

    // Security validation of the prompt
    const validationResult = InputValidator.validateUserPrompt(requestBody.prompt.trim(), clientIdentifier);
    
    if (!validationResult.isValid) {
      // Record security event for suspicious input
      if (securityServices && validationResult.riskScore > 20) {
        await securityServices.securityMonitor.recordSecurityEvent({
          type: 'SUSPICIOUS_INPUT',
          severity: validationResult.riskScore > 50 ? 'HIGH' : 'MEDIUM',
          source: 'InputValidator',
          details: {
            prompt: requestBody.prompt.substring(0, 200), // Truncate for logging
            riskScore: validationResult.riskScore,
            errors: validationResult.errors
          },
          userIdentifier: clientIdentifier
        });
      }
      
      throw ErrorHandler.createError(
        `Invalid input: ${validationResult.errors.join(', ')}`,
        'INVALID_INPUT',
        400,
        { riskScore: validationResult.riskScore }
      );
    }
    
    // Validate optional session ID
    let sessionId: string | undefined;
    if (requestBody.sessionId) {
      if (typeof requestBody.sessionId !== 'string') {
        throw new Error('sessionId must be a string if provided');
      }
      const trimmedSessionId = requestBody.sessionId.trim();
      if (trimmedSessionId.length === 0) {
        sessionId = undefined; // Treat empty string as undefined
      } else {
        // Validate session ID format
        if (!InputValidator.validateSessionId(trimmedSessionId)) {
          throw new Error('Invalid session ID format');
        }
        sessionId = trimmedSessionId;
      }
    }
    
    const userRequest: UserRequest = {
      prompt: validationResult.sanitized, // Use sanitized input
      sessionId
    };
    
    console.log(`📋 Request parsed and validated successfully - Prompt length: ${userRequest.prompt.length}, Risk score: ${validationResult.riskScore}`);
    return userRequest;
    
  } catch (error) {
    console.error(`❌ Request parsing failed:`, error);
    throw ErrorHandler.createError(
      `Invalid request format: ${error instanceof Error ? error.message : 'Unknown error'}`,
      'INVALID_REQUEST_FORMAT',
      400,
      { httpMethod: event.httpMethod, hasBody: !!event.body }
    );
  }
}

/**
 * Generate a unique session ID
 */
function generateSessionId(): string {
  const sessionId = `morpheus-${uuidv4()}`;
  console.log(`🆔 Generated new session ID: ${sessionId}`);
  return sessionId;
}

/**
 * Create a successful API Gateway response
 */
function createSuccessResponse(responseText: string): APIGatewayProxyResult {
  const response: MorpheusResponse = {
    statusCode: 200,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*', // Enable CORS for web clients
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    },
    body: JSON.stringify({
      success: true,
      response: responseText,
      timestamp: new Date().toISOString()
    })
  };
  
  console.log(`📤 Success response created - Length: ${responseText.length} chars`);
  return response;
}

/**
 * Handle request errors and create appropriate error responses
 */
async function handleRequestError(
  error: unknown,
  sessionId?: string
): Promise<APIGatewayProxyResult> {
  
  let morpheusError: MorpheusError;
  
  // Convert unknown errors to MorpheusError format
  if (error && typeof error === 'object' && 'code' in error && 'statusCode' in error) {
    morpheusError = error as MorpheusError;
  } else if (error instanceof Error) {
    morpheusError = ErrorHandler.createError(
      error.message,
      'UNKNOWN_ERROR',
      500,
      { sessionId }
    );
  } else {
    morpheusError = ErrorHandler.createError(
      'An unexpected error occurred',
      'UNKNOWN_ERROR',
      500,
      { sessionId }
    );
  }
  
  // Log the error for monitoring
  console.error(`🚨 Request error - Code: ${morpheusError.code}, Status: ${morpheusError.statusCode}`, {
    message: morpheusError.message,
    context: morpheusError.context,
    stack: morpheusError.stack
  });
  
  // Create error response
  const errorResponse: APIGatewayProxyResult = {
    statusCode: morpheusError.statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    },
    body: JSON.stringify({
      success: false,
      error: {
        code: morpheusError.code,
        message: morpheusError.message,
        timestamp: new Date().toISOString()
      },
      // Include context in development/debug mode only
      ...(process.env.NODE_ENV === 'development' && {
        debug: {
          context: morpheusError.context,
          sessionId
        }
      })
    })
  };
  
  return errorResponse;
}

/**
 * Health check handler for monitoring
 * Can be invoked with GET /health
 */
export const healthCheck = async (): Promise<APIGatewayProxyResult> => {
  try {
    const config = EnvironmentConfig.getInstance().getConfig();
    
    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        status: 'healthy',
        service: 'morpheus-orchestrator',
        timestamp: new Date().toISOString(),
        version: process.env.npm_package_version || 'unknown',
        environment: {
          region: config.awsRegion,
          agentId: config.bedrockAgentId.substring(0, 8) + '...' // Partial ID for security
        }
      })
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        status: 'unhealthy',
        error: error instanceof Error ? error.message : 'Unknown error',
        timestamp: new Date().toISOString()
      })
    };
  }
};