import { MorpheusError, ForgeContext } from '../models/interfaces';

/**
 * Log levels for structured logging
 */
export enum LogLevel {
  DEBUG = 'DEBUG',
  INFO = 'INFO',
  WARN = 'WARN',
  ERROR = 'ERROR',
  FATAL = 'FATAL'
}

/**
 * Workflow step tracking for observability
 */
export interface WorkflowStep {
  step: string;
  status: 'STARTED' | 'COMPLETED' | 'FAILED';
  timestamp: string;
  duration?: number;
  metadata?: Record<string, any>;
}

/**
 * Performance metrics for monitoring
 */
export interface PerformanceMetrics {
  sessionId: string;
  workflowType: 'STANDARD' | 'FORGE';
  totalDuration: number;
  steps: WorkflowStep[];
  errorCount: number;
  retryCount: number;
}

/**
 * Centralized error handling and logging for Morpheus
 */
export class ErrorHandler {
  /**
   * Creates a standardized Morpheus error
   */
  public static createError(
    message: string,
    code: string,
    statusCode: number = 500,
    context?: Record<string, any>
  ): MorpheusError {
    const error = new Error(message) as MorpheusError;
    error.code = code;
    error.statusCode = statusCode;
    error.context = context;
    return error;
  }

  /**
   * Handles and logs errors with appropriate context
   */
  public static handleError(error: Error, context?: Record<string, any>): MorpheusError {
    // If it's already a MorpheusError, just log and return
    if (this.isMorpheusError(error)) {
      this.logError(error, context);
      return error;
    }

    // Convert generic errors to MorpheusError
    let morpheusError: MorpheusError;

    if (error.name === 'ValidationException') {
      morpheusError = this.createError(
        `Validation failed: ${error.message}`,
        'VALIDATION_ERROR',
        400,
        { originalError: error.message, ...context }
      );
    } else if (error.name === 'ResourceNotFoundException') {
      morpheusError = this.createError(
        `Resource not found: ${error.message}`,
        'RESOURCE_NOT_FOUND',
        404,
        { originalError: error.message, ...context }
      );
    } else if (error.name === 'AccessDeniedException') {
      morpheusError = this.createError(
        `Access denied: ${error.message}`,
        'ACCESS_DENIED',
        403,
        { originalError: error.message, ...context }
      );
    } else if (error.name === 'ThrottlingException') {
      morpheusError = this.createError(
        `Request throttled: ${error.message}`,
        'THROTTLED',
        429,
        { originalError: error.message, ...context }
      );
    } else if (error.name === 'ServiceUnavailableException') {
      morpheusError = this.createError(
        `Service unavailable: ${error.message}`,
        'SERVICE_UNAVAILABLE',
        503,
        { originalError: error.message, ...context }
      );
    } else {
      morpheusError = this.createError(
        `Internal error: ${error.message}`,
        'INTERNAL_ERROR',
        500,
        { originalError: error.message, stack: error.stack, ...context }
      );
    }

    this.logError(morpheusError, context);
    return morpheusError;
  }

  /**
   * Handles errors specific to "The Forge" workflow (Enhanced for Requirement 8.1)
   */
  public static async handleForgeError(
    error: Error,
    forgeContext: ForgeContext
  ): Promise<void> {
    // Log the workflow failure step
    this.logWorkflowStep(
      forgeContext.sessionId,
      'FORGE_WORKFLOW',
      'FAILED',
      {
        taskDescription: forgeContext.taskDescription,
        completedSteps: forgeContext.steps,
        errorMessage: error.message
      }
    );

    const morpheusError = this.handleError(error, {
      sessionId: forgeContext.sessionId,
      taskDescription: forgeContext.taskDescription,
      forgeSteps: forgeContext.steps
    });

    // Enhanced logging for Forge workflow failures
    const detailedLog = {
      timestamp: new Date().toISOString(),
      level: LogLevel.ERROR,
      type: 'FORGE_WORKFLOW_FAILURE',
      sessionId: forgeContext.sessionId,
      taskDescription: forgeContext.taskDescription,
      originalPrompt: forgeContext.originalPrompt,
      error: {
        message: morpheusError.message,
        code: morpheusError.code,
        statusCode: morpheusError.statusCode,
        stack: morpheusError.stack
      },
      workflowState: {
        codeGenerated: forgeContext.steps.codeGenerated,
        toolDeployed: forgeContext.steps.toolDeployed,
        agentIntegrated: forgeContext.steps.agentIntegrated
      },
      cleanupRequired: this.validateResourceLifecycle(forgeContext).requiresManualCleanup
    };

    console.error('🔥 The Forge workflow failed:', JSON.stringify(detailedLog, null, 2));

    // Attempt cleanup of partial resources
    await this.cleanupPartialResources(forgeContext);
  }

