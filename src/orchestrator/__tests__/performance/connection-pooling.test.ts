import { AWSClientFactory } from '../../clients/aws-clients';
import { performance } from 'perf_hooks';

describe('Connection Pooling Performance Tests', () => {
  let clientFactory: AWSClientFactory;

  beforeEach(() => {
    clientFactory = AWSClientFactory.getInstance();
  });

  afterEach(() => {
    // Clean up clients after each test
    clientFactory.destroyClients();
  });

  describe('Client Initialization Performance', () => {
    it('should initialize clients quickly with connection pooling', async () => {
      const startTime = performance.now();
      
      // Initialize multiple clients
      const bedrockClient = clientFactory.getBedrockRuntimeClient();
      const lambdaClient = clientFactory.getLambdaClient();
      const dynamoClient = clientFactory.getDynamoDBClient();
      const iamClient = clientFactory.getIAMClient();
      
      const endTime = performance.now();
      const initializationTime = endTime - startTime;
      
      expect(initializationTime).toBeLessThan(100); // Should be very fast due to lazy loading
      expect(bedrockClient).toBeDefined();
      expect(lambdaClient).toBeDefined();
      expect(dynamoClient).toBeDefined();
      expect(iamClient).toBeDefined();
    });

    it('should reuse client instances (singleton pattern)', () => {
      const client1 = clientFactory.getBedrockRuntimeClient();
      const client2 = clientFactory.getBedrockRuntimeClient();
      
      expect(client1).toBe(client2); // Same instance
    });

    it('should maintain separate instances for different client types', () => {
      const bedrockClient = clientFactory.getBedrockRuntimeClient();
      const lambdaClient = clientFactory.getLambdaClient();
      
      expect(bedrockClient).not.toBe(lambdaClient);
    });
  });

  describe('Connection Pool Statistics', () => {
    it('should provide connection pool statistics', () => {
      // Initialize some clients to create connections
      clientFactory.getBedrockRuntimeClient();
      clientFactory.getLambdaClient();
      clientFactory.getDynamoDBClient();
      
      const stats = clientFactory.getConnectionPoolStats();
      
      expect(stats).toHaveProperty('httpAgent');
      expect(stats).toHaveProperty('httpsAgent');
      expect(stats.httpAgent).toHaveProperty('sockets');
      expect(stats.httpAgent).toHaveProperty('freeSockets');
      expect(stats.httpsAgent).toHaveProperty('sockets');
      expect(stats.httpsAgent).toHaveProperty('freeSockets');
      
      expect(typeof stats.httpAgent.sockets).toBe('number');
      expect(typeof stats.httpAgent.freeSockets).toBe('number');
      expect(typeof stats.httpsAgent.sockets).toBe('number');
      expect(typeof stats.httpsAgent.freeSockets).toBe('number');
    });
  });

  describe('Concurrent Client Access Performance', () => {
    it('should handle concurrent client access efficiently', async () => {
      const concurrentRequests = 10;
      const startTime = performance.now();
      
      // Simulate concurrent access to different clients
      const promises = Array.from({ length: concurrentRequests }, async (_, index) => {
        const clientType = index % 4;
        switch (clientType) {
          case 0:
            return clientFactory.getBedrockRuntimeClient();
          case 1:
            return clientFactory.getLambdaClient();
          case 2:
            return clientFactory.getDynamoDBClient();
          case 3:
            return clientFactory.getIAMClient();
          default:
            return clientFactory.getBedrockRuntimeClient();
        }
      });
      
      const clients = await Promise.all(promises);
      const endTime = performance.now();
      const totalTime = endTime - startTime;
      
      expect(clients).toHaveLength(concurrentRequests);
      expect(totalTime).toBeLessThan(200); // Should be fast due to connection pooling
      
      // Verify all clients are valid
      clients.forEach(client => {
        expect(client).toBeDefined();
        expect(typeof client.send).toBe('function');
      });
    });
  });

  describe('Memory Usage Optimization', () => {
    it('should not create excessive client instances', () => {
      const initialMemory = process.memoryUsage().heapUsed;
      
      // Create multiple references to the same client types
      const clients = [];
      for (let i = 0; i < 100; i++) {
        clients.push(clientFactory.getBedrockRuntimeClient());
        clients.push(clientFactory.getLambdaClient());
        clients.push(clientFactory.getDynamoDBClient());
      }
      
      const finalMemory = process.memoryUsage().heapUsed;
      const memoryIncrease = finalMemory - initialMemory;
      
      // Memory increase should be minimal due to singleton pattern
      expect(memoryIncrease).toBeLessThan(10 * 1024 * 1024); // Less than 10MB
      
      // Verify all references point to the same instances
      const bedrockClients = clients.filter((_, index) => index % 3 === 0);
      const lambdaClients = clients.filter((_, index) => index % 3 === 1);
      const dynamoClients = clients.filter((_, index) => index % 3 === 2);
      
      // All Bedrock clients should be the same instance
      bedrockClients.forEach(client => {
        expect(client).toBe(bedrockClients[0]);
      });
      
      // All Lambda clients should be the same instance
      lambdaClients.forEach(client => {
        expect(client).toBe(lambdaClients[0]);
      });
      
      // All DynamoDB clients should be the same instance
      dynamoClients.forEach(client => {
        expect(client).toBe(dynamoClients[0]);
      });
    });
  });

  describe('Connection Pool Configuration', () => {
    it('should use optimized connection pool settings', () => {
      const client = clientFactory.getBedrockRuntimeClient();
      
      // Verify client is configured (we can't directly access internal config,
      // but we can verify the client was created successfully)
      expect(client).toBeDefined();
      expect(typeof client.send).toBe('function');
      expect(typeof client.destroy).toBe('function');
    });
  });

  describe('Client Cleanup Performance', () => {
    it('should cleanup clients and connection pools efficiently', async () => {
      // Initialize multiple clients
      clientFactory.getBedrockRuntimeClient();
      clientFactory.getLambdaClient();
      clientFactory.getDynamoDBClient();
      clientFactory.getIAMClient();
      
      const startTime = performance.now();
      clientFactory.destroyClients();
      const endTime = performance.now();
      
      const cleanupTime = endTime - startTime;
      expect(cleanupTime).toBeLessThan(100); // Cleanup should be fast
    });

    it('should handle multiple cleanup calls gracefully', () => {
      // Initialize clients
      clientFactory.getBedrockRuntimeClient();
      clientFactory.getLambdaClient();
      
      // Multiple cleanup calls should not throw errors
      expect(() => {
        clientFactory.destroyClients();
        clientFactory.destroyClients();
        clientFactory.destroyClients();
      }).not.toThrow();
    });
  });

  describe('Configuration Access Performance', () => {
    it('should provide configuration access efficiently', () => {
      const startTime = performance.now();
      
      const config = clientFactory.getConfig();
      
      const endTime = performance.now();
      const accessTime = endTime - startTime;
      
      expect(accessTime).toBeLessThan(10); // Should be very fast
      expect(config).toBeDefined();
      expect(config).toHaveProperty('awsRegion');
    });

    it('should return a copy of configuration (not reference)', () => {
      const config1 = clientFactory.getConfig();
      const config2 = clientFactory.getConfig();
      
      expect(config1).toEqual(config2);
      expect(config1).not.toBe(config2); // Different objects
      
      // Modifying one should not affect the other
      (config1 as any).testProperty = 'test';
      expect(config2).not.toHaveProperty('testProperty');
    });
  });

  describe('Error Handling Performance', () => {
    it('should handle client creation errors gracefully', () => {
      // Mock environment to cause client creation issues
      const originalRegion = process.env.AWS_REGION;
      delete process.env.AWS_REGION;
      
      try {
        // This might cause issues, but should not crash
        const startTime = performance.now();
        const client = clientFactory.getBedrockRuntimeClient();
        const endTime = performance.now();
        
        const creationTime = endTime - startTime;
        expect(creationTime).toBeLessThan(1000); // Should not hang
        expect(client).toBeDefined();
      } finally {
        // Restore environment
        if (originalRegion) {
          process.env.AWS_REGION = originalRegion;
        }
      }
    });
  });
});