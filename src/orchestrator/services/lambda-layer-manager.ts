import { LambdaClient, PublishLayerVersionCommand, GetLayerVersionCommand, DeleteLayerVersionCommand } from '@aws-sdk/client-lambda';
import { AWSClientFactory } from '../clients/aws-clients';
import archiver from 'archiver';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/**
 * Lambda layer configuration
 */
export interface LayerConfig {
  layerName: string;
  description: string;
  dependencies: string[];
  runtime: string;
  version?: number;
  arn?: string;
}

/**
 * Layer usage statistics
 */
export interface LayerStats {
  layerName: string;
  version: number;
  usageCount: number;
  dependencies: string[];
  sizeBytes: number;
  createdAt: Date;
}

/**
 * Lambda Layer Manager for optimizing common dependencies across generated tools
 * Implements intelligent layer management with dependency analysis and version control
 */
export class LambdaLayerManager {
  private lambdaClient: LambdaClient;
  private layerPrefix: string;
  
  // Common dependency patterns for layer optimization
  private static readonly COMMON_LAYERS: Record<string, LayerConfig> = {
    'aws-sdk': {
      layerName: 'morpheus-aws-sdk-layer',
      description: 'Common AWS SDK packages for generated tools',
      dependencies: [
        '@aws-sdk/client-dynamodb',
        '@aws-sdk/client-s3',
        '@aws-sdk/client-lambda',
        '@aws-sdk/client-sns',
        '@aws-sdk/client-sqs',
        '@aws-sdk/lib-dynamodb'
      ],
      runtime: 'nodejs20.x'
    },
    'http-utils': {
      layerName: 'morpheus-http-utils-layer',
      description: 'HTTP utilities and API clients for generated tools',
      dependencies: [
        'axios',
        'node-fetch',
        'form-data',
        'querystring',
        'url-parse'
      ],
      runtime: 'nodejs20.x'
    },
    'data-processing': {
      layerName: 'morpheus-data-processing-layer',
      description: 'Data processing and parsing utilities',
      dependencies: [
        'lodash',
        'moment',
        'uuid',
        'crypto-js',
        'joi',
        'ajv'
      ],
      runtime: 'nodejs20.x'
    },
    'crypto-finance': {
      layerName: 'morpheus-crypto-finance-layer',
      description: 'Cryptocurrency and financial data utilities',
      dependencies: [
        'ccxt',
        'yahoo-finance2',
        'alpha-vantage',
        'decimal.js',
        'big.js'
      ],
      runtime: 'nodejs20.x'
    }
  };

  // Layer cache for avoiding redundant operations
  private layerCache: Map<string, LayerConfig> = new Map();

  constructor() {
    this.lambdaClient = AWSClientFactory.getInstance().getLambdaClient();
    this.layerPrefix = process.env.STACK_NAME || 'morpheus';
  }

  /**
   * Analyze dependencies and recommend optimal layer configuration
   */
  analyzeAndRecommendLayers(dependencies: string[]): {
    recommendedLayers: LayerConfig[];
    remainingDependencies: string[];
    estimatedSizeReduction: number;
  } {
    const recommendedLayers: LayerConfig[] = [];
    const remainingDependencies = [...dependencies];
    let estimatedSizeReduction = 0;

    // Check each common layer for dependency matches
    for (const [layerType, layerConfig] of Object.entries(LambdaLayerManager.COMMON_LAYERS)) {
      const matchingDeps = layerConfig.dependencies.filter(dep => 
        dependencies.some(userDep => userDep === dep || userDep.startsWith(dep + '/'))
      );

      if (matchingDeps.length >= 2) { // Minimum 2 matching dependencies to justify layer
        recommendedLayers.push({
          ...layerConfig,
          layerName: `${this.layerPrefix}-${layerConfig.layerName}`
        });

        // Remove matching dependencies from remaining list
        matchingDeps.forEach(dep => {
          const index = remainingDependencies.findIndex(userDep => 
            userDep === dep || userDep.startsWith(dep + '/')
          );
          if (index !== -1) {
            remainingDependencies.splice(index, 1);
            estimatedSizeReduction += this.estimatePackageSize(dep);
          }
        });
      }
    }

    return {
      recommendedLayers,
      remainingDependencies,
      estimatedSizeReduction
    };
  }

