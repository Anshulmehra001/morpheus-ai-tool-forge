import { LambdaLayerManager, LayerConfig, LayerStats } from '../../services/lambda-layer-manager';
import { LambdaClient } from '@aws-sdk/client-lambda';
import { performance } from 'perf_hooks';
import { AWSClientFactory } from '../../clients/aws-clients';

// Mock AWS SDK
jest.mock('@aws-sdk/client-lambda');

describe('LambdaLayerManager', () => {
  let layerManager: LambdaLayerManager;
  let mockLambdaClient: any;
  let getInstanceSpy: jest.SpiedFunction<typeof AWSClientFactory.getInstance>;

  beforeEach(() => {
    mockLambdaClient = {
      send: jest.fn().mockResolvedValue({})
    };

    const mockClientFactory = {
      getLambdaClient: () => mockLambdaClient
    } as unknown as AWSClientFactory;

    getInstanceSpy = jest
      .spyOn(AWSClientFactory, 'getInstance')
      .mockReturnValue(mockClientFactory);

    layerManager = new LambdaLayerManager();
  });

  afterEach(() => {
    jest.clearAllMocks();
    getInstanceSpy.mockRestore();
  });

  describe('Dependency Analysis Performance', () => {
    it('should analyze dependencies efficiently', () => {
      const dependencies = [
        '@aws-sdk/client-dynamodb',
        '@aws-sdk/client-s3',
        'axios',
        'lodash',
        'moment',
        'ccxt',
        'custom-package-1',
        'custom-package-2'
      ];

      const startTime = performance.now();
      const analysis = layerManager.analyzeAndRecommendLayers(dependencies);
      const endTime = performance.now();

      expect(endTime - startTime).toBeLessThan(50); // Should be very fast
      expect(analysis).toHaveProperty('recommendedLayers');
      expect(analysis).toHaveProperty('remainingDependencies');
      expect(analysis).toHaveProperty('estimatedSizeReduction');
      
      expect(Array.isArray(analysis.recommendedLayers)).toBe(true);
      expect(Array.isArray(analysis.remainingDependencies)).toBe(true);
      expect(typeof analysis.estimatedSizeReduction).toBe('number');
    });

    it('should recommend appropriate layers for AWS SDK dependencies', () => {
      const awsDependencies = [
        '@aws-sdk/client-dynamodb',
        '@aws-sdk/client-s3',
        '@aws-sdk/client-lambda',
        '@aws-sdk/lib-dynamodb'
      ];

      const analysis = layerManager.analyzeAndRecommendLayers(awsDependencies);
      
      expect(analysis.recommendedLayers.length).toBeGreaterThan(0);
      const awsLayer = analysis.recommendedLayers.find(layer => 
        layer.layerName.includes('aws-sdk')
      );
      expect(awsLayer).toBeDefined();
      expect(analysis.remainingDependencies.length).toBeLessThan(awsDependencies.length);
    });

    it('should recommend appropriate layers for HTTP utilities', () => {
      const httpDependencies = [
        'axios',
        'node-fetch',
        'form-data',
        'querystring'
      ];

      const analysis = layerManager.analyzeAndRecommendLayers(httpDependencies);
      
      const httpLayer = analysis.recommendedLayers.find(layer => 
        layer.layerName.includes('http-utils')
      );
      expect(httpLayer).toBeDefined();
    });

    it('should handle empty dependencies gracefully', () => {
      const startTime = performance.now();
      const analysis = layerManager.analyzeAndRecommendLayers([]);
      const endTime = performance.now();

      expect(endTime - startTime).toBeLessThan(10);
      expect(analysis.recommendedLayers).toHaveLength(0);
      expect(analysis.remainingDependencies).toHaveLength(0);
      expect(analysis.estimatedSizeReduction).toBe(0);
    });
  });

  describe('Layer Creation Performance', () => {
    it('should create layers efficiently', async () => {
      const mockLayerConfig: LayerConfig = {
        layerName: 'test-layer',
        description: 'Test layer',
        dependencies: ['axios', 'lodash'],
        runtime: 'nodejs20.x'
      };

      mockLambdaClient.send
        .mockResolvedValueOnce({ // GetLayerVersion (checking existing)
          $metadata: {},
          LayerVersionArn: undefined
        })
        .mockResolvedValueOnce({ // PublishLayerVersion
          LayerVersionArn: 'arn:aws:lambda:us-east-1:123456789012:layer:test-layer:1',
          Version: 1
        });

      const startTime = performance.now();
      const result = await layerManager.createOrUpdateLayer(mockLayerConfig);
      const endTime = performance.now();

      // Layer creation involves packaging, so allow more time
      expect(endTime - startTime).toBeLessThan(5000);
      expect(result).toMatchObject({
        layerName: 'test-layer',
        version: 1,
        arn: expect.stringContaining('arn:aws:lambda')
      });
    });

    it('should reuse existing up-to-date layers', async () => {
      const mockLayerConfig: LayerConfig = {
        layerName: 'existing-layer',
        description: 'Existing layer',
        dependencies: ['axios'],
        runtime: 'nodejs20.x'
      };

      const existingLayer = {
        ...mockLayerConfig,
        version: 1,
        arn: 'arn:aws:lambda:us-east-1:123456789012:layer:existing-layer:1'
      };

      mockLambdaClient.send.mockResolvedValue({
        LayerVersionArn: existingLayer.arn,
        Version: existingLayer.version,
        Description: existingLayer.description,
        CompatibleRuntimes: [existingLayer.runtime]
      });

      const startTime = performance.now();
      const result = await layerManager.createOrUpdateLayer(mockLayerConfig);
      const endTime = performance.now();

      expect(endTime - startTime).toBeLessThan(100); // Should be very fast for existing layers
      expect(result.arn).toBe(existingLayer.arn);
    });
  });

  describe('Optimal Layer Selection Performance', () => {
    it('should select optimal layers efficiently', async () => {
      const dependencies = [
        '@aws-sdk/client-dynamodb',
        '@aws-sdk/client-s3',
        'axios',
        'lodash',
        'custom-package'
      ];

      mockLambdaClient.send.mockResolvedValue({
        LayerVersionArn: 'arn:aws:lambda:us-east-1:123456789012:layer:test:1',
        Version: 1
      });

      const startTime = performance.now();
      const result = await layerManager.getOptimalLayers(dependencies);
      const endTime = performance.now();

      expect(endTime - startTime).toBeLessThan(2000); // Allow time for layer operations
      expect(result).toHaveProperty('layers');
      expect(result).toHaveProperty('remainingDependencies');
      expect(Array.isArray(result.layers)).toBe(true);
      expect(Array.isArray(result.remainingDependencies)).toBe(true);
    });

    it('should handle layer creation failures gracefully', async () => {
      const dependencies = ['@aws-sdk/client-dynamodb', 'axios'];

      mockLambdaClient.send.mockRejectedValue(new Error('Layer creation failed'));

      const startTime = performance.now();
      const result = await layerManager.getOptimalLayers(dependencies);
      const endTime = performance.now();

      expect(endTime - startTime).toBeLessThan(1000); // Should fail fast
      expect(result.layers).toHaveLength(0);
      expect(result.remainingDependencies.length).toBeGreaterThan(0);
    });
  });

  describe('Layer ARN Extraction Performance', () => {
    it('should extract layer ARNs efficiently', () => {
      const layers: LayerConfig[] = [
        {
          layerName: 'layer1',
          description: 'Layer 1',
          dependencies: ['axios'],
          runtime: 'nodejs20.x',
          arn: 'arn:aws:lambda:us-east-1:123456789012:layer:layer1:1'
        },
        {
          layerName: 'layer2',
          description: 'Layer 2',
          dependencies: ['lodash'],
          runtime: 'nodejs20.x',
          arn: 'arn:aws:lambda:us-east-1:123456789012:layer:layer2:1'
        },
        {
          layerName: 'layer3',
          description: 'Layer 3 (no ARN)',
          dependencies: ['moment'],
          runtime: 'nodejs20.x'
        }
      ];

      const startTime = performance.now();
      const arns = layerManager.getLayerArns(layers);
      const endTime = performance.now();

      expect(endTime - startTime).toBeLessThan(5); // Should be instant
      expect(arns).toHaveLength(2); // Only layers with ARNs
      expect(arns).toContain('arn:aws:lambda:us-east-1:123456789012:layer:layer1:1');
      expect(arns).toContain('arn:aws:lambda:us-east-1:123456789012:layer:layer2:1');
    });
  });

  describe('Cost Estimation Performance', () => {
    it('should calculate cost savings efficiently', () => {
      const dependencies = [
        '@aws-sdk/client-dynamodb',
        '@aws-sdk/client-s3',
        'axios',
        'lodash',
        'moment'
      ];
      const functionsCount = 10;

      const startTime = performance.now();
      const estimation = layerManager.estimateCostSavings(dependencies, functionsCount);
      const endTime = performance.now();

      expect(endTime - startTime).toBeLessThan(20); // Should be very fast
      expect(estimation).toHaveProperty('withoutLayers');
      expect(estimation).toHaveProperty('withLayers');
      expect(estimation).toHaveProperty('savings');
      
      expect(estimation.withoutLayers.sizeKB).toBeGreaterThan(0);
      expect(estimation.withLayers.sizeKB).toBeGreaterThan(0);
      expect(estimation.savings.sizeReduction).toBeGreaterThanOrEqual(0);
      expect(estimation.savings.timeReduction).toBeGreaterThanOrEqual(0);
    });

    it('should show savings for multiple functions', () => {
  const dependencies = ['axios', 'node-fetch', 'form-data'];
      
      const singleFunction = layerManager.estimateCostSavings(dependencies, 1);
      const multipleFunctions = layerManager.estimateCostSavings(dependencies, 5);

      expect(multipleFunctions.savings.sizeReduction).toBeGreaterThan(singleFunction.savings.sizeReduction);
      expect(multipleFunctions.savings.timeReduction).toBeGreaterThan(singleFunction.savings.timeReduction);
    });
  });

  describe('Layer Statistics Performance', () => {
    it('should generate layer statistics efficiently', async () => {
      // Mock some cached layers
      const mockLayers = [
        {
          layerName: 'layer1',
          description: 'Layer 1',
          dependencies: ['axios'],
          runtime: 'nodejs20.x',
          version: 1,
          arn: 'arn:aws:lambda:us-east-1:123456789012:layer:layer1:1'
        }
      ];

      // Set up cache
      (layerManager as any).layerCache.set('layer1', mockLayers[0]);

      mockLambdaClient.send.mockResolvedValue({
        LayerVersionArn: mockLayers[0].arn,
        Version: mockLayers[0].version
      });

      const startTime = performance.now();
      const stats = await layerManager.getLayerStats();
      const endTime = performance.now();

      expect(endTime - startTime).toBeLessThan(500);
      expect(Array.isArray(stats)).toBe(true);
      expect(stats.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Concurrent Operations Performance', () => {
    it('should handle concurrent layer operations efficiently', async () => {
      const layerConfigs: LayerConfig[] = Array.from({ length: 5 }, (_, i) => ({
        layerName: `concurrent-layer-${i}`,
        description: `Concurrent layer ${i}`,
        dependencies: ['axios', 'lodash'],
        runtime: 'nodejs20.x'
      }));

      mockLambdaClient.send.mockResolvedValue({
        LayerVersionArn: 'arn:aws:lambda:us-east-1:123456789012:layer:test:1',
        Version: 1
      });

      const startTime = performance.now();
      const promises = layerConfigs.map(config => 
        layerManager.createOrUpdateLayer(config)
      );
      const results = await Promise.all(promises);
      const endTime = performance.now();

      expect(endTime - startTime).toBeLessThan(10000); // Allow time for concurrent operations
      expect(results).toHaveLength(5);
      results.forEach(result => {
        expect(result).toHaveProperty('arn');
        expect(result).toHaveProperty('version');
      });
    });
  });

  describe('Memory Usage Optimization', () => {
    it('should not create excessive memory usage during layer operations', async () => {
      const initialMemory = process.memoryUsage().heapUsed;

      // Perform multiple layer operations
      const dependencies = ['axios', 'lodash', 'moment', 'uuid', 'crypto-js'];
      
      for (let i = 0; i < 10; i++) {
        layerManager.analyzeAndRecommendLayers(dependencies);
        layerManager.estimateCostSavings(dependencies, 5);
      }

      const finalMemory = process.memoryUsage().heapUsed;
      const memoryIncrease = finalMemory - initialMemory;

      // Memory increase should be reasonable
      expect(memoryIncrease).toBeLessThan(50 * 1024 * 1024); // Less than 50MB
    });
  });

  describe('Error Handling Performance', () => {
    it('should handle AWS errors gracefully without significant performance impact', async () => {
      const layerConfig: LayerConfig = {
        layerName: 'error-layer',
        description: 'Error layer',
        dependencies: ['axios'],
        runtime: 'nodejs20.x'
      };

      mockLambdaClient.send.mockRejectedValue(new Error('AWS Error'));

      const startTime = performance.now();
      
      await expect(layerManager.createOrUpdateLayer(layerConfig)).rejects.toThrow();
      
      const endTime = performance.now();

      expect(endTime - startTime).toBeLessThan(1000); // Should fail fast
    });

    it('should handle invalid layer configurations gracefully', () => {
      const invalidConfigs = [
        { layerName: '', description: '', dependencies: [], runtime: '' },
        { layerName: 'test', description: 'test', dependencies: null as any, runtime: 'nodejs20.x' },
        { layerName: 'test', description: 'test', dependencies: [''], runtime: 'invalid-runtime' }
      ];

      invalidConfigs.forEach(config => {
        expect(() => {
          layerManager.analyzeAndRecommendLayers(config.dependencies || []);
        }).not.toThrow();
      });
    });
  });

  describe('Package Size Estimation Performance', () => {
    it('should estimate package sizes efficiently', () => {
      const packages = [
        '@aws-sdk/client-dynamodb',
        'axios',
        'lodash',
        'moment',
        'unknown-package',
        'ccxt'
      ];

      const startTime = performance.now();
      
      packages.forEach(pkg => {
        const size = (layerManager as any).estimatePackageSize(pkg);
        expect(typeof size).toBe('number');
        expect(size).toBeGreaterThan(0);
      });
      
      const endTime = performance.now();

      expect(endTime - startTime).toBeLessThan(10); // Should be very fast
    });
  });
});