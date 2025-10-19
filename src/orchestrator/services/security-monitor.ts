import { CloudWatchClient, PutMetricDataCommand, MetricDatum } from '@aws-sdk/client-cloudwatch';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';

export interface SecurityEvent {
  type: 'SUSPICIOUS_INPUT' | 'RATE_LIMIT_EXCEEDED' | 'DANGEROUS_CODE_GENERATED' | 'UNAUTHORIZED_ACCESS' | 'SYSTEM_ERROR';
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  source: string;
  details: any;
  timestamp: number;
  sessionId?: string;
  userIdentifier?: string;
}

export interface MonitoringConfig {
  cloudWatchNamespace: string;
  snsTopicArn?: string;
  alertThresholds: {
    suspiciousInputsPerHour: number;
    rateLimitExceededPerHour: number;
    dangerousCodeGeneratedPerDay: number;
    systemErrorsPerMinute: number;
  };
}

/**
 * Security monitoring and alerting service
 */
export class SecurityMonitor {
  private cloudWatchClient: CloudWatchClient;
  private snsClient: SNSClient;
  private config: MonitoringConfig;
  private eventBuffer: SecurityEvent[] = [];
  private lastFlush: number = Date.now();
  private flushTimer?: NodeJS.Timeout;

  constructor(
    cloudWatchClient: CloudWatchClient,
    snsClient: SNSClient,
    config: MonitoringConfig
  ) {
    this.cloudWatchClient = cloudWatchClient;
    this.snsClient = snsClient;
    this.config = config;

    // Flush metrics every 60 seconds (do not keep Node process alive)
    this.flushTimer = setInterval(() => {
      // Fire and forget; errors are handled inside flushMetrics
      void this.flushMetrics();
    }, 60000);
    // Prevent this interval from keeping the event loop alive in tests/runtimes
    if (typeof (this.flushTimer as any)?.unref === 'function') {
      (this.flushTimer as any).unref();
    }
  }

  /**
   * Records a security event
   */
  async recordSecurityEvent(event: Omit<SecurityEvent, 'timestamp'>): Promise<void> {
    const fullEvent: SecurityEvent = {
      ...event,
      timestamp: Date.now()
    };

    // Add to buffer for batch processing
    this.eventBuffer.push(fullEvent);

    // Log the event
    console.log(`Security Event [${fullEvent.severity}]: ${fullEvent.type}`, {
      source: fullEvent.source,
      details: fullEvent.details,
      sessionId: fullEvent.sessionId,
      userIdentifier: fullEvent.userIdentifier
    });

    // Send immediate alert for critical events
    if (fullEvent.severity === 'CRITICAL') {
      await this.sendAlert(fullEvent);
    }

    if (!(fullEvent.type === 'SYSTEM_ERROR' && fullEvent.source === 'SecurityMonitor' && fullEvent.severity === 'CRITICAL')) {
      await this.checkAlertThresholds(this.groupEventCounts());
    }

    // Flush buffer if it gets too large
    if (this.eventBuffer.length >= 100) {
      await this.flushMetrics();
    }
  }

  /**
   * Records system health metrics
   */
  async recordHealthMetric(metricName: string, value: number, unit: string = 'Count', dimensions?: Record<string, string>): Promise<void> {
    try {
      const metricData: MetricDatum = {
        MetricName: metricName,
        Value: value,
        Unit: unit as any,
        Timestamp: new Date(),
        Dimensions: dimensions ? Object.entries(dimensions).map(([Name, Value]) => ({ Name, Value })) : undefined
      };

      const command = new PutMetricDataCommand({
        Namespace: this.config.cloudWatchNamespace,
        MetricData: [metricData]
      });

      await this.cloudWatchClient.send(command);
    } catch (error) {
      console.error('Failed to record health metric:', error);
    }
  }

  /**
   * Records performance metrics
   */
  async recordPerformanceMetric(operation: string, duration: number, success: boolean): Promise<void> {
    await Promise.all([
      this.recordHealthMetric(`${operation}.Duration`, duration, 'Milliseconds'),
      this.recordHealthMetric(`${operation}.Success`, success ? 1 : 0, 'Count'),
      this.recordHealthMetric(`${operation}.Count`, 1, 'Count')
    ]);
  }

  /**
   * Records resource usage metrics
   */
  async recordResourceUsage(resourceType: string, usage: number, limit: number): Promise<void> {
    const utilizationPercent = (usage / limit) * 100;
    
    await Promise.all([
      this.recordHealthMetric(`Resource.${resourceType}.Usage`, usage, 'Count'),
      this.recordHealthMetric(`Resource.${resourceType}.Utilization`, utilizationPercent, 'Percent')
    ]);

    // Alert if utilization is high
    if (utilizationPercent > 80) {
      await this.recordSecurityEvent({
        type: 'SYSTEM_ERROR',
        severity: utilizationPercent > 95 ? 'CRITICAL' : 'HIGH',
        source: 'SecurityMonitor',
        details: {
          resourceType,
          usage,
          limit,
          utilizationPercent
        }
      });
    }
  }

  /**
   * Flushes buffered events to CloudWatch
   */
  private async flushMetrics(): Promise<void> {
    if (this.eventBuffer.length === 0) {
      return;
    }

    try {
      // Group events by type and severity
      const eventCounts = this.groupEventCounts();
      
      // Send metrics to CloudWatch
      const metricData: MetricDatum[] = [];
      
      for (const [key, count] of Object.entries(eventCounts)) {
        const [type, severity] = key.split('|');
        metricData.push({
          MetricName: 'SecurityEvents',
          Value: count,
          Unit: 'Count',
          Timestamp: new Date(),
          Dimensions: [
            { Name: 'EventType', Value: type },
            { Name: 'Severity', Value: severity }
          ]
        });
      }

      if (metricData.length > 0) {
        const command = new PutMetricDataCommand({
          Namespace: this.config.cloudWatchNamespace,
          MetricData: metricData
        });

        await this.cloudWatchClient.send(command);
      }

      // Check for alert thresholds
      await this.checkAlertThresholds(eventCounts);

      // Clear buffer
      this.eventBuffer = [];
      this.lastFlush = Date.now();

    } catch (error) {
      console.error('Failed to flush security metrics:', error);
    }
  }

