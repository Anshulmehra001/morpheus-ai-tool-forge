import {
  BedrockAgentRuntimeClient,
  BedrockAgentRuntimeClientConfig
} from '@aws-sdk/client-bedrock-agent-runtime';
import {
  BedrockRuntimeClient,
  BedrockRuntimeClientConfig
} from '@aws-sdk/client-bedrock-runtime';
import {
  BedrockClient,
  BedrockClientConfig
} from '@aws-sdk/client-bedrock';
import {
  BedrockAgentClient,
  BedrockAgentClientConfig
} from '@aws-sdk/client-bedrock-agent';
import {
  LambdaClient,
  LambdaClientConfig
} from '@aws-sdk/client-lambda';
import {
  IAMClient,
  IAMClientConfig
} from '@aws-sdk/client-iam';
import {
  DynamoDBClient,
  DynamoDBClientConfig
} from '@aws-sdk/client-dynamodb';
import {
  CloudWatchClient,
  CloudWatchClientConfig
} from '@aws-sdk/client-cloudwatch';
import {
  SNSClient,
  SNSClientConfig
} from '@aws-sdk/client-sns';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { Agent as HttpAgent } from 'http';
import { Agent as HttpsAgent } from 'https';

import { EnvironmentConfig } from '../config/environment';
import { MorpheusConfig } from '../models/interfaces';

/**
 * Factory class for creating and managing AWS SDK clients
 * Implements singleton pattern with connection pooling for optimal performance
 */
export class AWSClientFactory {
  private static instance: AWSClientFactory;
  private config: MorpheusConfig;
  
  // Connection pool configuration
  private static readonly CONNECTION_POOL_CONFIG = {
    maxSockets: 50,
    keepAlive: true,
    keepAliveMsecs: 30000,
    timeout: 60000,
    freeSocketTimeout: 30000,
    maxFreeSockets: 10
  };
  
  // Shared HTTP agents for connection pooling
  private httpAgent!: HttpAgent;
  private httpsAgent!: HttpsAgent;
  private requestHandler!: NodeHttpHandler;
  
  // Client instances (lazy-loaded)
  private _bedrockAgentRuntimeClient?: BedrockAgentRuntimeClient;
  private _bedrockRuntimeClient?: BedrockRuntimeClient;
  private _bedrockClient?: BedrockClient;
  private _bedrockAgentClient?: BedrockAgentClient;
  private _lambdaClient?: LambdaClient;
  private _iamClient?: IAMClient;
  private _dynamoDBClient?: DynamoDBClient;
  private _dynamoDBDocumentClient?: DynamoDBDocumentClient;
  private _cloudWatchClient?: CloudWatchClient;
  private _snsClient?: SNSClient;

  private constructor() {
    this.config = EnvironmentConfig.getInstance().getConfig();
    this.initializeConnectionPool();
  }

  /**
   * Initialize connection pool with optimized HTTP agents
   */
  private initializeConnectionPool(): void {
    // Create HTTP agent with connection pooling
    this.httpAgent = new HttpAgent(AWSClientFactory.CONNECTION_POOL_CONFIG);
    
    // Create HTTPS agent with connection pooling
    this.httpsAgent = new HttpsAgent(AWSClientFactory.CONNECTION_POOL_CONFIG);
    
    // Create shared request handler with connection pooling
    this.requestHandler = new NodeHttpHandler({
      httpAgent: this.httpAgent,
      httpsAgent: this.httpsAgent,
      requestTimeout: 60000,
      connectionTimeout: 5000
    });
    
    console.log('🔗 Initialized connection pool with optimized HTTP agents');
  }

  public static getInstance(): AWSClientFactory {
    if (!AWSClientFactory.instance) {
      AWSClientFactory.instance = new AWSClientFactory();
    }
    return AWSClientFactory.instance;
  }