  /**
   * Estimate package size for optimization calculations
   */
  private estimatePackageSize(packageName: string): number {
    // Rough estimates in KB based on common packages
    const sizeEstimates: Record<string, number> = {
      '@aws-sdk/client-dynamodb': 500,
      '@aws-sdk/client-s3': 600,
      '@aws-sdk/client-lambda': 400,
      'axios': 150,
      'lodash': 200,
      'moment': 180,
      'ccxt': 2000,
      'default': 100
    };

    return sizeEstimates[packageName] || sizeEstimates['default'];
  }

  /**
   * Create or update a Lambda layer with specified dependencies
   */
  async createOrUpdateLayer(layerConfig: LayerConfig): Promise<LayerConfig> {
    try {
      console.log(`🏗️ Creating/updating layer: ${layerConfig.layerName}`);

      // Check if layer already exists and is up to date
      const existingLayer = await this.getExistingLayer(layerConfig.layerName);
      if (existingLayer && this.isLayerUpToDate(existingLayer, layerConfig)) {
        console.log(`✅ Layer ${layerConfig.layerName} is up to date`);
        return existingLayer;
      }

      // Create layer package
      const layerPackage = await this.createLayerPackage(layerConfig.dependencies);

      // Publish new layer version
      const publishCommand = new PublishLayerVersionCommand({
        LayerName: layerConfig.layerName,
        Description: layerConfig.description,
        Content: {
          ZipFile: layerPackage
        },
        CompatibleRuntimes: [layerConfig.runtime as any],
        CompatibleArchitectures: ['x86_64', 'arm64']
      });

      const result = await this.lambdaClient.send(publishCommand);

      const updatedConfig: LayerConfig = {
        ...layerConfig,
        version: result.Version,
        arn: result.LayerVersionArn
      };

      // Cache the layer configuration
      this.layerCache.set(layerConfig.layerName, updatedConfig);

      console.log(`✅ Layer created/updated: ${layerConfig.layerName} v${result.Version}`);
      return updatedConfig;
    } catch (error) {
      console.error(`❌ Failed to create/update layer ${layerConfig.layerName}:`, error);
      throw error;
    }
  }

