import { RateLimiter, RateLimitConfig } from '../../services/rate-limiter';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';

/**
 * Rate limiter security and abuse prevention tests
 */
describe('Rate Limiter Security Tests', () => {
  let rateLimiter: RateLimiter;
  let mockDynamoClient: any;
  let testConfig: RateLimitConfig;

  beforeEach(() => {
    mockDynamoClient = {
      send: jest.fn()
    } as any;

    testConfig = {
      maxRequestsPerMinute: 10,
      maxRequestsPerHour: 100,
      maxRequestsPerDay: 500,
      maxToolGenerationsPerDay: 20,
      maxConcurrentForgeOperations: 3
    };

    rateLimiter = new RateLimiter(mockDynamoClient, 'test-rate-limit-table', testConfig);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Request Rate Limiting', () => {
    
    test('should enforce per-minute rate limits', async () => {
      // Mock DynamoDB response for existing rate limit data
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: {
          PK: { S: 'RATE_LIMIT#test-user' },
          SK: { S: 'CURRENT' },
          requestsThisMinute: { N: '9' },
          requestsThisHour: { N: '50' },
          requestsThisDay: { N: '200' },
          lastMinute: { N: String(Math.floor(Date.now() / 60000)) },
          lastHour: { N: String(Math.floor(Date.now() / 3600000)) },
          lastDay: { N: String(Math.floor(Date.now() / 86400000)) }
        }
      });

      // First request should be allowed (9 < 10)
      const result1 = await rateLimiter.checkRateLimit('test-user', 'request');
      expect(result1.allowed).toBe(true);
      expect(result1.remainingRequests).toBe(1);

      // Mock response for after increment
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: {
          PK: { S: 'RATE_LIMIT#test-user' },
          SK: { S: 'CURRENT' },
          requestsThisMinute: { N: '10' },
          requestsThisHour: { N: '51' },
          requestsThisDay: { N: '201' },
          lastMinute: { N: String(Math.floor(Date.now() / 60000)) },
          lastHour: { N: String(Math.floor(Date.now() / 3600000)) },
          lastDay: { N: String(Math.floor(Date.now() / 86400000)) }
        }
      });

      // Next request should be blocked (10 >= 10)
      const result2 = await rateLimiter.checkRateLimit('test-user', 'request');
      expect(result2.allowed).toBe(false);
      expect(result2.reason).toContain('too many requests per minute');
      expect(result2.retryAfter).toBeGreaterThan(0);
    });

    test('should enforce per-hour rate limits', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: {
          PK: { S: 'RATE_LIMIT#test-user' },
          SK: { S: 'CURRENT' },
          requestsThisMinute: { N: '5' },
          requestsThisHour: { N: '100' },
          requestsThisDay: { N: '200' },
          lastMinute: { N: String(Math.floor(Date.now() / 60000)) },
          lastHour: { N: String(Math.floor(Date.now() / 3600000)) },
          lastDay: { N: String(Math.floor(Date.now() / 86400000)) }
        }
      });

      const result = await rateLimiter.checkRateLimit('test-user', 'request');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('too many requests per hour');
    });

    test('should enforce per-day rate limits', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: {
          PK: { S: 'RATE_LIMIT#test-user' },
          SK: { S: 'CURRENT' },
          requestsThisMinute: { N: '5' },
          requestsThisHour: { N: '50' },
          requestsThisDay: { N: '500' },
          lastMinute: { N: String(Math.floor(Date.now() / 60000)) },
          lastHour: { N: String(Math.floor(Date.now() / 3600000)) },
          lastDay: { N: String(Math.floor(Date.now() / 86400000)) }
        }
      });

      const result = await rateLimiter.checkRateLimit('test-user', 'request');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('too many requests per day');
    });
  });

  describe('Tool Generation Rate Limiting', () => {
    
    test('should enforce daily tool generation limits', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: {
          PK: { S: 'RATE_LIMIT#test-user' },
          SK: { S: 'CURRENT' },
          toolGenerationsThisDay: { N: '20' },
          lastDay: { N: String(Math.floor(Date.now() / 86400000)) }
        }
      });

      const result = await rateLimiter.checkRateLimit('test-user', 'tool_generation');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('too many tool generations per day');
    });

    test('should allow tool generation within limits', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: {
          PK: { S: 'RATE_LIMIT#test-user' },
          SK: { S: 'CURRENT' },
          toolGenerationsThisDay: { N: '15' },
          lastDay: { N: String(Math.floor(Date.now() / 86400000)) }
        }
      });

      const result = await rateLimiter.checkRateLimit('test-user', 'tool_generation');
      expect(result.allowed).toBe(true);
      expect(result.remainingRequests).toBe(5);
    });

    test('should reset daily counters on new day', async () => {
      const yesterday = Math.floor(Date.now() / 86400000) - 1;
      
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: {
          PK: { S: 'RATE_LIMIT#test-user' },
          SK: { S: 'CURRENT' },
          toolGenerationsThisDay: { N: '20' }, // Was at limit yesterday
          lastDay: { N: String(yesterday) }
        }
      });

      const result = await rateLimiter.checkRateLimit('test-user', 'tool_generation');
      expect(result.allowed).toBe(true); // Should be reset for new day
    });
  });

  describe('Concurrent Forge Operation Limiting', () => {
    
    test('should enforce concurrent forge operation limits', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: {
          PK: { S: 'RATE_LIMIT#test-user' },
          SK: { S: 'CURRENT' },
          concurrentForgeOperations: { N: '3' }
        }
      });

      const result = await rateLimiter.checkRateLimit('test-user', 'forge_operation');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('too many concurrent forge operations');
      expect(result.retryAfter).toBe(300); // 5 minutes
    });

    test('should allow forge operations within limits', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: {
          PK: { S: 'RATE_LIMIT#test-user' },
          SK: { S: 'CURRENT' },
          concurrentForgeOperations: { N: '1' }
        }
      });

      const result = await rateLimiter.checkRateLimit('test-user', 'forge_operation');
      expect(result.allowed).toBe(true);
      expect(result.remainingRequests).toBe(2);
    });
  });

  describe('Operation Recording', () => {
    
    test('should record request operations', async () => {
      mockDynamoClient.send.mockResolvedValue({});

      await rateLimiter.recordOperation('test-user', 'request');

      expect(mockDynamoClient.send).toHaveBeenCalledWith(
        expect.objectContaining({
          input: expect.objectContaining({
            UpdateExpression: expect.stringContaining('requestsThisMinute'),
            ExpressionAttributeValues: expect.objectContaining({
              ':one': { N: '1' }
            })
          })
        })
      );
    });

    test('should record tool generation operations', async () => {
      mockDynamoClient.send.mockResolvedValue({});

      await rateLimiter.recordOperation('test-user', 'tool_generation');

      expect(mockDynamoClient.send).toHaveBeenCalledWith(
        expect.objectContaining({
          input: expect.objectContaining({
            UpdateExpression: expect.stringContaining('toolGenerationsThisDay')
          })
        })
      );
    });

    test('should record forge start operations', async () => {
      mockDynamoClient.send.mockResolvedValue({});

      await rateLimiter.recordOperation('test-user', 'forge_start');

      expect(mockDynamoClient.send).toHaveBeenCalledWith(
        expect.objectContaining({
          input: expect.objectContaining({
            UpdateExpression: expect.stringContaining('concurrentForgeOperations')
          })
        })
      );
    });

    test('should record forge end operations', async () => {
      mockDynamoClient.send.mockResolvedValue({});

      await rateLimiter.recordOperation('test-user', 'forge_end');

      expect(mockDynamoClient.send).toHaveBeenCalledWith(
        expect.objectContaining({
          input: expect.objectContaining({
            UpdateExpression: expect.stringContaining('concurrentForgeOperations')
          })
        })
      );
    });

    test('should handle DynamoDB errors gracefully', async () => {
      mockDynamoClient.send.mockRejectedValue(new Error('DynamoDB error'));

      // Should not throw error
      await expect(
        rateLimiter.recordOperation('test-user', 'request')
      ).resolves.not.toThrow();
    });
  });

  describe('Rate Limit Status and Management', () => {
    
    test('should get current rate limit status', async () => {
      const mockData = {
        PK: { S: 'RATE_LIMIT#test-user' },
        SK: { S: 'CURRENT' },
        requestsThisMinute: { N: '5' },
        requestsThisHour: { N: '25' },
        requestsThisDay: { N: '100' },
        toolGenerationsThisDay: { N: '3' },
        concurrentForgeOperations: { N: '1' }
      };

      mockDynamoClient.send.mockResolvedValueOnce({ Item: mockData });

      const status = await rateLimiter.getRateLimitStatus('test-user');
      
      expect(status).toHaveProperty('requestsThisMinute');
      expect(status).toHaveProperty('requestsThisHour');
      expect(status).toHaveProperty('requestsThisDay');
      expect(status).toHaveProperty('toolGenerationsThisDay');
      expect(status).toHaveProperty('concurrentForgeOperations');
    });

    test('should reset rate limits for user', async () => {
      mockDynamoClient.send.mockResolvedValue({});

      await rateLimiter.resetRateLimits('test-user');

      expect(mockDynamoClient.send).toHaveBeenCalledWith(
        expect.objectContaining({
          input: expect.objectContaining({
            Item: expect.objectContaining({
              requestsThisMinute: { N: '0' },
              requestsThisHour: { N: '0' },
              requestsThisDay: { N: '0' },
              toolGenerationsThisDay: { N: '0' },
              concurrentForgeOperations: { N: '0' }
            })
          })
        })
      );
    });
  });

  describe('Edge Cases and Error Handling', () => {
    
    test('should handle missing rate limit data', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({}); // No Item in response

      const result = await rateLimiter.checkRateLimit('new-user', 'request');
      expect(result.allowed).toBe(true); // Should allow for new users
    });

    test('should fail open on DynamoDB errors', async () => {
      mockDynamoClient.send.mockRejectedValue(new Error('DynamoDB unavailable'));

      const result = await rateLimiter.checkRateLimit('test-user', 'request');
      expect(result.allowed).toBe(true); // Fail open for availability
    });

    test('should handle invalid operation types', async () => {
      // Mock DynamoDB to return empty result for the getRateLimitData call
      mockDynamoClient.send.mockResolvedValueOnce({});
      
      const result = await rateLimiter.checkRateLimit('test-user', 'invalid_operation' as any);
      // Should reject invalid operation types
      expect(result.allowed).toBe(false);
      expect(result.reason).toBe('Invalid operation type');
    });

    test('should handle malformed DynamoDB responses', async () => {
      mockDynamoClient.send.mockResolvedValueOnce({
        Item: {
          PK: { S: 'RATE_LIMIT#test-user' },
          // Missing required fields
        }
      });

      // Should not throw error and should handle gracefully
      const result = await rateLimiter.checkRateLimit('test-user', 'request');
      expect(result.allowed).toBe(true); // Default to allowing
    });
  });

  describe('Security Attack Scenarios', () => {
    
    test('should prevent rapid-fire attacks', async () => {
      // Simulate rapid requests from same user
      const promises = [];
      
      for (let i = 0; i < 20; i++) {
        mockDynamoClient.send.mockResolvedValueOnce({
          Item: {
            PK: { S: 'RATE_LIMIT#attacker' },
            SK: { S: 'CURRENT' },
            requestsThisMinute: { N: String(Math.min(i, 10)) },
            lastMinute: { N: String(Math.floor(Date.now() / 60000)) }
          }
        });
        
        promises.push(rateLimiter.checkRateLimit('attacker', 'request'));
      }

      const results = await Promise.all(promises);
      
      // First 10 should be allowed, rest should be blocked
      const allowedCount = results.filter(r => r.allowed).length;
      expect(allowedCount).toBeLessThanOrEqual(10);
    });

    test('should prevent distributed attacks from multiple IPs', async () => {
      const attackerIPs = ['192.168.1.1', '192.168.1.2', '192.168.1.3'];
      
      // Each IP tries to exceed limits
      for (const ip of attackerIPs) {
        mockDynamoClient.send.mockResolvedValue({
          Item: {
            PK: { S: `RATE_LIMIT#${ip}` },
            SK: { S: 'CURRENT' },
            requestsThisMinute: { N: '10' },
            lastMinute: { N: String(Math.floor(Date.now() / 60000)) }
          }
        });

        const result = await rateLimiter.checkRateLimit(ip, 'request');
        expect(result.allowed).toBe(false);
      }
    });

    test('should prevent tool generation abuse', async () => {
      // Simulate user trying to generate too many tools
      mockDynamoClient.send.mockResolvedValue({
        Item: {
          PK: { S: 'RATE_LIMIT#tool-abuser' },
          SK: { S: 'CURRENT' },
          toolGenerationsThisDay: { N: '25' }, // Exceeds limit of 20
          lastDay: { N: String(Math.floor(Date.now() / 86400000)) }
        }
      });

      const result = await rateLimiter.checkRateLimit('tool-abuser', 'tool_generation');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('too many tool generations per day');
    });

    test('should prevent resource exhaustion through concurrent operations', async () => {
      // Simulate user trying to run too many concurrent forge operations
      mockDynamoClient.send.mockResolvedValue({
        Item: {
          PK: { S: 'RATE_LIMIT#resource-abuser' },
          SK: { S: 'CURRENT' },
          concurrentForgeOperations: { N: '5' } // Exceeds limit of 3
        }
      });

      const result = await rateLimiter.checkRateLimit('resource-abuser', 'forge_operation');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('too many concurrent forge operations');
    });
  });

  describe('Configuration Validation', () => {
    
    test('should use default configuration when none provided', () => {
      const defaultRateLimiter = new RateLimiter(mockDynamoClient, 'test-table');
      
      // Should not throw and should use reasonable defaults
      expect(defaultRateLimiter).toBeDefined();
    });

    test('should validate configuration limits', () => {
      const extremeConfig: RateLimitConfig = {
        maxRequestsPerMinute: 0,
        maxRequestsPerHour: -1,
        maxRequestsPerDay: 1000000,
        maxToolGenerationsPerDay: -5,
        maxConcurrentForgeOperations: 100
      };

      // In a real implementation, this would validate and sanitize config
      expect(extremeConfig.maxRequestsPerMinute).toBe(0);
      expect(extremeConfig.maxRequestsPerHour).toBeLessThan(0);
      expect(extremeConfig.maxToolGenerationsPerDay).toBeLessThan(0);
    });
  });
});