  /**
   * Get Bedrock Agent Runtime Client for invoking agents
   */
  public getBedrockAgentRuntimeClient(): BedrockAgentRuntimeClient {
    if (!this._bedrockAgentRuntimeClient) {
      const clientConfig: BedrockAgentRuntimeClientConfig = {
        region: this.config.awsRegion,
        maxAttempts: 3,
        requestHandler: new NodeHttpHandler({
          httpAgent: this.httpAgent,
          httpsAgent: this.httpsAgent,
          requestTimeout: 300000, // 5 minutes for complex agent interactions
          connectionTimeout: 5000
        })
      };

      this._bedrockAgentRuntimeClient = new BedrockAgentRuntimeClient(clientConfig);
  console.log('🤖 Initialized Bedrock Agent Runtime Client with connection pooling');
    }
    return this._bedrockAgentRuntimeClient;
  }

  /**
   * Get Bedrock Runtime Client for direct model invocation (code generation)
   */
  public getBedrockRuntimeClient(): BedrockRuntimeClient {
    if (!this._bedrockRuntimeClient) {
      const clientConfig: BedrockRuntimeClientConfig = {
        region: this.config.awsRegion,
        maxAttempts: 3,
        requestHandler: new NodeHttpHandler({
          httpAgent: this.httpAgent,
          httpsAgent: this.httpsAgent,
          requestTimeout: 180000, // 3 minutes for code generation
          connectionTimeout: 5000
        })
      };

      this._bedrockRuntimeClient = new BedrockRuntimeClient(clientConfig);
  console.log('🧠 Initialized Bedrock Runtime Client with connection pooling');
    }
    return this._bedrockRuntimeClient;
  }

  /**
   * Get Bedrock Client for model management operations
   */
  public getBedrockClient(): BedrockClient {
    if (!this._bedrockClient) {
      const clientConfig: BedrockClientConfig = {
        region: this.config.awsRegion,
        maxAttempts: 3,
        requestHandler: this.requestHandler
      };

      this._bedrockClient = new BedrockClient(clientConfig);
      console.log('⚙️ Initialized Bedrock Management Client with connection pooling');
    }
    return this._bedrockClient;
  }

  /**
   * Get Bedrock Agent Client for agent management operations
   */
  public getBedrockAgentClient(): BedrockAgentClient {
    if (!this._bedrockAgentClient) {
      const clientConfig: BedrockAgentClientConfig = {
        region: this.config.awsRegion,
        maxAttempts: 3,
        requestHandler: this.requestHandler
      };

      this._bedrockAgentClient = new BedrockAgentClient(clientConfig);
      console.log('🤖 Initialized Bedrock Agent Management Client with connection pooling');
    }
    return this._bedrockAgentClient;
  }

  /**
   * Get Lambda Client for function deployment and management
   */
  public getLambdaClient(): LambdaClient {
    if (!this._lambdaClient) {
      const clientConfig: LambdaClientConfig = {
        region: this.config.awsRegion,
        maxAttempts: 3,
        requestHandler: new NodeHttpHandler({
          httpAgent: this.httpAgent,
          httpsAgent: this.httpsAgent,
          requestTimeout: 120000, // 2 minutes for deployment operations
          connectionTimeout: 5000
        })
      };

      this._lambdaClient = new LambdaClient(clientConfig);
      console.log('⚡ Initialized Lambda Client with connection pooling');
    }
    return this._lambdaClient;
  }

  /**
   * Get IAM Client for role and policy management
   */
  public getIAMClient(): IAMClient {
    if (!this._iamClient) {
      const clientConfig: IAMClientConfig = {
        region: this.config.awsRegion,
        maxAttempts: 3,
        requestHandler: this.requestHandler
      };

      this._iamClient = new IAMClient(clientConfig);
      console.log('🔐 Initialized IAM Client with connection pooling');
    }
    return this._iamClient;
  }