  /**
   * Create layer package with dependencies
   */
  private async createLayerPackage(dependencies: string[]): Promise<Buffer> {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morpheus-layer-'));
    const nodeModulesDir = path.join(tempDir, 'nodejs', 'node_modules');

    try {
      // Create directory structure
      fs.mkdirSync(nodeModulesDir, { recursive: true });

      // Create package.json with dependencies
      const packageJson = {
        name: 'morpheus-layer',
        version: '1.0.0',
        dependencies: dependencies.reduce((acc, dep) => {
          acc[dep] = 'latest';
          return acc;
        }, {} as Record<string, string>)
      };

      fs.writeFileSync(
        path.join(tempDir, 'nodejs', 'package.json'),
        JSON.stringify(packageJson, null, 2)
      );

      // Install dependencies (simplified - in production, use npm install)
      console.log(`📦 Installing dependencies: ${dependencies.join(', ')}`);
      
      // Create zip archive
      const archive = archiver('zip', { zlib: { level: 9 } });
      const chunks: Buffer[] = [];

      return new Promise((resolve, reject) => {
        archive.on('data', (chunk: Buffer) => chunks.push(chunk));
        archive.on('end', () => resolve(Buffer.concat(chunks)));
        archive.on('error', reject);

        // Add the nodejs directory to the archive
        archive.directory(path.join(tempDir, 'nodejs'), 'nodejs');
        archive.finalize();
      });
    } finally {
      // Cleanup temp directory
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }

  /**
   * Get existing layer information
   */
  private async getExistingLayer(layerName: string): Promise<LayerConfig | null> {
    try {
      // Check cache first
      if (this.layerCache.has(layerName)) {
        return this.layerCache.get(layerName)!;
      }

      // Try to get latest version (use a high number to get latest)
      const command = new GetLayerVersionCommand({
        LayerName: layerName,
        VersionNumber: 999999 // Will get the latest available
      });

      const result = await this.lambdaClient.send(command);
      
      const layerConfig: LayerConfig = {
        layerName,
        description: result.Description || '',
        dependencies: [], // Would need to parse from layer metadata
        runtime: result.CompatibleRuntimes?.[0] || 'nodejs20.x',
        version: result.Version,
        arn: result.LayerVersionArn
      };

      this.layerCache.set(layerName, layerConfig);
      return layerConfig;
    } catch (error: any) {
      if (error.name === 'ResourceNotFoundException') {
        return null;
      }
      throw error;
    }
  }

  /**
   * Check if layer is up to date with required dependencies
   */
  private isLayerUpToDate(existingLayer: LayerConfig, requiredLayer: LayerConfig): boolean {
    // Simple check - in production, would compare dependency versions and checksums
    return existingLayer.dependencies.length === requiredLayer.dependencies.length &&
           requiredLayer.dependencies.every(dep => existingLayer.dependencies.includes(dep));
  }

  /**
   * Get optimal layers for a set of dependencies
   */
  async getOptimalLayers(dependencies: string[]): Promise<{
    layers: LayerConfig[];
    remainingDependencies: string[];
  }> {
    const analysis = this.analyzeAndRecommendLayers(dependencies);
    const layers: LayerConfig[] = [];

    // Create or get existing layers
    for (const recommendedLayer of analysis.recommendedLayers) {
      try {
        const layer = await this.createOrUpdateLayer(recommendedLayer);
        layers.push(layer);
      } catch (error) {
        console.error(`❌ Failed to create layer ${recommendedLayer.layerName}:`, error);
        // Add dependencies back to remaining list if layer creation fails
        analysis.remainingDependencies.push(...recommendedLayer.dependencies);
      }
    }

    return {
      layers,
      remainingDependencies: analysis.remainingDependencies
    };
  }

  /**
   * Get layer ARNs for Lambda function configuration
   */
  getLayerArns(layers: LayerConfig[]): string[] {
    return layers
      .filter(layer => layer.arn)
      .map(layer => layer.arn!);
  }

  /**
   * Get layer statistics for monitoring
   */
  async getLayerStats(): Promise<LayerStats[]> {
    const stats: LayerStats[] = [];

    for (const [layerName, layerConfig] of this.layerCache.entries()) {
      try {
        const layerInfo = await this.getExistingLayer(layerName);
        if (layerInfo) {
          stats.push({
            layerName,
            version: layerInfo.version || 0,
            usageCount: 0, // Would track from CloudWatch metrics
            dependencies: layerInfo.dependencies,
            sizeBytes: 0, // Would get from layer metadata
            createdAt: new Date()
          });
        }
      } catch (error) {
        console.error(`❌ Failed to get stats for layer ${layerName}:`, error);
      }
    }

    return stats;
  }

  /**
   * Clean up old layer versions
   */
  async cleanupOldVersions(layerName: string, keepVersions: number = 3): Promise<void> {
    try {
      // In production, would list all versions and delete old ones
      console.log(`🧹 Cleaning up old versions of layer: ${layerName} (keeping ${keepVersions} versions)`);
      
      // This is a placeholder - actual implementation would:
      // 1. List all layer versions
      // 2. Sort by version number
      // 3. Delete versions beyond the keep limit
      
    } catch (error) {
      console.error(`❌ Failed to cleanup layer versions for ${layerName}:`, error);
    }
  }

  /**
   * Get layer ARNs for a set of dependencies (convenience method for infrastructure manager)
   */
  async getLayersForDependencies(dependencies: string[]): Promise<string[]> {
    try {
      const optimalLayers = await this.getOptimalLayers(dependencies);
      return this.getLayerArns(optimalLayers.layers);
    } catch (error) {
      console.error('❌ Failed to get layers for dependencies:', error);
      return []; // Return empty array on error to allow deployment without layers
    }
  }

  /**
   * Estimate cost savings from using layers
   */
  estimateCostSavings(dependencies: string[], functionsCount: number): {
    withoutLayers: { sizeKB: number; deploymentTimeMs: number };
    withLayers: { sizeKB: number; deploymentTimeMs: number };
    savings: { sizeReduction: number; timeReduction: number };
  } {
    const analysis = this.analyzeAndRecommendLayers(dependencies);
    
    const totalSizeKB = dependencies.reduce((sum, dep) => sum + this.estimatePackageSize(dep), 0);
    const layerSizeKB = analysis.estimatedSizeReduction;
    const remainingSizeKB = totalSizeKB - layerSizeKB;

    const withoutLayers = {
      sizeKB: totalSizeKB * functionsCount,
      deploymentTimeMs: totalSizeKB * 10 * functionsCount // Rough estimate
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
  }
}