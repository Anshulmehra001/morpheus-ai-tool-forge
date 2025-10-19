import { DynamoDBClient, GetItemCommand, PutItemCommand, UpdateItemCommand } from '@aws-sdk/client-dynamodb';

export interface RateLimitConfig {
  maxRequestsPerMinute: number;
  maxRequestsPerHour: number;
  maxRequestsPerDay: number;
  maxToolGenerationsPerDay: number;
  maxConcurrentForgeOperations: number;
}

export interface RateLimitResult {
  allowed: boolean;
  reason?: string;
  retryAfter?: number; // seconds
  remainingRequests?: number;
}

/**
 * Rate limiting service to prevent abuse of tool generation
 */
export class RateLimiter {
  private dynamoClient: DynamoDBClient;
  private tableName: string;
  private config: RateLimitConfig;

  constructor(
    dynamoClient: DynamoDBClient,
    tableName: string,
    config: RateLimitConfig = {
      maxRequestsPerMinute: 10,
      maxRequestsPerHour: 100,
      maxRequestsPerDay: 500,
      maxToolGenerationsPerDay: 20,
      maxConcurrentForgeOperations: 3
    }
  ) {
    this.dynamoClient = dynamoClient;
    this.tableName = tableName;
    this.config = config;
  }

  /**
   * Minimal marshalling helpers to avoid depending on @aws-sdk/util-dynamodb
   * Only supports simple string and number values used in this service.
   */
  private marshalKey(obj: Record<string, string>): Record<string, { S: string }> {
    const out: Record<string, { S: string }> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = { S: String(v) };
    }
    return out;
  }

  private marshalValues(obj: Record<string, string | number>): Record<string, { S?: string; N?: string }> {
    const out: Record<string, { S?: string; N?: string }> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'number') {
        out[k] = { N: String(v) };
      } else {
        out[k] = { S: String(v) };
      }
    }
    return out;
  }

  // Very small unmarshal for numbers (N) and strings (S)
  private unmarshal(item: Record<string, any>): any {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(item || {})) {
      if (v && typeof v === 'object') {
        if ('N' in v) out[k] = Number((v as any).N);
        else if ('S' in v) out[k] = String((v as any).S);
        else out[k] = v;
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  /**
   * Checks if a request is allowed based on rate limits
   */
  async checkRateLimit(identifier: string, operation: 'request' | 'tool_generation' | 'forge_operation'): Promise<RateLimitResult> {
    const now = Date.now();
    const currentMinute = Math.floor(now / 60000);
    const currentHour = Math.floor(now / 3600000);
    const currentDay = Math.floor(now / 86400000);

    try {
      // Get current rate limit data
      const rateLimitData = await this.getRateLimitData(identifier);

      // Check different time windows based on operation type
      switch (operation) {
        case 'request':
          return this.checkRequestLimits(rateLimitData, currentMinute, currentHour, currentDay, identifier);
        
        case 'tool_generation':
          return this.checkToolGenerationLimits(rateLimitData, currentDay, identifier);
        
        case 'forge_operation':
          return this.checkForgeOperationLimits(rateLimitData, identifier);
        
        default:
          return { allowed: false, reason: 'Invalid operation type' };
      }
    } catch (error) {
      console.error('Rate limit check failed:', error);
      // Fail open for availability, but log the error
      return { allowed: true };
    }
  }

  /**
   * Records a successful operation for rate limiting
   */
  async recordOperation(identifier: string, operation: 'request' | 'tool_generation' | 'forge_start' | 'forge_end'): Promise<void> {
    const now = Date.now();
    const currentMinute = Math.floor(now / 60000);
    const currentHour = Math.floor(now / 3600000);
    const currentDay = Math.floor(now / 86400000);

    try {
      await this.updateRateLimitData(identifier, operation, currentMinute, currentHour, currentDay);
    } catch (error) {
      console.error('Failed to record operation:', error);
      // Don't throw - rate limiting failures shouldn't break the main flow
    }
  }

  private async getRateLimitData(identifier: string): Promise<any> {
    const command = new GetItemCommand({
      TableName: this.tableName,
      Key: this.marshalKey({
        PK: `RATE_LIMIT#${identifier}`,
        SK: 'CURRENT'
      })
    });

    const result = await this.dynamoClient.send(command);
    
    if (!result.Item) {
      return {
        identifier,
        requestsThisMinute: 0,
        requestsThisHour: 0,
        requestsThisDay: 0,
        toolGenerationsThisDay: 0,
        concurrentForgeOperations: 0,
        lastMinute: 0,
        lastHour: 0,
        lastDay: 0
      };
    }

    return this.unmarshal(result.Item as Record<string, any>);
  }

  private async checkRequestLimits(
    data: any,
    currentMinute: number,
    currentHour: number,
    currentDay: number,
    identifier: string
  ): Promise<RateLimitResult> {
    // Reset counters if time windows have passed
    if (data.lastMinute !== currentMinute) {
      data.requestsThisMinute = 0;
    }
    if (data.lastHour !== currentHour) {
      data.requestsThisHour = 0;
    }
    if (data.lastDay !== currentDay) {
      data.requestsThisDay = 0;
    }

    // Check minute limit
    if (data.requestsThisMinute >= this.config.maxRequestsPerMinute) {
      return {
        allowed: false,
        reason: 'Rate limit exceeded: too many requests per minute',
        retryAfter: 60 - (Date.now() % 60000) / 1000,
        remainingRequests: 0
      };
    }

    // Check hour limit
    if (data.requestsThisHour >= this.config.maxRequestsPerHour) {
      return {
        allowed: false,
        reason: 'Rate limit exceeded: too many requests per hour',
        retryAfter: 3600 - (Date.now() % 3600000) / 1000,
        remainingRequests: 0
      };
    }

    // Check day limit
    if (data.requestsThisDay >= this.config.maxRequestsPerDay) {
      return {
        allowed: false,
        reason: 'Rate limit exceeded: too many requests per day',
        retryAfter: 86400 - (Date.now() % 86400000) / 1000,
        remainingRequests: 0
      };
    }

    return {
      allowed: true,
      remainingRequests: Math.min(
        this.config.maxRequestsPerMinute - data.requestsThisMinute,
        this.config.maxRequestsPerHour - data.requestsThisHour,
        this.config.maxRequestsPerDay - data.requestsThisDay
      )
    };
  }

  private async checkToolGenerationLimits(
    data: any,
    currentDay: number,
    identifier: string
  ): Promise<RateLimitResult> {
    // Reset counter if day has passed
    if (data.lastDay !== currentDay) {
      data.toolGenerationsThisDay = 0;
    }

    if (data.toolGenerationsThisDay >= this.config.maxToolGenerationsPerDay) {
      return {
        allowed: false,
        reason: 'Rate limit exceeded: too many tool generations per day',
        retryAfter: 86400 - (Date.now() % 86400000) / 1000,
        remainingRequests: 0
      };
    }

    return {
      allowed: true,
      remainingRequests: this.config.maxToolGenerationsPerDay - data.toolGenerationsThisDay
    };
  }

  private async checkForgeOperationLimits(data: any, identifier: string): Promise<RateLimitResult> {
    if (data.concurrentForgeOperations >= this.config.maxConcurrentForgeOperations) {
      return {
        allowed: false,
        reason: 'Rate limit exceeded: too many concurrent forge operations',
        retryAfter: 300, // Suggest retry in 5 minutes
        remainingRequests: 0
      };
    }

    return {
      allowed: true,
      remainingRequests: this.config.maxConcurrentForgeOperations - data.concurrentForgeOperations
    };
  }

  private async updateRateLimitData(
    identifier: string,
    operation: string,
    currentMinute: number,
    currentHour: number,
    currentDay: number
  ): Promise<void> {
    const updateExpressions: string[] = [];
    const expressionAttributeValues: any = {};
    const expressionAttributeNames: any = {};

    // Build update expression based on operation
    switch (operation) {
      case 'request':
        updateExpressions.push(
          '#requestsThisMinute = if_not_exists(#requestsThisMinute, :zero) + :one',
          '#requestsThisHour = if_not_exists(#requestsThisHour, :zero) + :one',
          '#requestsThisDay = if_not_exists(#requestsThisDay, :zero) + :one',
          '#lastMinute = :currentMinute',
          '#lastHour = :currentHour',
          '#lastDay = :currentDay'
        );
        break;

      case 'tool_generation':
        updateExpressions.push(
          '#toolGenerationsThisDay = if_not_exists(#toolGenerationsThisDay, :zero) + :one',
          '#lastDay = :currentDay'
        );
        break;

      case 'forge_start':
        updateExpressions.push(
          '#concurrentForgeOperations = if_not_exists(#concurrentForgeOperations, :zero) + :one'
        );
        break;

      case 'forge_end':
        updateExpressions.push(
          '#concurrentForgeOperations = if_not_exists(#concurrentForgeOperations, :one) - :one'
        );
        break;
    }

    // Set attribute names and values
    expressionAttributeNames['#requestsThisMinute'] = 'requestsThisMinute';
    expressionAttributeNames['#requestsThisHour'] = 'requestsThisHour';
    expressionAttributeNames['#requestsThisDay'] = 'requestsThisDay';
    expressionAttributeNames['#toolGenerationsThisDay'] = 'toolGenerationsThisDay';
    expressionAttributeNames['#concurrentForgeOperations'] = 'concurrentForgeOperations';
    expressionAttributeNames['#lastMinute'] = 'lastMinute';
    expressionAttributeNames['#lastHour'] = 'lastHour';
    expressionAttributeNames['#lastDay'] = 'lastDay';

    expressionAttributeValues[':zero'] = 0;
    expressionAttributeValues[':one'] = 1;
    expressionAttributeValues[':currentMinute'] = currentMinute;
    expressionAttributeValues[':currentHour'] = currentHour;
    expressionAttributeValues[':currentDay'] = currentDay;

    const command = new UpdateItemCommand({
      TableName: this.tableName,
      Key: this.marshalKey({
        PK: `RATE_LIMIT#${identifier}`,
        SK: 'CURRENT'
      }),
      UpdateExpression: `SET ${updateExpressions.join(', ')}`,
      ExpressionAttributeNames: expressionAttributeNames,
  // Cast due to lightweight marshal implementation
  ExpressionAttributeValues: this.marshalValues(expressionAttributeValues) as any
    });

    await this.dynamoClient.send(command);
  }

  /**
   * Gets current rate limit status for monitoring
   */
  async getRateLimitStatus(identifier: string): Promise<any> {
    return this.getRateLimitData(identifier);
  }

  /**
   * Resets rate limits for an identifier (admin function)
   */
  async resetRateLimits(identifier: string): Promise<void> {
    const command = new PutItemCommand({
      TableName: this.tableName,
      Item: this.marshalValues({
        PK: `RATE_LIMIT#${identifier}`,
        SK: 'CURRENT',
        identifier,
        requestsThisMinute: 0,
        requestsThisHour: 0,
        requestsThisDay: 0,
        toolGenerationsThisDay: 0,
        concurrentForgeOperations: 0,
        lastMinute: 0,
        lastHour: 0,
        lastDay: 0,
        resetAt: Date.now()
      }) as any
    });

    await this.dynamoClient.send(command);
  }
}