  /**
   * Get DynamoDB Client for low-level operations with connection pooling
   */
  public getDynamoDBClient(): DynamoDBClient {
    if (!this._dynamoDBClient) {
      const clientConfig: DynamoDBClientConfig = {
        region: this.config.awsRegion,
        maxAttempts: 3,
        requestHandler: new NodeHttpHandler({
          httpAgent: this.httpAgent,
          httpsAgent: this.httpsAgent,
          requestTimeout: 30000, // 30 seconds for database operations
          connectionTimeout: 2000 // Faster connection timeout for DB operations
        })
      };

      this._dynamoDBClient = new DynamoDBClient(clientConfig);
      console.log('📊 Initialized DynamoDB Client with connection pooling');
    }
    return this._dynamoDBClient;
  }

  /**
   * Get DynamoDB Document Client for high-level operations
   */
  public getDynamoDBDocumentClient(): DynamoDBDocumentClient {
    if (!this._dynamoDBDocumentClient) {
      const dynamoDBClient = this.getDynamoDBClient();
      
      this._dynamoDBDocumentClient = DynamoDBDocumentClient.from(dynamoDBClient, {
        marshallOptions: {
          convertEmptyValues: false,
          removeUndefinedValues: true,
          convertClassInstanceToMap: false,
        },
        unmarshallOptions: {
          wrapNumbers: false,
        },
      });
      
      console.log('📋 Initialized DynamoDB Document Client');
    }
    return this._dynamoDBDocumentClient;
  }

  /**
   * Get CloudWatch Client for monitoring operations
   */
  public getCloudWatchClient(): CloudWatchClient {
    if (!this._cloudWatchClient) {
      const clientConfig: CloudWatchClientConfig = {
        region: this.config.awsRegion,
        maxAttempts: 3,
        requestHandler: this.requestHandler
      };

      this._cloudWatchClient = new CloudWatchClient(clientConfig);
      console.log('📈 Initialized CloudWatch Client with connection pooling');
    }
    return this._cloudWatchClient;
  }

  /**
   * Get SNS Client for alerting operations
   */
  public getSNSClient(): SNSClient {
    if (!this._snsClient) {
      const clientConfig: SNSClientConfig = {
        region: this.config.awsRegion,
        maxAttempts: 3,
        requestHandler: this.requestHandler
      };

      this._snsClient = new SNSClient(clientConfig);
      console.log('📣 Initialized SNS Client with connection pooling');
    }
    return this._snsClient;
  }

  /**
   * Get the current configuration
   */
  public getConfig(): MorpheusConfig {
    return { ...this.config };
  }

  /**
   * Get connection pool statistics for monitoring
   */
  public getConnectionPoolStats(): {
    httpAgent: { sockets: number; freeSockets: number };
    httpsAgent: { sockets: number; freeSockets: number };
  } {
    return {
      httpAgent: {
        sockets: Object.keys(this.httpAgent.sockets).length,
        freeSockets: Object.keys(this.httpAgent.freeSockets).length
      },
      httpsAgent: {
        sockets: Object.keys(this.httpsAgent.sockets).length,
        freeSockets: Object.keys(this.httpsAgent.freeSockets).length
      }
    };
  }

  /**
   * Cleanup method to destroy all clients and connection pools (useful for testing)
   */
  public destroyClients(): void {
    this._bedrockAgentRuntimeClient?.destroy();
    this._bedrockRuntimeClient?.destroy();
    this._bedrockClient?.destroy();
    this._bedrockAgentClient?.destroy();
    this._lambdaClient?.destroy();
    this._iamClient?.destroy();
    this._dynamoDBClient?.destroy();
  this._cloudWatchClient?.destroy();
  this._snsClient?.destroy();
    
    // Destroy HTTP agents and their connection pools
    this.httpAgent?.destroy();
    this.httpsAgent?.destroy();
    
    // Reset all client instances
    this._bedrockAgentRuntimeClient = undefined;
    this._bedrockRuntimeClient = undefined;
    this._bedrockClient = undefined;
    this._bedrockAgentClient = undefined;
    this._lambdaClient = undefined;
    this._iamClient = undefined;
    this._dynamoDBClient = undefined;
    this._dynamoDBDocumentClient = undefined;
  this._cloudWatchClient = undefined;
  this._snsClient = undefined;
    
    console.log('🧹 All AWS clients and connection pools destroyed');
  }
}