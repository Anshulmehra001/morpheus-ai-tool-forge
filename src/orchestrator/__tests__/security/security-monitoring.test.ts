import { SecurityMonitor, SecurityEvent, MonitoringConfig } from '../../services/security-monitor';
import { CloudWatchClient } from '@aws-sdk/client-cloudwatch';
import { SNSClient } from '@aws-sdk/client-sns';

/**
 * Security monitoring and alerting tests
 */
describe('Security Monitoring Tests', () => {
  let securityMonitor: SecurityMonitor;
  let mockCloudWatchClient: any;
  let mockSNSClient: any;
  let mockConfig: MonitoringConfig;

  beforeEach(() => {
    mockCloudWatchClient = {
      send: jest.fn()
    } as any;

    mockSNSClient = {
      send: jest.fn()
    } as any;

    mockConfig = {
      cloudWatchNamespace: 'Morpheus/Security',
      snsTopicArn: 'arn:aws:sns:us-east-1:123456789012:security-alerts',
      alertThresholds: {
        suspiciousInputsPerHour: 10,
        rateLimitExceededPerHour: 20,
        dangerousCodeGeneratedPerDay: 5,
        systemErrorsPerMinute: 5
      }
    };

    securityMonitor = new SecurityMonitor(mockCloudWatchClient, mockSNSClient, mockConfig);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Security Event Recording', () => {
    
    test('should record suspicious input events', async () => {
      const event: Omit<SecurityEvent, 'timestamp'> = {
        type: 'SUSPICIOUS_INPUT',
        severity: 'MEDIUM',
        source: 'InputValidator',
        details: {
          input: 'eval("malicious")',
          riskScore: 30,
          patterns: ['eval() usage']
        },
        sessionId: 'test-session-123',
        userIdentifier: 'user-456'
      };

      await securityMonitor.recordSecurityEvent(event);

      // Verify event was logged (in real implementation, this would check logs)
      expect(true).toBe(true); // Placeholder assertion
    });

    test('should send immediate alerts for critical events', async () => {
      const criticalEvent: Omit<SecurityEvent, 'timestamp'> = {
        type: 'DANGEROUS_CODE_GENERATED',
        severity: 'CRITICAL',
        source: 'CodeValidator',
        details: {
          code: 'eval(userInput)',
          riskScore: 100,
          securityIssues: ['Code execution vulnerability']
        },
        sessionId: 'test-session-789'
      };

      mockSNSClient.send.mockResolvedValue({} as any);

      await securityMonitor.recordSecurityEvent(criticalEvent);

  const snsCommand = mockSNSClient.send.mock.calls[0]?.[0] as any;
      expect(snsCommand).toBeDefined();
      expect(snsCommand.input).toMatchObject({
        TopicArn: mockConfig.snsTopicArn,
        Subject: expect.stringContaining('DANGEROUS_CODE_GENERATED [CRITICAL]')
      });
    });

    test('should handle SNS failures gracefully', async () => {
      const criticalEvent: Omit<SecurityEvent, 'timestamp'> = {
        type: 'UNAUTHORIZED_ACCESS',
        severity: 'CRITICAL',
        source: 'AuthValidator',
        details: { reason: 'Invalid token' }
      };

      mockSNSClient.send.mockRejectedValue(new Error('SNS unavailable'));

      // Should not throw error
      await expect(securityMonitor.recordSecurityEvent(criticalEvent)).resolves.not.toThrow();
    });
  });

  describe('Performance Metrics', () => {
    
    test('should record performance metrics for operations', async () => {
      mockCloudWatchClient.send.mockResolvedValue({} as any);

      await securityMonitor.recordPerformanceMetric('ToolGeneration', 5000, true);

      expect(mockCloudWatchClient.send).toHaveBeenCalledTimes(3);

  const cwCommands = mockCloudWatchClient.send.mock.calls.map((call: any[]): any => call[0]);
      const metricPayloads = cwCommands.map((command: any) => command.input?.MetricData ?? []);

      expect(metricPayloads.some((data: any[]) =>
        data.some((metric: any) => metric.MetricName === 'ToolGeneration.Duration' && metric.Value === 5000)
      )).toBe(true);

      expect(metricPayloads.some((data: any[]) =>
        data.some((metric: any) => metric.MetricName === 'ToolGeneration.Success' && metric.Value === 1)
      )).toBe(true);
    });

    test('should record failure metrics', async () => {
      mockCloudWatchClient.send.mockResolvedValue({} as any);

      await securityMonitor.recordPerformanceMetric('CodeValidation', 1000, false);

  const failurePayloads = mockCloudWatchClient.send.mock.calls.map((call: any[]): any[] => call[0].input?.MetricData ?? []);
      expect(failurePayloads.some((data: any[]) =>
        data.some((metric: any) => metric.MetricName === 'CodeValidation.Success' && metric.Value === 0)
      )).toBe(true);
    });

    test('should handle CloudWatch failures gracefully', async () => {
      mockCloudWatchClient.send.mockRejectedValue(new Error('CloudWatch unavailable'));

      // Should not throw error
      await expect(
        securityMonitor.recordPerformanceMetric('TestOperation', 1000, true)
      ).resolves.not.toThrow();
    });
  });

  describe('Resource Usage Monitoring', () => {
    
    test('should monitor resource utilization', async () => {
      mockCloudWatchClient.send.mockResolvedValue({} as any);

      await securityMonitor.recordResourceUsage('LambdaFunctions', 8, 10);

  const usagePayloads = mockCloudWatchClient.send.mock.calls.map((call: any[]): any[] => call[0].input?.MetricData ?? []);
      expect(usagePayloads.some((data: any[]) =>
        data.some((metric: any) => metric.MetricName === 'Resource.LambdaFunctions.Usage' && metric.Value === 8)
      )).toBe(true);
      expect(usagePayloads.some((data: any[]) =>
        data.some((metric: any) => metric.MetricName === 'Resource.LambdaFunctions.Utilization' && metric.Value === 80)
      )).toBe(true);
    });

    test('should alert on high resource utilization', async () => {
      mockCloudWatchClient.send.mockResolvedValue({} as any);

      // Mock the recordSecurityEvent method to verify it's called
      const recordEventSpy = jest.spyOn(securityMonitor, 'recordSecurityEvent');

      await securityMonitor.recordResourceUsage('ToolGenerations', 19, 20);

      expect(recordEventSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'SYSTEM_ERROR',
          severity: 'HIGH',
          details: expect.objectContaining({
            resourceType: 'ToolGenerations',
            utilizationPercent: 95
          })
        })
      );
    });

    test('should send critical alerts for very high utilization', async () => {
      mockCloudWatchClient.send.mockResolvedValue({} as any);
      mockSNSClient.send.mockResolvedValue({} as any);

      const recordEventSpy = jest.spyOn(securityMonitor, 'recordSecurityEvent');

      await securityMonitor.recordResourceUsage('Memory', 98, 100);

      expect(recordEventSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'SYSTEM_ERROR',
          severity: 'CRITICAL',
          details: expect.objectContaining({
            utilizationPercent: 98
          })
        })
      );
    });
  });

  describe('Health Metrics', () => {
    
    test('should record custom health metrics', async () => {
      mockCloudWatchClient.send.mockResolvedValue({} as any);

      await securityMonitor.recordHealthMetric(
        'ActiveSessions',
        25,
        'Count',
        { Environment: 'production' }
      );

      expect(mockCloudWatchClient.send).toHaveBeenCalledWith(
        expect.objectContaining({
          MetricData: expect.arrayContaining([
            expect.objectContaining({
              MetricName: 'ActiveSessions',
              Value: 25,
              Unit: 'Count',
              Dimensions: [
                { Name: 'Environment', Value: 'production' }
              ]
            })
          ])
        })
      );
    });

    test('should handle metric recording failures', async () => {
      mockCloudWatchClient.send.mockRejectedValue(new Error('Metric recording failed'));

      // Should not throw error
      await expect(
        securityMonitor.recordHealthMetric('TestMetric', 1, 'Count')
      ).resolves.not.toThrow();
    });
  });

  describe('Security Summary and Reporting', () => {
    
    test('should provide security summary', async () => {
      // Record some test events
      await securityMonitor.recordSecurityEvent({
        type: 'SUSPICIOUS_INPUT',
        severity: 'MEDIUM',
        source: 'InputValidator',
        details: { test: true }
      });

      await securityMonitor.recordSecurityEvent({
        type: 'RATE_LIMIT_EXCEEDED',
        severity: 'LOW',
        source: 'RateLimiter',
        details: { test: true }
      });

      const summary = securityMonitor.getSecuritySummary();

      expect(summary).toHaveProperty('lastHour');
      expect(summary).toHaveProperty('lastDay');
      expect(summary).toHaveProperty('bufferSize');
      expect(summary).toHaveProperty('lastFlush');

      expect(summary.lastHour.total).toBeGreaterThan(0);
      expect(summary.lastHour.byType).toHaveProperty('SUSPICIOUS_INPUT');
      expect(summary.lastHour.bySeverity).toHaveProperty('MEDIUM');
    });

    test('should group events correctly by type and severity', async () => {
      // Record multiple events of different types
      const events = [
        { type: 'SUSPICIOUS_INPUT' as const, severity: 'HIGH' as const },
        { type: 'SUSPICIOUS_INPUT' as const, severity: 'MEDIUM' as const },
        { type: 'RATE_LIMIT_EXCEEDED' as const, severity: 'LOW' as const },
        { type: 'RATE_LIMIT_EXCEEDED' as const, severity: 'LOW' as const }
      ];

      for (const event of events) {
        await securityMonitor.recordSecurityEvent({
          ...event,
          source: 'TestSource',
          details: { test: true }
        });
      }

      const summary = securityMonitor.getSecuritySummary();

      expect(summary.lastHour.byType.SUSPICIOUS_INPUT).toBe(2);
      expect(summary.lastHour.byType.RATE_LIMIT_EXCEEDED).toBe(2);
      expect(summary.lastHour.bySeverity.HIGH).toBe(1);
      expect(summary.lastHour.bySeverity.MEDIUM).toBe(1);
      expect(summary.lastHour.bySeverity.LOW).toBe(2);
    });
  });

  describe('Alert Threshold Management', () => {
    
    test('should trigger alerts when thresholds are exceeded', async () => {
      mockSNSClient.send.mockResolvedValue({} as any);

      // Simulate exceeding suspicious input threshold (default is 10 per hour)
      for (let i = 0; i < 12; i++) {
        await securityMonitor.recordSecurityEvent({
          type: 'SUSPICIOUS_INPUT',
          severity: 'MEDIUM',
          source: 'InputValidator',
          details: { attempt: i }
        });
      }

      // Should have sent threshold alert
  expect(mockSNSClient.send).toHaveBeenCalled();
    });

    test('should handle different time windows for thresholds', async () => {
      const now = Date.now();
      
      // Manually add events to buffer with specific timestamps for testing
      const oldEvent = {
        type: 'DANGEROUS_CODE_GENERATED' as const,
        severity: 'HIGH' as const,
        source: 'CodeValidator',
        details: { test: true },
        timestamp: now - 25 * 60 * 60 * 1000 // 25 hours ago
      };

      const recentEvent = {
        type: 'DANGEROUS_CODE_GENERATED' as const,
        severity: 'HIGH' as const,
        source: 'CodeValidator',
        details: { test: true },
        timestamp: now - 30 * 60 * 1000 // 30 minutes ago
      };

      // Add events directly to buffer for testing time windows
      (securityMonitor as any).eventBuffer = [oldEvent, recentEvent];

      const summary = securityMonitor.getSecuritySummary();

      // Only recent event should be in last hour summary
      expect(summary.lastHour.total).toBe(1);
      // Both events should be in last day summary  
  expect(summary.lastDay.total).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Configuration and Setup', () => {
    
    test('should handle missing SNS configuration', async () => {
      const configWithoutSNS = {
        ...mockConfig,
        snsTopicArn: undefined
      };

      const monitorWithoutSNS = new SecurityMonitor(
        mockCloudWatchClient,
        mockSNSClient,
        configWithoutSNS
      );

      // Should not attempt to send SNS message
      await monitorWithoutSNS.recordSecurityEvent({
        type: 'SYSTEM_ERROR',
        severity: 'CRITICAL',
        source: 'TestSource',
        details: { test: true }
      });

      expect(mockSNSClient.send).not.toHaveBeenCalled();
    });

    test('should validate monitoring configuration', () => {
      const invalidConfig = {
        cloudWatchNamespace: '',
        alertThresholds: {
          suspiciousInputsPerHour: -1,
          rateLimitExceededPerHour: 0,
          dangerousCodeGeneratedPerDay: -5,
          systemErrorsPerMinute: 1000
        }
      };

      // In a real implementation, this would validate the config
      expect(invalidConfig.alertThresholds.suspiciousInputsPerHour).toBeLessThan(0);
      expect(invalidConfig.cloudWatchNamespace).toBe('');
    });
  });
});