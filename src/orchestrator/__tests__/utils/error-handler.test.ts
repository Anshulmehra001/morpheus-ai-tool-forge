import { ErrorHandler, LogLevel } from '../../utils/error-handler';
import { MorpheusError, ForgeContext } from '../../models/interfaces';

describe('ErrorHandler', () => {
  let originalConsoleError: typeof console.error;
  let originalConsoleLog: typeof console.log;

  beforeEach(() => {
    // Mock console methods to avoid noise in tests
    originalConsoleError = console.error;
    originalConsoleLog = console.log;
    console.error = jest.fn();
    console.log = jest.fn();
  });

  afterEach(() => {
    // Restore console methods
    console.error = originalConsoleError;
    console.log = originalConsoleLog;
  });

  describe('createError', () => {
    it('should create a MorpheusError with all properties', () => {
      const context = { userId: '123', action: 'test' };
      const error = ErrorHandler.createError(
        'Test error message',
        'TEST_ERROR',
        400,
        context
      );

      expect(error.message).toBe('Test error message');
      expect(error.code).toBe('TEST_ERROR');
      expect(error.statusCode).toBe(400);
      expect(error.context).toEqual(context);
    });

    it('should use default status code 500 when not provided', () => {
      const error = ErrorHandler.createError('Test error', 'TEST_ERROR');

      expect(error.statusCode).toBe(500);
    });
  });

  describe('handleError', () => {
    it('should return MorpheusError as-is if already a MorpheusError', () => {
      const originalError = ErrorHandler.createError('Original error', 'ORIGINAL_ERROR', 400);
      const result = ErrorHandler.handleError(originalError);

      expect(result).toBe(originalError);
      expect(console.error).toHaveBeenCalled();
    });

    it('should convert ValidationException to VALIDATION_ERROR', () => {
      const error = new Error('Invalid input');
      error.name = 'ValidationException';

      const result = ErrorHandler.handleError(error);

      expect(result.code).toBe('VALIDATION_ERROR');
      expect(result.statusCode).toBe(400);
      expect(result.message).toContain('Validation failed');
    });

    it('should convert ResourceNotFoundException to RESOURCE_NOT_FOUND', () => {
      const error = new Error('Resource not found');
      error.name = 'ResourceNotFoundException';

      const result = ErrorHandler.handleError(error);

      expect(result.code).toBe('RESOURCE_NOT_FOUND');
      expect(result.statusCode).toBe(404);
      expect(result.message).toContain('Resource not found');
    });

    it('should convert AccessDeniedException to ACCESS_DENIED', () => {
      const error = new Error('Access denied');
      error.name = 'AccessDeniedException';

      const result = ErrorHandler.handleError(error);

      expect(result.code).toBe('ACCESS_DENIED');
      expect(result.statusCode).toBe(403);
      expect(result.message).toContain('Access denied');
    });

    it('should convert ThrottlingException to THROTTLED', () => {
      const error = new Error('Too many requests');
      error.name = 'ThrottlingException';

      const result = ErrorHandler.handleError(error);

      expect(result.code).toBe('THROTTLED');
      expect(result.statusCode).toBe(429);
      expect(result.message).toContain('Request throttled');
    });

    it('should convert ServiceUnavailableException to SERVICE_UNAVAILABLE', () => {
      const error = new Error('Service unavailable');
      error.name = 'ServiceUnavailableException';

      const result = ErrorHandler.handleError(error);

      expect(result.code).toBe('SERVICE_UNAVAILABLE');
      expect(result.statusCode).toBe(503);
      expect(result.message).toContain('Service unavailable');
    });

    it('should convert unknown errors to INTERNAL_ERROR', () => {
      const error = new Error('Unknown error');

      const result = ErrorHandler.handleError(error);

      expect(result.code).toBe('INTERNAL_ERROR');
      expect(result.statusCode).toBe(500);
      expect(result.message).toContain('Internal error');
      expect(result.context?.originalError).toBe('Unknown error');
    });

    it('should include additional context in error', () => {
      const error = new Error('Test error');
      const context = { sessionId: '123', step: 'validation' };

      const result = ErrorHandler.handleError(error, context);

      expect(result.context).toMatchObject({
        originalError: 'Test error',
        ...context
      });
    });
  });

  describe('handleForgeError', () => {
    it('should handle Forge workflow errors with context', async () => {
      const error = new Error('Forge failed');
      const forgeContext: ForgeContext = {
        sessionId: 'session-123',
        taskDescription: 'Create weather tool',
        originalPrompt: 'What is the weather?',
        steps: {
          codeGenerated: true,
          toolDeployed: false,
          agentIntegrated: false
        }
      };

      await ErrorHandler.handleForgeError(error, forgeContext);

      // Check that the detailed Forge workflow failure was logged
      expect(console.error).toHaveBeenCalledTimes(2);
      
      // Get the second call (the detailed Forge workflow failure log)
      const calls = (console.error as jest.Mock).mock.calls;
      const secondCall = calls[1];
      
      expect(secondCall[0]).toBe('🔥 The Forge workflow failed:');
      expect(secondCall[1]).toContain('FORGE_WORKFLOW_FAILURE');
      expect(secondCall[1]).toContain('session-123');
    });
  });

  describe('createErrorResponse', () => {
    it('should create proper API Gateway error response', () => {
      const error = ErrorHandler.createError('Test error', 'TEST_ERROR', 400);
      const response = ErrorHandler.createErrorResponse(error);

      expect(response.statusCode).toBe(400);
      expect(response.headers['Content-Type']).toBe('application/json');
      
      const body = JSON.parse(response.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('TEST_ERROR');
      expect(body.message).toBeDefined();
      expect(body.timestamp).toBeDefined();
    });

    it('should provide user-friendly messages for known error codes', () => {
      const testCases = [
        {
          code: 'MISSING_ENV_VARS',
          expectedMessage: 'Morpheus is not properly configured'
        },
        {
          code: 'PLACEHOLDER_CONFIG',
          expectedMessage: 'Morpheus needs to be configured with valid Bedrock Agent credentials'
        },
        {
          code: 'VALIDATION_ERROR',
          expectedMessage: 'The request format is invalid'
        },
        {
          code: 'RESOURCE_NOT_FOUND',
          expectedMessage: 'A required AWS resource was not found'
        },
        {
          code: 'ACCESS_DENIED',
          expectedMessage: 'Morpheus does not have permission'
        },
        {
          code: 'THROTTLED',
          expectedMessage: 'Too many requests'
        },
        {
          code: 'SERVICE_UNAVAILABLE',
          expectedMessage: 'AWS services are temporarily unavailable'
        }
      ];

      testCases.forEach(({ code, expectedMessage }) => {
        const error = ErrorHandler.createError('Technical error', code, 500);
        const response = ErrorHandler.createErrorResponse(error);
        const body = JSON.parse(response.body);
        
        expect(body.message).toContain(expectedMessage);
      });
    });

    it('should provide generic message for unknown error codes', () => {
      const error = ErrorHandler.createError('Unknown error', 'UNKNOWN_ERROR', 500);
      const response = ErrorHandler.createErrorResponse(error);
      const body = JSON.parse(response.body);
      
      expect(body.message).toBe('An unexpected error occurred. Please try again or contact support.');
    });
  });

  describe('handleDynamoDBError', () => {
    it('should handle ConditionalCheckFailedException', () => {
      const error = new Error('Conditional check failed');
      error.name = 'ConditionalCheckFailedException';

      const result = ErrorHandler.handleDynamoDBError(error, 'saveSession', { sessionId: '123' });

      expect(result.code).toBe('SESSION_CONFLICT');
      expect(result.statusCode).toBe(409);
      expect(result.message).toContain('Session state conflict');
    });

    it('should handle ProvisionedThroughputExceededException', () => {
      const error = new Error('Throughput exceeded');
      error.name = 'ProvisionedThroughputExceededException';

      const result = ErrorHandler.handleDynamoDBError(error, 'getSession');

      expect(result.code).toBe('DYNAMODB_THROTTLED');
      expect(result.statusCode).toBe(429);
      expect(result.message).toContain('high load');
    });

    it('should handle ItemCollectionSizeLimitExceededException', () => {
      const error = new Error('Item collection size limit exceeded');
      error.name = 'ItemCollectionSizeLimitExceededException';

      const result = ErrorHandler.handleDynamoDBError(error, 'updateSession');

      expect(result.code).toBe('SESSION_SIZE_LIMIT');
      expect(result.statusCode).toBe(413);
      expect(result.message).toContain('data limit exceeded');
    });

    it('should handle TransactionConflictException', () => {
      const error = new Error('Transaction conflict');
      error.name = 'TransactionConflictException';

      const result = ErrorHandler.handleDynamoDBError(error, 'updateForgeProgress');

      expect(result.code).toBe('TRANSACTION_CONFLICT');
      expect(result.statusCode).toBe(409);
      expect(result.message).toContain('updated by another process');
    });

    it('should handle ResourceNotFoundException for DynamoDB', () => {
      const error = new Error('Table not found');
      error.name = 'ResourceNotFoundException';

      const result = ErrorHandler.handleDynamoDBError(error, 'saveSession');

      expect(result.code).toBe('STATE_TABLE_NOT_FOUND');
      expect(result.statusCode).toBe(404);
      expect(result.message).toContain('state table not found');
    });

    it('should handle unknown DynamoDB errors', () => {
      const error = new Error('Unknown DynamoDB error');
      error.name = 'UnknownDynamoDBException';

      const result = ErrorHandler.handleDynamoDBError(error, 'saveSession');

      expect(result.code).toBe('DYNAMODB_ERROR');
      expect(result.statusCode).toBe(500);
      expect(result.message).toContain('Database operation failed');
    });

    it('should include operation context in error', () => {
      const error = new Error('Test error');
      const context = { sessionId: '123', tableName: 'test-table' };

      const result = ErrorHandler.handleDynamoDBError(error, 'testOperation', context);

      expect(result.context).toMatchObject({
        operation: 'testOperation',
        originalError: 'Test error',
        ...context
      });
    });
  });

  describe('logWorkflowStep', () => {
    it('should log workflow steps with proper format', () => {
      const sessionId = 'session-123';
      const step = 'CODE_GENERATION';
      const metadata = { taskDescription: 'Create weather tool' };

      ErrorHandler.logWorkflowStep(sessionId, step, 'STARTED', metadata);

      expect(console.log).toHaveBeenCalledTimes(1);
      const calls = (console.log as jest.Mock).mock.calls;
      expect(calls[0][0]).toBe(`🔄 Workflow Step [${sessionId}]:`);
      expect(calls[0][1]).toContain('WORKFLOW_STEP');
    });
  });

  describe('log', () => {
    it('should log messages with different levels', () => {
      ErrorHandler.log(LogLevel.INFO, 'Test message', { key: 'value' });

      expect(console.log).toHaveBeenCalledTimes(1);
      const calls = (console.log as jest.Mock).mock.calls;
      expect(calls[0][0]).toBe('ℹ️ Test message:');
      expect(calls[0][1]).toContain('INFO');
    });

    it('should use appropriate emojis for different log levels', () => {
      const testCases = [
        { level: LogLevel.DEBUG, emoji: '🐛' },
        { level: LogLevel.INFO, emoji: 'ℹ️' },
        { level: LogLevel.WARN, emoji: '⚠️' },
        { level: LogLevel.ERROR, emoji: '❌' },
        { level: LogLevel.FATAL, emoji: '💀' }
      ];

      testCases.forEach(({ level, emoji }) => {
        ErrorHandler.log(level, 'Test message');
        expect(console.log).toHaveBeenCalledWith(
          expect.stringContaining(emoji),
          expect.any(String)
        );
      });
    });
  });

  describe('createPerformanceTracker', () => {
    it('should track workflow performance', () => {
      const tracker = ErrorHandler.createPerformanceTracker('session-123', 'FORGE');

      // Start a step
      tracker.startStep('CODE_GENERATION', { model: 'claude-3-opus' });
      
      // Complete the step
      tracker.completeStep('CODE_GENERATION', { linesGenerated: 150 });

      // Fail a step
      const error = new Error('Deployment failed');
      tracker.failStep('DEPLOYMENT', error, { lambdaName: 'test-function' });

      const metrics = tracker.getMetrics();

      expect(metrics.sessionId).toBe('session-123');
      expect(metrics.workflowType).toBe('FORGE');
      expect(metrics.steps).toHaveLength(3); // STARTED, COMPLETED, FAILED
      expect(metrics.errorCount).toBe(1);
      expect(metrics.totalDuration).toBeGreaterThanOrEqual(0);

      // Check that steps were logged
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('🔄 Workflow Step [session-123]:'),
        expect.any(String)
      );
    });

    it('should calculate step durations', () => {
      const tracker = ErrorHandler.createPerformanceTracker('session-123', 'STANDARD');

      tracker.startStep('BEDROCK_INVOCATION');
      
      // Simulate some processing time
      const startTime = Date.now();
      while (Date.now() - startTime < 10) {
        // Wait a bit
      }
      
      tracker.completeStep('BEDROCK_INVOCATION');

      const metrics = tracker.getMetrics();
      const completedStep = metrics.steps.find(s => s.status === 'COMPLETED');
      
      expect(completedStep?.duration).toBeGreaterThan(0);
    });
  });

  describe('enhanced handleForgeError', () => {
    it('should log detailed information for Forge workflow failures', async () => {
      const error = new Error('Code generation failed');
      const forgeContext: ForgeContext = {
        sessionId: 'session-123',
        taskDescription: 'Create weather API tool',
        originalPrompt: 'What is the weather in New York?',
        steps: {
          codeGenerated: true,
          toolDeployed: false,
          agentIntegrated: false
        }
      };

      await ErrorHandler.handleForgeError(error, forgeContext);

      // Should log workflow step failure
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('🔄 Workflow Step [session-123]:'),
        expect.any(String)
      );

      // Should log detailed error information
      expect(console.error).toHaveBeenCalledTimes(2);
      
      // Get the second call (the detailed Forge workflow failure log)
      const errorCalls = (console.error as jest.Mock).mock.calls;
      const detailedErrorCall = errorCalls[1];
      
      expect(detailedErrorCall[0]).toBe('🔥 The Forge workflow failed:');
      expect(detailedErrorCall[1]).toContain('FORGE_WORKFLOW_FAILURE');
      expect(detailedErrorCall[1]).toContain('Create weather API tool');
      expect(detailedErrorCall[1]).toContain('What is the weather in New York?');
    });
  });

  describe('enhanced error response messages', () => {
    it('should provide user-friendly messages for DynamoDB errors', () => {
      const testCases = [
        {
          code: 'SESSION_CONFLICT',
          expectedMessage: 'Your session is being updated'
        },
        {
          code: 'DYNAMODB_THROTTLED',
          expectedMessage: 'The system is busy'
        },
        {
          code: 'SESSION_SIZE_LIMIT',
          expectedMessage: 'Your session has reached its data limit'
        },
        {
          code: 'TRANSACTION_CONFLICT',
          expectedMessage: 'Multiple operations are happening'
        },
        {
          code: 'STATE_TABLE_NOT_FOUND',
          expectedMessage: 'Session storage is not available'
        },
        {
          code: 'DYNAMODB_ERROR',
          expectedMessage: 'There was an issue saving your session'
        }
      ];

      testCases.forEach(({ code, expectedMessage }) => {
        const error = ErrorHandler.createError('Technical error', code, 500);
        const response = ErrorHandler.createErrorResponse(error);
        const body = JSON.parse(response.body);
        
        expect(body.message).toContain(expectedMessage);
      });
    });
  });
});