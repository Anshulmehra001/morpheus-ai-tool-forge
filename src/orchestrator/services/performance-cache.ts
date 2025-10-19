import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { PutCommand, GetCommand, QueryCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { AWSClientFactory } from '../clients/aws-clients';
import { GeneratedTool } from '../models/interfaces';

/**
 * Cache entry for successful code generation patterns
 */
export interface CacheEntry {
  cacheKey: string;
  taskPattern: string;
  generatedTool: GeneratedTool;
  usageCount: number;
  lastUsed: number;
  createdAt: number;
  ttl: number; // TTL for automatic cleanup
}

/**
 * Template cache entry for reusable code templates
 */
export interface TemplateEntry {
  templateId: string;
  category: string;
  template: string;
  schema: string;
  dependencies: string[];
  usageCount: number;
  lastUsed: number;
  createdAt: number;
}

/**
 * Performance cache for storing successful code generation patterns and templates
 * Implements intelligent caching with pattern matching and usage analytics
 */
export class PerformanceCache {
  private dynamoClient: DynamoDBDocumentClient;
  private cacheTableName: string;
  private templateTableName: string;
  
  // Cache configuration
  private static readonly CACHE_TTL_HOURS = 24 * 7; // 7 days
  private static readonly MAX_CACHE_ENTRIES = 1000;
  private static readonly SIMILARITY_THRESHOLD = 0.7;

  constructor() {
    this.dynamoClient = AWSClientFactory.getInstance().getDynamoDBDocumentClient();
    this.cacheTableName = process.env.PERFORMANCE_CACHE_TABLE_NAME || `${process.env.STACK_NAME || 'morpheus'}-performance-cache`;
    this.templateTableName = process.env.TEMPLATE_CACHE_TABLE_NAME || `${process.env.STACK_NAME || 'morpheus'}-template-cache`;
  }

  /**
   * Generate cache key from task description using normalized patterns
   */
  private generateCacheKey(taskDescription: string): string {
    // Normalize the task description for better matching
    const normalized = taskDescription
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    
    // Extract key patterns (verbs, nouns, domains)
    const patterns = this.extractPatterns(normalized);
    return patterns.join('|');
  }

  /**
   * Extract meaningful patterns from task description
   */
  private extractPatterns(text: string): string[] {
    const patterns: string[] = [];
    
    // Common action verbs in tool requests
    const actionVerbs = ['get', 'fetch', 'retrieve', 'create', 'generate', 'calculate', 'convert', 'parse', 'validate', 'send', 'post', 'update', 'delete'];
    const foundVerbs = actionVerbs.filter(verb => text.includes(verb));
    patterns.push(...foundVerbs);
    
    // Domain-specific keywords
    const domains = ['weather', 'price', 'bitcoin', 'crypto', 'api', 'http', 'json', 'xml', 'email', 'sms', 'database', 'file'];
    const foundDomains = domains.filter(domain => text.includes(domain));
    patterns.push(...foundDomains);
    
    // Data formats
    const formats = ['json', 'xml', 'csv', 'html', 'text', 'binary'];
    const foundFormats = formats.filter(format => text.includes(format));
    patterns.push(...foundFormats);
    
    return patterns.length > 0 ? patterns : ['generic'];
  }

  /**
   * Calculate similarity between two task descriptions
   */
  private calculateSimilarity(text1: string, text2: string): number {
    const patterns1 = new Set(this.extractPatterns(text1.toLowerCase()));
    const patterns2 = new Set(this.extractPatterns(text2.toLowerCase()));
    
    const intersection = new Set([...patterns1].filter(x => patterns2.has(x)));
    const union = new Set([...patterns1, ...patterns2]);
    
    return union.size > 0 ? intersection.size / union.size : 0;
  }

  /**
   * Store successful code generation result in cache
   */
  async cacheGeneratedTool(taskDescription: string, generatedTool: GeneratedTool): Promise<void> {
    try {
      const cacheKey = this.generateCacheKey(taskDescription);
      const now = Date.now();
      const ttl = Math.floor((now + (PerformanceCache.CACHE_TTL_HOURS * 60 * 60 * 1000)) / 1000);

      const cacheEntry: CacheEntry = {
        cacheKey,
        taskPattern: taskDescription,
        generatedTool,
        usageCount: 1,
        lastUsed: now,
        createdAt: now,
        ttl
      };

      await this.dynamoClient.send(new PutCommand({
        TableName: this.cacheTableName,
        Item: cacheEntry,
        ConditionExpression: 'attribute_not_exists(cacheKey)'
      }));

      console.log(`📦 Cached generated tool for pattern: ${cacheKey}`);
    } catch (error: any) {
      if (error.name !== 'ConditionalCheckFailedException') {
        console.error('❌ Failed to cache generated tool:', error);
      }
      // If item already exists, update usage count
      await this.incrementUsageCount(this.generateCacheKey(taskDescription));
    }
  }

  /**
   * Retrieve cached tool by task description with similarity matching
   */
  async getCachedTool(taskDescription: string): Promise<GeneratedTool | null> {
    try {
      const cacheKey = this.generateCacheKey(taskDescription);
      
      // First try exact pattern match
      const exactMatch = await this.dynamoClient.send(new GetCommand({
        TableName: this.cacheTableName,
        Key: { cacheKey }
      }));

      if (exactMatch.Item) {
        await this.incrementUsageCount(cacheKey);
        console.log(`🎯 Cache hit (exact): ${cacheKey}`);
        return exactMatch.Item.generatedTool as GeneratedTool;
      }

      // If no exact match, try similarity matching
      const similarTool = await this.findSimilarTool(taskDescription);
      if (similarTool) {
        await this.incrementUsageCount(similarTool.cacheKey);
        console.log(`🎯 Cache hit (similar): ${similarTool.cacheKey}`);
        return similarTool.generatedTool;
      }

      console.log(`❌ Cache miss for: ${cacheKey}`);
      return null;
    } catch (error) {
      console.error('❌ Failed to retrieve cached tool:', error);
      return null;
    }
  }

  /**
   * Find similar cached tools using pattern matching
   */
  private async findSimilarTool(taskDescription: string): Promise<CacheEntry | null> {
    try {
      // Query recent cache entries for similarity matching
      const result = await this.dynamoClient.send(new QueryCommand({
        TableName: this.cacheTableName,
        IndexName: 'LastUsedIndex', // Assuming we have a GSI on lastUsed
        KeyConditionExpression: 'lastUsed > :threshold',
        ExpressionAttributeValues: {
          ':threshold': Date.now() - (24 * 60 * 60 * 1000) // Last 24 hours
        },
        Limit: 50 // Limit for performance
      }));

      if (!result.Items || result.Items.length === 0) {
        return null;
      }

      // Find the most similar tool
      let bestMatch: CacheEntry | null = null;
      let bestSimilarity = 0;

      for (const item of result.Items) {
        const cacheEntry = item as CacheEntry;
        const similarity = this.calculateSimilarity(taskDescription, cacheEntry.taskPattern);
        
        if (similarity > PerformanceCache.SIMILARITY_THRESHOLD && similarity > bestSimilarity) {
          bestSimilarity = similarity;
          bestMatch = cacheEntry;
        }
      }

      return bestMatch;
    } catch (error) {
      console.error('❌ Failed to find similar tools:', error);
      return null;
    }
  }

  /**
   * Increment usage count for a cached tool
   */
  private async incrementUsageCount(cacheKey: string): Promise<void> {
    try {
      // Use UpdateCommand instead of PutCommand for updating
      const { UpdateCommand } = await import('@aws-sdk/lib-dynamodb');
      await this.dynamoClient.send(new UpdateCommand({
        TableName: this.cacheTableName,
        Key: { cacheKey },
        UpdateExpression: 'ADD usageCount :inc SET lastUsed = :now',
        ExpressionAttributeValues: {
          ':inc': 1,
          ':now': Date.now()
        }
      }));
    } catch (error) {
      console.error('❌ Failed to increment usage count:', error);
    }
  }

  /**
   * Store reusable code template
   */
  async cacheTemplate(templateId: string, category: string, template: string, schema: string, dependencies: string[]): Promise<void> {
    try {
      const now = Date.now();
      const templateEntry: TemplateEntry = {
        templateId,
        category,
        template,
        schema,
        dependencies,
        usageCount: 0,
        lastUsed: now,
        createdAt: now
      };

      await this.dynamoClient.send(new PutCommand({
        TableName: this.templateTableName,
        Item: templateEntry
      }));

      console.log(`📋 Cached template: ${templateId} (${category})`);
    } catch (error) {
      console.error('❌ Failed to cache template:', error);
    }
  }

  /**
   * Retrieve template by ID or category
   */
  async getTemplate(templateId?: string, category?: string): Promise<TemplateEntry | null> {
    try {
      if (templateId) {
        const result = await this.dynamoClient.send(new GetCommand({
          TableName: this.templateTableName,
          Key: { templateId }
        }));
        return result.Item as TemplateEntry || null;
      }

      if (category) {
        const result = await this.dynamoClient.send(new QueryCommand({
          TableName: this.templateTableName,
          IndexName: 'CategoryIndex', // Assuming we have a GSI on category
          KeyConditionExpression: 'category = :category',
          ExpressionAttributeValues: {
            ':category': category
          },
          ScanIndexForward: false, // Get most recently used first
          Limit: 1
        }));

        return result.Items?.[0] as TemplateEntry || null;
      }

      return null;
    } catch (error) {
      console.error('❌ Failed to retrieve template:', error);
      return null;
    }
  }

  /**
   * Get cache statistics for monitoring
   */
  async getCacheStats(): Promise<{
    totalEntries: number;
    totalTemplates: number;
    hitRate: number;
    topPatterns: Array<{ pattern: string; usageCount: number }>;
  }> {
    try {
      // Get cache table stats
      const cacheResult = await this.dynamoClient.send(new QueryCommand({
        TableName: this.cacheTableName,
        Select: 'COUNT'
      }));

      // Get template table stats
      const templateResult = await this.dynamoClient.send(new QueryCommand({
        TableName: this.templateTableName,
        Select: 'COUNT'
      }));

      // Get top patterns (simplified - in production, you'd use analytics)
      const topPatternsResult = await this.dynamoClient.send(new QueryCommand({
        TableName: this.cacheTableName,
        IndexName: 'UsageCountIndex', // Assuming we have a GSI on usageCount
        ScanIndexForward: false,
        Limit: 10
      }));

      const topPatterns = (topPatternsResult.Items || []).map(item => ({
        pattern: item.cacheKey as string,
        usageCount: item.usageCount as number
      }));

      return {
        totalEntries: cacheResult.Count || 0,
        totalTemplates: templateResult.Count || 0,
        hitRate: 0.85, // Placeholder - would calculate from metrics
        topPatterns
      };
    } catch (error) {
      console.error('❌ Failed to get cache stats:', error);
      return {
        totalEntries: 0,
        totalTemplates: 0,
        hitRate: 0,
        topPatterns: []
      };
    }
  }

  /**
   * Clean up old cache entries (called periodically)
   */
  async cleanupCache(): Promise<void> {
    try {
      const cutoffTime = Date.now() - (PerformanceCache.CACHE_TTL_HOURS * 60 * 60 * 1000);
      
      // Query old entries
      const result = await this.dynamoClient.send(new QueryCommand({
        TableName: this.cacheTableName,
        IndexName: 'LastUsedIndex',
        KeyConditionExpression: 'lastUsed < :cutoff',
        ExpressionAttributeValues: {
          ':cutoff': cutoffTime
        }
      }));

      if (result.Items && result.Items.length > 0) {
        // Delete old entries in batches
        const deletePromises = result.Items.map(item =>
          this.dynamoClient.send(new DeleteCommand({
            TableName: this.cacheTableName,
            Key: { cacheKey: item.cacheKey }
          }))
        );

        await Promise.all(deletePromises);
        console.log(`🧹 Cleaned up ${result.Items.length} old cache entries`);
      }
    } catch (error) {
      console.error('❌ Failed to cleanup cache:', error);
    }
  }
}