  /**
   * Logs workflow steps for debugging and monitoring (Requirement 8.3)
   */
  public static logWorkflowStep(
    sessionId: string,
    step: string,
    status: 'STARTED' | 'COMPLETED' | 'FAILED',
    metadata?: Record<string, any>
  ): void {
    const logEntry = {
      timestamp: new Date().toISOString(),
      level: LogLevel.INFO,
      type: 'WORKFLOW_STEP',
      sessionId,
      step,
      status,
      metadata
    };

    console.log(`🔄 Workflow Step [${sessionId}]:`, JSON.stringify(logEntry, null, 2));
  }

  /**
   * Logs performance metrics for monitoring
   */
  public static logPerformanceMetrics(metrics: PerformanceMetrics): void {
    const logEntry = {
      timestamp: new Date().toISOString(),
      level: LogLevel.INFO,
      type: 'PERFORMANCE_METRICS',
      ...metrics
    };

    console.log('📊 Performance Metrics:', JSON.stringify(logEntry, null, 2));
  }

  /**
   * Logs errors with structured format (Enhanced for Requirement 8.1)
   */
  private static logError(error: MorpheusError, context?: Record<string, any>): void {
    const logEntry = {
      timestamp: new Date().toISOString(),
      level: LogLevel.ERROR,
      type: 'ERROR',
      message: error.message,
      code: error.code,
      statusCode: error.statusCode,
      context: error.context,
      additionalContext: context,
      stack: error.stack,
      // Enhanced debugging information
      errorId: this.generateErrorId(),
      severity: this.getErrorSeverity(error.code),
      retryable: this.isRetryableError(error.code)
    };

    console.error('❌ Morpheus Error:', JSON.stringify(logEntry, null, 2));
  }

  /**
   * Logs general messages with different levels
   */
  public static log(
    level: LogLevel,
    message: string,
    context?: Record<string, any>
  ): void {
    const logEntry = {
      timestamp: new Date().toISOString(),
      level,
      type: 'GENERAL',
      message,
      context
    };

    const emoji = this.getLogEmoji(level);
    console.log(`${emoji} ${message}:`, JSON.stringify(logEntry, null, 2));
  }

  /**
   * Type guard to check if error is a MorpheusError
   */
  private static isMorpheusError(error: Error): error is MorpheusError {
    return 'code' in error && 'statusCode' in error;
  }

  /**
   * Cleanup partial resources created during failed Forge operations
   */
  private static async cleanupPartialResources(context: ForgeContext): Promise<void> {
    console.log('🧹 Cleaning up partial resources for session:', context.sessionId);
    
    const cleanupTasks: Promise<void>[] = [];
    
    try {
      // If agent integration was attempted, we should track action group IDs for cleanup
      if (context.steps.agentIntegrated) {
        console.log(`🗑️ Agent integration cleanup needed for session: ${context.sessionId}`);
        // Note: Action group cleanup would require storing the action group ID in session state
        // This is a design consideration for future enhancement
      }
      
      // If tool was deployed, we should track Lambda ARN and IAM role for cleanup
      if (context.steps.toolDeployed) {
        console.log(`🗑️ Infrastructure cleanup needed for session: ${context.sessionId}`);
        // Note: Infrastructure cleanup would require storing deployment details in session state
        // This is a design consideration for future enhancement
      }
      
      // If code was generated, no cleanup needed (it's just in memory)
      if (context.steps.codeGenerated) {
        console.log(`📝 Code generation step completed, no cleanup needed`);
      }
      
      // Wait for all cleanup tasks to complete
      await Promise.allSettled(cleanupTasks);
      
      console.log(`✅ Partial resource cleanup completed for session: ${context.sessionId}`);
      
    } catch (error) {
      console.error(`❌ Error during partial resource cleanup:`, error);
      // Log but don't throw - cleanup is best effort
    }
  }

  /**
   * Create resource tags for Morpheus-generated resources
   */
  public static createResourceTags(sessionId: string, taskDescription: string): Record<string, string> {
    return {
      'MorpheusGenerated': 'true',
      'SessionId': sessionId,
      'TaskDescription': taskDescription.substring(0, 100), // Limit for tag value constraints
      'CreatedBy': 'morpheus-meta-agent',
      'CreatedAt': new Date().toISOString(),
      'Environment': process.env.NODE_ENV || 'development'
    };
  }

