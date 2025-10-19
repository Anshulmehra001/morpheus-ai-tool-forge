import { PerformanceCache, CacheEntry, TemplateEntry } from '../../services/performance-cache';
import { GeneratedTool } from '../../models/interfaces';
import { performance } from 'perf_hooks';
import { AWSClientFactory } from '../../clients/aws-clients';

jest.mock('@aws-sdk/lib-dynamodb', () => {
  const actual = jest.requireActual('@aws-sdk/lib-dynamodb');
  return {
    ...actual,
    DynamoDBDocumentClient: jest.fn()
  };
});

describe('PerformanceCache', () => {
  let cache: PerformanceCache;
  let mockDynamoClient: any;
  let getInstanceSpy: jest.SpiedFunction<typeof AWSClientFactory.getInstance>;

  const mockGeneratedTool: GeneratedTool = {
    code: 'export const handler = async (event) => { return { statusCode: 200 }; };',
    schema: '{"openapi": "3.0.0", "info": {"title": "Test API"}}',
    dependencies: ['axios', 'lodash']
  };

  beforeEach(() => {
    mockDynamoClient = {
      send: jest.fn().mockResolvedValue({})
    };

    const mockClientFactory = {
      getDynamoDBDocumentClient: () => mockDynamoClient
    } as unknown as AWSClientFactory;

    getInstanceSpy = jest
      .spyOn(AWSClientFactory, 'getInstance')
      .mockReturnValue(mockClientFactory);

    cache = new PerformanceCache();
  });

  afterEach(() => {
    jest.clearAllMocks();
    getInstanceSpy.mockRestore();
  });

  describe('Cache Key Generation', () => {
    it('should generate consistent cache keys for similar tasks', () => {
      const task1 = 'Get Bitcoin price from API';
      const task2 = 'get bitcoin price from api';
      const task3 = 'Fetch Bitcoin price using API';
      
      // Access private method for testing
      const generateKey = (cache as any).generateCacheKey.bind(cache);
      
      const key1 = generateKey(task1);
      const key2 = generateKey(task2);
      const key3 = generateKey(task3);
      
      expect(key1).toBe(key2); // Case insensitive
      expect(key1).toContain('get'); // Should contain action verb
      expect(key1).toContain('bitcoin'); // Should contain domain
      expect(key1).toContain('api'); // Should contain format/method
      
      // Similar tasks should have similar keys
      expect(key3).toContain('bitcoin');
      expect(key3).toContain('api');
    });

    it('should handle edge cases in task descriptions', () => {
      const generateKey = (cache as any).generateCacheKey.bind(cache);
      
      const emptyTask = '';
      const specialChars = 'Get data!!! @#$%^&*()';
      const longTask = 'A'.repeat(1000);
      
      expect(() => generateKey(emptyTask)).not.toThrow();
      expect(() => generateKey(specialChars)).not.toThrow();
      expect(() => generateKey(longTask)).not.toThrow();
      
      const key = generateKey(specialChars);
      expect(key).toContain('get');
    });
  });

  describe('Pattern Extraction Performance', () => {
    it('should extract patterns efficiently from various task descriptions', () => {
      const extractPatterns = (cache as any).extractPatterns.bind(cache);
      
      const testCases = [
        'get weather data from api',
        'calculate bitcoin price using crypto exchange',
        'send email notification with attachment',
        'parse json response and validate schema',
        'convert xml to json format'
      ];
      
      testCases.forEach(testCase => {
        const startTime = performance.now();
        const patterns = extractPatterns(testCase);
        const endTime = performance.now();
        
        expect(endTime - startTime).toBeLessThan(10); // Should be very fast
        expect(Array.isArray(patterns)).toBe(true);
        expect(patterns.length).toBeGreaterThan(0);
      });
    });

    it('should identify domain-specific patterns correctly', () => {
      const extractPatterns = (cache as any).extractPatterns.bind(cache);
      
      const weatherTask = 'get current weather conditions';
      const cryptoTask = 'fetch bitcoin price from exchange';
      const emailTask = 'send notification email to user';
      
      const weatherPatterns = extractPatterns(weatherTask);
      const cryptoPatterns = extractPatterns(cryptoTask);
      const emailPatterns = extractPatterns(emailTask);
      
      expect(weatherPatterns).toContain('get');
      expect(weatherPatterns).toContain('weather');
      
      expect(cryptoPatterns).toContain('fetch');
      expect(cryptoPatterns).toContain('bitcoin');
      
      expect(emailPatterns).toContain('send');
      expect(emailPatterns).toContain('email');
    });
  });

  describe('Similarity Calculation Performance', () => {
    it('should calculate similarity efficiently', () => {
      const calculateSimilarity = (cache as any).calculateSimilarity.bind(cache);
      
      const baseTask = 'get bitcoin price from api';
      const similarTasks = [
        'fetch bitcoin price using api',
        'get crypto price from exchange',
        'retrieve bitcoin data via api',
        'send email notification',
        'parse xml document'
      ];
      
      similarTasks.forEach(task => {
        const startTime = performance.now();
        const similarity = calculateSimilarity(baseTask, task);
        const endTime = performance.now();
        
        expect(endTime - startTime).toBeLessThan(5); // Should be very fast
        expect(similarity).toBeGreaterThanOrEqual(0);
        expect(similarity).toBeLessThanOrEqual(1);
      });
    });

    it('should return higher similarity for related tasks', () => {
      const calculateSimilarity = (cache as any).calculateSimilarity.bind(cache);
      
      const baseTask = 'get bitcoin price from api';
      const similarTask = 'fetch bitcoin price using api';
      const differentTask = 'send email notification';
      
      const similarityScore1 = calculateSimilarity(baseTask, similarTask);
      const similarityScore2 = calculateSimilarity(baseTask, differentTask);
      
      expect(similarityScore1).toBeGreaterThan(similarityScore2);
      expect(similarityScore1).toBeGreaterThan(0.5);
    });
  });

  describe('Cache Operations Performance', () => {
    it('should cache generated tools efficiently', async () => {
      mockDynamoClient.send.mockResolvedValue({});
      
      const taskDescription = 'Get Bitcoin price from API';
      
      const startTime = performance.now();
      await cache.cacheGeneratedTool(taskDescription, mockGeneratedTool);
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(100); // Should be fast
      expect(mockDynamoClient.send).toHaveBeenCalledTimes(1);
      
      const call = mockDynamoClient.send.mock.calls[0][0];
      expect(call.input.TableName).toContain('performance-cache');
      expect(call.input.Item).toMatchObject({
        taskPattern: taskDescription,
        generatedTool: mockGeneratedTool,
        usageCount: 1
      });
    });

    it('should retrieve cached tools efficiently', async () => {
      const mockCacheEntry: CacheEntry = {
        cacheKey: 'get|bitcoin|api',
        taskPattern: 'Get Bitcoin price from API',
        generatedTool: mockGeneratedTool,
        usageCount: 5,
        lastUsed: Date.now(),
        createdAt: Date.now() - 86400000,
        ttl: Math.floor((Date.now() + 86400000) / 1000)
      };
      
      mockDynamoClient.send.mockResolvedValue({ Item: mockCacheEntry });
      
      const taskDescription = 'Get Bitcoin price from API';
      
      const startTime = performance.now();
      const result = await cache.getCachedTool(taskDescription);
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(100); // Should be fast
      expect(result).toEqual(mockGeneratedTool);
      expect(mockDynamoClient.send).toHaveBeenCalled();
    });

    it('should handle cache misses gracefully', async () => {
      mockDynamoClient.send.mockResolvedValue({}); // No item found
      
      const taskDescription = 'Completely new task';
      
      const startTime = performance.now();
      const result = await cache.getCachedTool(taskDescription);
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(200); // Should still be reasonably fast
      expect(result).toBeNull();
    });
  });

  describe('Template Caching Performance', () => {
    it('should cache templates efficiently', async () => {
      mockDynamoClient.send.mockResolvedValue({});
      
      const templateId = 'http-api-client';
      const category = 'api';
      const template = 'export const handler = ...';
      const schema = '{"openapi": "3.0.0"}';
      const dependencies = ['axios'];
      
      const startTime = performance.now();
      await cache.cacheTemplate(templateId, category, template, schema, dependencies);
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(100);
      expect(mockDynamoClient.send).toHaveBeenCalledTimes(1);
      
      const call = mockDynamoClient.send.mock.calls[0][0];
      expect(call.input.TableName).toContain('template-cache');
      expect(call.input.Item).toMatchObject({
        templateId,
        category,
        template,
        schema,
        dependencies
      });
    });

    it('should retrieve templates by ID efficiently', async () => {
      const mockTemplate: TemplateEntry = {
        templateId: 'http-api-client',
        category: 'api',
        template: 'export const handler = ...',
        schema: '{"openapi": "3.0.0"}',
        dependencies: ['axios'],
        usageCount: 10,
        lastUsed: Date.now(),
        createdAt: Date.now() - 86400000
      };
      
      mockDynamoClient.send.mockResolvedValue({ Item: mockTemplate });
      
      const startTime = performance.now();
      const result = await cache.getTemplate('http-api-client');
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(100);
      expect(result).toEqual(mockTemplate);
    });
  });

  describe('Cache Statistics Performance', () => {
    it('should generate cache statistics efficiently', async () => {
      mockDynamoClient.send
        .mockResolvedValueOnce({ Count: 150 }) // Cache entries count
        .mockResolvedValueOnce({ Count: 25 })  // Template count
        .mockResolvedValueOnce({ Items: [] }); // Top patterns
      
      const startTime = performance.now();
      const stats = await cache.getCacheStats();
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(500); // Multiple DynamoDB calls
      expect(stats).toMatchObject({
        totalEntries: 150,
        totalTemplates: 25,
        hitRate: expect.any(Number),
        topPatterns: expect.any(Array)
      });
    });
  });

  describe('Cache Cleanup Performance', () => {
    it('should cleanup old entries efficiently', async () => {
      const oldEntries = Array.from({ length: 10 }, (_, i) => ({
        cacheKey: `old-key-${i}`,
        lastUsed: Date.now() - (8 * 24 * 60 * 60 * 1000) // 8 days old
      }));
      
      mockDynamoClient.send
        .mockResolvedValueOnce({ Items: oldEntries }) // Query old entries
        .mockResolvedValue({}); // Delete operations
      
      const startTime = performance.now();
      await cache.cleanupCache();
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(1000); // Should handle batch deletes efficiently
      expect(mockDynamoClient.send).toHaveBeenCalledTimes(11); // 1 query + 10 deletes
    });

    it('should handle empty cleanup gracefully', async () => {
      mockDynamoClient.send.mockResolvedValue({ Items: [] });
      
      const startTime = performance.now();
      await cache.cleanupCache();
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(100);
      expect(mockDynamoClient.send).toHaveBeenCalledTimes(1); // Only the query
    });
  });

  describe('Error Handling Performance', () => {
    it('should handle DynamoDB errors gracefully without significant performance impact', async () => {
      mockDynamoClient.send.mockRejectedValue(new Error('DynamoDB error'));
      
      const taskDescription = 'Test task';
      
      const startTime = performance.now();
      const result = await cache.getCachedTool(taskDescription);
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(200); // Should fail fast
      expect(result).toBeNull();
    });

    it('should handle cache operation failures without throwing', async () => {
      mockDynamoClient.send.mockRejectedValue(new Error('Network error'));
      
      await expect(cache.cacheGeneratedTool('test', mockGeneratedTool)).resolves.not.toThrow();
      await expect(cache.getCachedTool('test')).resolves.not.toThrow();
      await expect(cache.cleanupCache()).resolves.not.toThrow();
    });
  });

  describe('Concurrent Operations Performance', () => {
    it('should handle concurrent cache operations efficiently', async () => {
      mockDynamoClient.send.mockResolvedValue({});
      
      const concurrentOperations = 20;
      const operations = Array.from({ length: concurrentOperations }, (_, i) => 
        cache.cacheGeneratedTool(`Task ${i}`, mockGeneratedTool)
      );
      
      const startTime = performance.now();
      await Promise.all(operations);
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(1000); // Should handle concurrent ops well
      expect(mockDynamoClient.send).toHaveBeenCalledTimes(concurrentOperations);
    });

    it('should handle concurrent reads efficiently', async () => {
      mockDynamoClient.send.mockResolvedValue({ Item: null });
      
      const concurrentReads = 15;
      const reads = Array.from({ length: concurrentReads }, (_, i) => 
        cache.getCachedTool(`Task ${i}`)
      );
      
      const startTime = performance.now();
      const results = await Promise.all(reads);
      const endTime = performance.now();
      
      expect(endTime - startTime).toBeLessThan(800);
      expect(results).toHaveLength(concurrentReads);
      results.forEach(result => expect(result).toBeNull());
    });
  });
});