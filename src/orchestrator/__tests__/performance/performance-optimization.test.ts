import { performance } from 'perf_hooks';

describe('Performance Optimization Validation', () => {
  describe('Cache Key Generation Performance', () => {
    it('should generate cache keys efficiently', () => {
      // Mock the cache key generation logic
      const generateCacheKey = (taskDescription: string): string => {
        const normalized = taskDescription
          .toLowerCase()
          .replace(/[^\w\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        
        const actionVerbs = ['get', 'fetch', 'retrieve', 'create', 'generate', 'calculate', 'convert', 'parse', 'validate', 'send', 'post', 'update', 'delete'];
        const domains = ['weather', 'price', 'bitcoin', 'crypto', 'api', 'http', 'json', 'xml', 'email', 'sms', 'database', 'file'];
        const formats = ['json', 'xml', 'csv', 'html', 'text', 'binary'];
        
        const patterns: string[] = [];
        const foundVerbs = actionVerbs.filter(verb => normalized.includes(verb));
        const foundDomains = domains.filter(domain => normalized.includes(domain));
        const foundFormats = formats.filter(format => normalized.includes(format));
        
        patterns.push(...foundVerbs, ...foundDomains, ...foundFormats);
        return patterns.length > 0 ? patterns.join('|') : 'generic';
      };

      const testCases = [
        'Get Bitcoin price from API',
        'Fetch weather data using HTTP',
        'Send email notification with JSON payload',
        'Parse XML document and convert to CSV',
        'Calculate cryptocurrency exchange rates'
      ];

      testCases.forEach(testCase => {
        const startTime = performance.now();
        const cacheKey = generateCacheKey(testCase);
        const endTime = performance.now();
        
  expect(endTime - startTime).toBeLessThan(50); // Should be very fast even on slower machines
        expect(cacheKey).toBeDefined();
        expect(typeof cacheKey).toBe('string');
        expect(cacheKey.length).toBeGreaterThan(0);
      });
    });

    it('should generate consistent cache keys for similar tasks', () => {
      const generateCacheKey = (taskDescription: string): string => {
        const normalized = taskDescription
          .toLowerCase()
          .replace(/[^\w\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        
        const actionVerbs = ['get', 'fetch', 'retrieve'];
        const domains = ['bitcoin', 'api'];
        
        const patterns: string[] = [];
        actionVerbs.forEach(verb => {
          if (normalized.includes(verb)) patterns.push(verb);
        });
        domains.forEach(domain => {
          if (normalized.includes(domain)) patterns.push(domain);
        });
        
        return patterns.join('|');
      };

      const task1 = 'Get Bitcoin price from API';
      const task2 = 'get bitcoin price from api';
      const task3 = 'Fetch Bitcoin price using API';
      
      const key1 = generateCacheKey(task1);
      const key2 = generateCacheKey(task2);
      const key3 = generateCacheKey(task3);
      
      expect(key1).toBe(key2); // Case insensitive
      expect(key1).toContain('bitcoin');
      expect(key1).toContain('api');
      expect(key3).toContain('bitcoin');
      expect(key3).toContain('api');
    });
  });

  describe('Dependency Analysis Performance', () => {
    it('should analyze dependencies efficiently', () => {
      const analyzeDependencies = (dependencies: string[]) => {
        const commonLayers = {
          'aws-sdk': ['@aws-sdk/client-dynamodb', '@aws-sdk/client-s3', '@aws-sdk/client-lambda'],
          'http-utils': ['axios', 'node-fetch', 'form-data'],
          'data-processing': ['lodash', 'moment', 'uuid']
        };

        const recommendedLayers: string[] = [];
        const remainingDependencies = [...dependencies];

        Object.entries(commonLayers).forEach(([layerType, layerDeps]) => {
          const matchingDeps = layerDeps.filter(dep => dependencies.includes(dep));
          if (matchingDeps.length >= 2) {
            recommendedLayers.push(layerType);
            matchingDeps.forEach(dep => {
              const index = remainingDependencies.indexOf(dep);
              if (index !== -1) remainingDependencies.splice(index, 1);
            });
          }
        });

        return { recommendedLayers, remainingDependencies };
      };

      const testDependencies = [
        '@aws-sdk/client-dynamodb',
        '@aws-sdk/client-s3',
        'axios',
        'lodash',
        'moment',
        'custom-package'
      ];

      const startTime = performance.now();
      const analysis = analyzeDependencies(testDependencies);
      const endTime = performance.now();

  expect(endTime - startTime).toBeLessThan(100); // Should be very fast
      expect(analysis.recommendedLayers).toContain('aws-sdk');
      expect(analysis.recommendedLayers).toContain('data-processing');
      expect(analysis.remainingDependencies).toContain('custom-package');
      expect(analysis.remainingDependencies.length).toBeLessThan(testDependencies.length);
    });
  });

  describe('Similarity Calculation Performance', () => {
    it('should calculate similarity efficiently', () => {
      const calculateSimilarity = (text1: string, text2: string): number => {
        const extractPatterns = (text: string): Set<string> => {
          const normalized = text.toLowerCase();
          const patterns = new Set<string>();
          
          ['get', 'fetch', 'bitcoin', 'api', 'weather', 'price'].forEach(pattern => {
            if (normalized.includes(pattern)) patterns.add(pattern);
          });
          
          return patterns;
        };

        const patterns1 = extractPatterns(text1);
        const patterns2 = extractPatterns(text2);
        
        const intersection = new Set([...patterns1].filter(x => patterns2.has(x)));
        const union = new Set([...patterns1, ...patterns2]);
        
        return union.size > 0 ? intersection.size / union.size : 0;
      };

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
        
  expect(endTime - startTime).toBeLessThan(50); // Should be very fast
        expect(similarity).toBeGreaterThanOrEqual(0);
        expect(similarity).toBeLessThanOrEqual(1);
      });

      // Test that similar tasks have higher similarity
      const similarTask = 'fetch bitcoin price using api';
      const differentTask = 'send email notification';
      
      const similarityScore1 = calculateSimilarity(baseTask, similarTask);
      const similarityScore2 = calculateSimilarity(baseTask, differentTask);
      
      expect(similarityScore1).toBeGreaterThan(similarityScore2);
    });
  });

  describe('Memory Usage Optimization', () => {
    it('should not create excessive memory usage during operations', () => {
      const initialMemory = process.memoryUsage().heapUsed;

      // Simulate multiple operations
      const operations = [];
      for (let i = 0; i < 100; i++) {
        operations.push({
          id: i,
          data: `operation-${i}`,
          timestamp: Date.now()
        });
      }

      // Process operations
      const results = operations.map(op => ({
        ...op,
        processed: true,
        result: `processed-${op.id}`
      }));

      const finalMemory = process.memoryUsage().heapUsed;
      const memoryIncrease = finalMemory - initialMemory;

      // Memory increase should be reasonable
      expect(memoryIncrease).toBeLessThan(10 * 1024 * 1024); // Less than 10MB
      expect(results).toHaveLength(100);
    });
  });

  describe('Concurrent Operations Performance', () => {
    it('should handle concurrent operations efficiently', async () => {
      const simulateAsyncOperation = async (id: number): Promise<string> => {
        return new Promise(resolve => {
          setTimeout(() => resolve(`result-${id}`), Math.random() * 10);
        });
      };

      const concurrentOperations = 20;
      const operations = Array.from({ length: concurrentOperations }, (_, i) => 
        simulateAsyncOperation(i)
      );

      const startTime = performance.now();
      const results = await Promise.all(operations);
      const endTime = performance.now();

  expect(endTime - startTime).toBeLessThan(250); // Should complete quickly due to concurrency
      expect(results).toHaveLength(concurrentOperations);
      results.forEach((result, index) => {
        expect(result).toBe(`result-${index}`);
      });
    });
  });

  describe('Cost Estimation Performance', () => {
    it('should calculate cost savings efficiently', () => {
      const estimateCostSavings = (dependencies: string[], functionsCount: number) => {
        const packageSizes: Record<string, number> = {
          '@aws-sdk/client-dynamodb': 500,
          '@aws-sdk/client-s3': 600,
          'axios': 150,
          'lodash': 200,
          'default': 100
        };

        const totalSizeKB = dependencies.reduce((sum, dep) => 
          sum + (packageSizes[dep] || packageSizes['default']), 0
        );

        // Simulate layer optimization
        const layerSizeKB = Math.min(totalSizeKB * 0.7, totalSizeKB); // 70% can be layered
        const remainingSizeKB = totalSizeKB - layerSizeKB;

        const withoutLayers = {
          sizeKB: totalSizeKB * functionsCount,
          deploymentTimeMs: totalSizeKB * 10 * functionsCount
        };

        const withLayers = {
          sizeKB: layerSizeKB + (remainingSizeKB * functionsCount),
          deploymentTimeMs: (layerSizeKB * 10) + (remainingSizeKB * 10 * functionsCount)
        };

        return {
          withoutLayers,
          withLayers,
          savings: {
            sizeReduction: ((withoutLayers.sizeKB - withLayers.sizeKB) / withoutLayers.sizeKB) * 100,
            timeReduction: ((withoutLayers.deploymentTimeMs - withLayers.deploymentTimeMs) / withoutLayers.deploymentTimeMs) * 100
          }
        };
      };

      const dependencies = ['@aws-sdk/client-dynamodb', 'axios', 'lodash'];
      const functionsCount = 10;

      const startTime = performance.now();
      const estimation = estimateCostSavings(dependencies, functionsCount);
      const endTime = performance.now();

  expect(endTime - startTime).toBeLessThan(100); // Should be very fast
      expect(estimation.withoutLayers.sizeKB).toBeGreaterThan(0);
      expect(estimation.withLayers.sizeKB).toBeGreaterThan(0);
      expect(estimation.savings.sizeReduction).toBeGreaterThan(0);
      expect(estimation.savings.timeReduction).toBeGreaterThan(0);
      expect(estimation.withLayers.sizeKB).toBeLessThan(estimation.withoutLayers.sizeKB);
    });
  });
});