  /**
   * For tests: allow explicit cleanup of background timer
   */
  public dispose(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = undefined;
    }
  }

  private groupEventCounts(): Record<string, number> {
    const counts: Record<string, number> = {};
    
    for (const event of this.eventBuffer) {
      const key = `${event.type}|${event.severity}`;
      counts[key] = (counts[key] || 0) + 1;
    }
    
    return counts;
  }

  private async checkAlertThresholds(eventCounts: Record<string, number>): Promise<void> {
    const now = Date.now();
    const hourAgo = now - 3600000; // 1 hour
    const dayAgo = now - 86400000; // 1 day
    const minuteAgo = now - 60000; // 1 minute

    // Filter events by time window
    const recentEvents = this.eventBuffer.filter(event => event.timestamp > hourAgo);
    const dailyEvents = this.eventBuffer.filter(event => event.timestamp > dayAgo);
    const minuteEvents = this.eventBuffer.filter(event => event.timestamp > minuteAgo);

    // Check thresholds
    const suspiciousInputs = recentEvents.filter(e => e.type === 'SUSPICIOUS_INPUT').length;
    const rateLimitExceeded = recentEvents.filter(e => e.type === 'RATE_LIMIT_EXCEEDED').length;
    const dangerousCode = dailyEvents.filter(e => e.type === 'DANGEROUS_CODE_GENERATED').length;
    const systemErrors = minuteEvents.filter(e => e.type === 'SYSTEM_ERROR').length;

    // Send alerts if thresholds exceeded
    if (suspiciousInputs >= this.config.alertThresholds.suspiciousInputsPerHour) {
      await this.sendThresholdAlert('SUSPICIOUS_INPUT', suspiciousInputs, 'hour');
    }

    if (rateLimitExceeded >= this.config.alertThresholds.rateLimitExceededPerHour) {
      await this.sendThresholdAlert('RATE_LIMIT_EXCEEDED', rateLimitExceeded, 'hour');
    }

    if (dangerousCode >= this.config.alertThresholds.dangerousCodeGeneratedPerDay) {
      await this.sendThresholdAlert('DANGEROUS_CODE_GENERATED', dangerousCode, 'day');
    }

    if (systemErrors >= this.config.alertThresholds.systemErrorsPerMinute) {
      await this.sendThresholdAlert('SYSTEM_ERROR', systemErrors, 'minute');
    }
  }

  private async sendAlert(event: SecurityEvent): Promise<void> {
    if (!this.config.snsTopicArn) {
      console.warn('SNS topic not configured, skipping alert');
      return;
    }

    try {
      const message = {
        eventType: event.type,
        severity: event.severity,
        source: event.source,
        timestamp: new Date(event.timestamp).toISOString(),
        details: event.details,
        sessionId: event.sessionId,
        userIdentifier: event.userIdentifier
      };

      const command = new PublishCommand({
        TopicArn: this.config.snsTopicArn,
        Subject: `Morpheus Security Alert: ${event.type} [${event.severity}]`,
        Message: JSON.stringify(message, null, 2)
      });

      await this.snsClient.send(command);
    } catch (error) {
      console.error('Failed to send security alert:', error);
    }
  }

  private async sendThresholdAlert(eventType: string, count: number, timeWindow: string): Promise<void> {
    const alertEvent: SecurityEvent = {
      type: 'SYSTEM_ERROR',
      severity: 'CRITICAL',
      source: 'SecurityMonitor',
      details: {
        message: `Threshold exceeded for ${eventType}`,
        count,
        timeWindow,
        threshold: this.config.alertThresholds
      },
      timestamp: Date.now()
    };

    this.eventBuffer.push(alertEvent);

    console.warn('Security threshold exceeded', {
      eventType,
      count,
      timeWindow
    });

    await this.sendAlert(alertEvent);
  }

  /**
   * Gets security metrics summary
   */
  getSecuritySummary(): any {
    const now = Date.now();
    const hourAgo = now - 3600000;
    const dayAgo = now - 86400000;

    const recentEvents = this.eventBuffer.filter(event => event.timestamp > hourAgo);
    const dailyEvents = this.eventBuffer.filter(event => event.timestamp > dayAgo);

    return {
      lastHour: {
        total: recentEvents.length,
        byType: this.groupByType(recentEvents),
        bySeverity: this.groupBySeverity(recentEvents)
      },
      lastDay: {
        total: dailyEvents.length,
        byType: this.groupByType(dailyEvents),
        bySeverity: this.groupBySeverity(dailyEvents)
      },
      bufferSize: this.eventBuffer.length,
      lastFlush: new Date(this.lastFlush).toISOString()
    };
  }

  private groupByType(events: SecurityEvent[]): Record<string, number> {
    const groups: Record<string, number> = {};
    for (const event of events) {
      groups[event.type] = (groups[event.type] || 0) + 1;
    }
    return groups;
  }

  private groupBySeverity(events: SecurityEvent[]): Record<string, number> {
    const groups: Record<string, number> = {};
    for (const event of events) {
      groups[event.severity] = (groups[event.severity] || 0) + 1;
    }
    return groups;
  }
}