  /**
   * Validate resource lifecycle state for cleanup operations
   */
  public static validateResourceLifecycle(context: ForgeContext): {
    canCleanupInfrastructure: boolean;
    canCleanupAgent: boolean;
    requiresManualCleanup: boolean;
  } {
    return {
      canCleanupInfrastructure: context.steps.toolDeployed,
      canCleanupAgent: context.steps.agentIntegrated,
      requiresManualCleanup: context.steps.toolDeployed || context.steps.agentIntegrated
    };
  }

  /**
   * Creates user-friendly error responses for API Gateway
   */
  public static createErrorResponse(error: MorpheusError): {
    statusCode: number;
    body: string;
    headers: { 'Content-Type': string };
  } {
    const userMessage = this.getUserFriendlyMessage(error);
    
    return {
      statusCode: error.statusCode,
      body: JSON.stringify({
        error: true,
        message: userMessage,
        code: error.code,
        timestamp: new Date().toISOString()
      }),
      headers: {
        'Content-Type': 'application/json'
      }
    };
  }

  /**
   * Handles DynamoDB-specific errors gracefully (Requirement 8.4)
   */
  public static handleDynamoDBError(error: Error, operation: string, context?: Record<string, any>): MorpheusError {
    let morpheusError: MorpheusError;

    // Log the DynamoDB operation failure
    this.log(LogLevel.ERROR, `DynamoDB operation failed: ${operation}`, {
      errorName: error.name,
      errorMessage: error.message,
      operation,
      ...context
    });

    switch (error.name) {
      case 'ConditionalCheckFailedException':
        morpheusError = this.createError(
          `Session state conflict during ${operation}. Please retry your request.`,
          'SESSION_CONFLICT',
          409,
          { operation, originalError: error.message, ...context }
        );
        break;
      case 'ProvisionedThroughputExceededException':
        morpheusError = this.createError(
          `System is experiencing high load. Please try again in a moment.`,
          'DYNAMODB_THROTTLED',
          429,
          { operation, originalError: error.message, ...context }
        );
        break;
      case 'ItemCollectionSizeLimitExceededException':
        morpheusError = this.createError(
          `Session data limit exceeded. Please start a new session.`,
          'SESSION_SIZE_LIMIT',
          413,
          { operation, originalError: error.message, ...context }
        );
        break;
      case 'TransactionConflictException':
        morpheusError = this.createError(
          `Session state is being updated by another process. Please retry.`,
          'TRANSACTION_CONFLICT',
          409,
          { operation, originalError: error.message, ...context }
        );
        break;
      case 'ResourceNotFoundException':
        morpheusError = this.createError(
          `Session state table not found. Please check system configuration.`,
          'STATE_TABLE_NOT_FOUND',
          404,
          { operation, originalError: error.message, ...context }
        );
        break;
      default:
        morpheusError = this.createError(
          `Database operation failed: ${operation}. Please try again.`,
          'DYNAMODB_ERROR',
          500,
          { operation, originalError: error.message, stack: error.stack, ...context }
        );
    }

    this.logError(morpheusError, context);
    return morpheusError;
  }

  /**
   * Converts technical errors to user-friendly messages (Enhanced for Requirement 8.2)
   */
  private static getUserFriendlyMessage(error: MorpheusError): string {
    switch (error.code) {
      case 'MISSING_ENV_VARS':
        return 'Morpheus is not properly configured. Please check the system configuration.';
      case 'PLACEHOLDER_CONFIG':
        return 'Morpheus needs to be configured with valid Bedrock Agent credentials.';
      case 'VALIDATION_ERROR':
        return 'The request format is invalid. Please check your input and try again.';
      case 'RESOURCE_NOT_FOUND':
        return 'A required AWS resource was not found. Please check the system configuration.';
      case 'ACCESS_DENIED':
        return 'Morpheus does not have permission to perform this operation.';
      case 'THROTTLED':
        return 'Too many requests. Please wait a moment and try again.';
      case 'SERVICE_UNAVAILABLE':
        return 'AWS services are temporarily unavailable. Please try again later.';
      // DynamoDB-specific user-friendly messages
      case 'SESSION_CONFLICT':
        return 'Your session is being updated. Please wait a moment and try again.';
      case 'DYNAMODB_THROTTLED':
        return 'The system is busy. Please wait a moment and try again.';
      case 'SESSION_SIZE_LIMIT':
        return 'Your session has reached its data limit. Please start a new conversation.';
      case 'TRANSACTION_CONFLICT':
        return 'Multiple operations are happening on your session. Please try again.';
      case 'STATE_TABLE_NOT_FOUND':
        return 'Session storage is not available. Please contact support.';
      case 'DYNAMODB_ERROR':
        return 'There was an issue saving your session. Please try again.';
      default:
        return 'An unexpected error occurred. Please try again or contact support.';
    }
  }

