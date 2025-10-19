import { Context } from 'aws-lambda';

import { EnvironmentConfig } from '../../config/environment';

/**
 * Shared harness utilities for lambdaHandler-focused tests.
 * Centralises heavy dependency mocks and deterministic environment setup.
 */

export interface HarnessContextOptions {
  requestId?: string;
  overrides?: Partial<Context>;
}

const DEFAULT_ENV = {
  STATE_TABLE_NAME: 'test-morpheus-state',
  BEDROCK_AGENT_ID: 'AGENT12345A',
  BEDROCK_AGENT_ALIAS_ID: 'ALIAS12345A',
  BEDROCK_MODEL_ID_FOR_CODEGEN: 'anthropic.claude-3-opus-20240229-v1:0',
  AWS_REGION: 'us-east-1',
  SECURITY_ALERTS_SNS_TOPIC: 'arn:aws:sns:us-east-1:123456789012:security-alerts'
};

const forgeOrchestratorMock = {
  runForge: jest.fn().mockResolvedValue({
    actionGroupId: 'mock-action-group',
    actionGroupName: 'mock-tool',
    status: 'SUCCESS'
  }),
  isForgeReady: jest.fn().mockResolvedValue(true),
  getWorkflowStats: jest.fn()
};

jest.mock('../../services/forge-orchestrator', () => ({
  ForgeOrchestrator: jest.fn().mockImplementation(() => forgeOrchestratorMock)
}));

const rateLimiterMock = {
  checkRateLimit: jest.fn().mockResolvedValue({ allowed: true }),
  recordOperation: jest.fn().mockResolvedValue(undefined)
};

jest.mock('../../services/rate-limiter', () => ({
  RateLimiter: jest.fn().mockImplementation(() => rateLimiterMock)
}));

const securityMonitorMock = {
  recordPerformanceMetric: jest.fn().mockResolvedValue(undefined),
  recordSecurityEvent: jest.fn().mockResolvedValue(undefined),
  recordResourceUsage: jest.fn().mockResolvedValue(undefined),
  recordHealthMetric: jest.fn().mockResolvedValue(undefined),
  getSecuritySummary: jest.fn().mockReturnValue({
    lastHour: { total: 0, byType: {}, bySeverity: {} },
    lastDay: { total: 0, byType: {}, bySeverity: {} },
    bufferSize: 0,
    lastFlush: new Date(0).toISOString()
  })
};

jest.mock('../../services/security-monitor', () => ({
  SecurityMonitor: jest.fn().mockImplementation(() => securityMonitorMock)
}));

jest.mock('../../services/performance-cache', () => ({
  PerformanceCache: jest.fn().mockImplementation(() => ({
    warmCache: jest.fn().mockResolvedValue(undefined),
    preloadCommonTemplates: jest.fn().mockResolvedValue(undefined)
  }))
}));

jest.mock('../../services/lambda-layer-manager', () => ({
  LambdaLayerManager: jest.fn().mockImplementation(() => ({
    ensureLayers: jest.fn().mockResolvedValue(undefined)
  }))
}));

export const mockForgeOrchestrator = forgeOrchestratorMock;
export const mockRateLimiter = rateLimiterMock;
export const mockSecurityMonitor = securityMonitorMock;

/**
 * Applies baseline environment variables required by EnvironmentConfig.
 */
export const configureTestEnvironment = (overrides: Record<string, string | undefined> = {}): void => {
  const merged = { ...DEFAULT_ENV, ...overrides };
  Object.assign(process.env, merged);
  // Reset singleton cache so subsequent reads use the updated env
  (EnvironmentConfig as unknown as { instance?: EnvironmentConfig }).instance = undefined as any;
};

/**
 * Produces a canonical Lambda Context for orchestrator tests.
 */
export const createLambdaTestContext = (options: HarnessContextOptions = {}): Context => {
  const requestId = options.requestId ?? 'test-request-id';
  const baseContext: Context = {
    callbackWaitsForEmptyEventLoop: false,
    functionName: 'morpheus-orchestrator',
    functionVersion: '$LATEST',
    invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:morpheus-orchestrator',
    memoryLimitInMB: '512',
    awsRequestId: requestId,
    logGroupName: '/aws/lambda/morpheus-orchestrator',
    logStreamName: '2024/01/01/[$LATEST]test-stream',
    getRemainingTimeInMillis: () => 30000,
    done: jest.fn(),
    fail: jest.fn(),
    succeed: jest.fn()
  } as Context;

  return { ...baseContext, ...(options.overrides ?? {}) };
};

/**
 * Resets harness mocks to their default behaviour so tests remain isolated.
 */
export const resetHarnessMocks = (): void => {
  const { ForgeOrchestrator } = require('../../services/forge-orchestrator');
  const { RateLimiter } = require('../../services/rate-limiter');
  const { SecurityMonitor } = require('../../services/security-monitor');
  const { PerformanceCache } = require('../../services/performance-cache');
  const { LambdaLayerManager } = require('../../services/lambda-layer-manager');

  if (typeof ForgeOrchestrator === 'function' && 'mockClear' in ForgeOrchestrator) {
    (ForgeOrchestrator as jest.MockedFunction<any>).mockClear();
  }
  if (typeof RateLimiter === 'function' && 'mockClear' in RateLimiter) {
    (RateLimiter as jest.MockedFunction<any>).mockClear();
  }
  if (typeof SecurityMonitor === 'function' && 'mockClear' in SecurityMonitor) {
    (SecurityMonitor as jest.MockedFunction<any>).mockClear();
  }
  if (typeof PerformanceCache === 'function' && 'mockClear' in PerformanceCache) {
    (PerformanceCache as jest.MockedFunction<any>).mockClear();
  }
  if (typeof LambdaLayerManager === 'function' && 'mockClear' in LambdaLayerManager) {
    (LambdaLayerManager as jest.MockedFunction<any>).mockClear();
  }

  forgeOrchestratorMock.runForge.mockReset().mockResolvedValue({
    actionGroupId: 'mock-action-group',
    actionGroupName: 'mock-tool',
    status: 'SUCCESS'
  });
  forgeOrchestratorMock.isForgeReady.mockReset().mockResolvedValue(true);
  forgeOrchestratorMock.getWorkflowStats.mockReset();

  rateLimiterMock.checkRateLimit.mockReset().mockResolvedValue({ allowed: true });
  rateLimiterMock.recordOperation.mockReset().mockResolvedValue(undefined);

  securityMonitorMock.recordPerformanceMetric.mockReset().mockResolvedValue(undefined);
  securityMonitorMock.recordSecurityEvent.mockReset().mockResolvedValue(undefined);
  securityMonitorMock.recordResourceUsage.mockReset().mockResolvedValue(undefined);
  securityMonitorMock.recordHealthMetric.mockReset().mockResolvedValue(undefined);
  securityMonitorMock.getSecuritySummary.mockReset().mockReturnValue({
    lastHour: { total: 0, byType: {}, bySeverity: {} },
    lastDay: { total: 0, byType: {}, bySeverity: {} },
    bufferSize: 0,
    lastFlush: new Date(0).toISOString()
  });
};