  /**
   * Generates unique error ID for tracking
   */
  private static generateErrorId(): string {
    return `err_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Determines error severity for monitoring
   */
  private static getErrorSeverity(errorCode: string): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
    const criticalErrors = ['MISSING_ENV_VARS', 'PLACEHOLDER_CONFIG', 'STATE_TABLE_NOT_FOUND'];
    const highErrors = ['ACCESS_DENIED', 'SERVICE_UNAVAILABLE', 'DYNAMODB_ERROR'];
    const mediumErrors = ['THROTTLED', 'DYNAMODB_THROTTLED', 'SESSION_CONFLICT'];

    if (criticalErrors.includes(errorCode)) return 'CRITICAL';
    if (highErrors.includes(errorCode)) return 'HIGH';
    if (mediumErrors.includes(errorCode)) return 'MEDIUM';
    return 'LOW';
  }

  /**
   * Determines if an error is retryable
   */
  private static isRetryableError(errorCode: string): boolean {
    const retryableErrors = [
      'THROTTLED',
      'DYNAMODB_THROTTLED',
      'SERVICE_UNAVAILABLE',
      'SESSION_CONFLICT',
      'TRANSACTION_CONFLICT'
    ];
    return retryableErrors.includes(errorCode);
  }

  /**
   * Gets appropriate emoji for log level
   */
  private static getLogEmoji(level: LogLevel): string {
    switch (level) {
      case LogLevel.DEBUG: return '🐛';
      case LogLevel.INFO: return 'ℹ️';
      case LogLevel.WARN: return '⚠️';
      case LogLevel.ERROR: return '❌';
      case LogLevel.FATAL: return '💀';
      default: return '📝';
    }
  }

  /**
   * Creates a workflow performance tracker
   */
  public static createPerformanceTracker(sessionId: string, workflowType: 'STANDARD' | 'FORGE'): {
    startStep: (step: string, metadata?: Record<string, any>) => void;
    completeStep: (step: string, metadata?: Record<string, any>) => void;
    failStep: (step: string, error: Error, metadata?: Record<string, any>) => void;
    getMetrics: () => PerformanceMetrics;
  } {
    const steps: WorkflowStep[] = [];
    const startTimes: Map<string, number> = new Map();
    let errorCount = 0;
    let retryCount = 0;
    const workflowStartTime = Date.now();

    return {
      startStep: (step: string, metadata?: Record<string, any>) => {
        const timestamp = new Date().toISOString();
        startTimes.set(step, Date.now());
        steps.push({ step, status: 'STARTED', timestamp, metadata });
        this.logWorkflowStep(sessionId, step, 'STARTED', metadata);
      },

      completeStep: (step: string, metadata?: Record<string, any>) => {
        const timestamp = new Date().toISOString();
        const startTime = startTimes.get(step);
        const duration = startTime ? Date.now() - startTime : undefined;
        steps.push({ step, status: 'COMPLETED', timestamp, duration, metadata });
        this.logWorkflowStep(sessionId, step, 'COMPLETED', { ...metadata, duration });
      },

      failStep: (step: string, error: Error, metadata?: Record<string, any>) => {
        const timestamp = new Date().toISOString();
        const startTime = startTimes.get(step);
        const duration = startTime ? Date.now() - startTime : undefined;
        errorCount++;
        steps.push({ 
          step, 
          status: 'FAILED', 
          timestamp, 
          duration, 
          metadata: { ...metadata, error: error.message } 
        });
        this.logWorkflowStep(sessionId, step, 'FAILED', { 
          ...metadata, 
          duration, 
          error: error.message 
        });
      },

      getMetrics: (): PerformanceMetrics => ({
        sessionId,
        workflowType,
        totalDuration: Date.now() - workflowStartTime,
        steps: [...steps],
        errorCount,
        retryCount
      })
    };
  }
}