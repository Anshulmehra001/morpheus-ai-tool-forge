import { AWSClientFactory } from '../../clients/aws-clients';
import { EnvironmentConfig } from '../../config/environment';

// Mock the EnvironmentConfig
jest.mock('../../config/environment');

describe('AWSClientFactory', () => {
  let mockEnvironmentConfig: jest.Mocked<EnvironmentConfig>;
  let originalConsoleLog: typeof console.log;
  const countLogMessages = (substring: string): number =>
    (console.log as jest.Mock).mock.calls.filter(call => typeof call[0] === 'string' && call[0].includes(substring)).length;

  beforeEach(() => {
    // Mock console.log to avoid noise in tests
    originalConsoleLog = console.log;
    console.log = jest.fn();

    // Setup mock environment config
    mockEnvironmentConfig = {
      getConfig: jest.fn().mockReturnValue({
        stateTableName: 'test-table',
        bedrockAgentId: 'ABCDEFGHIJ',
        bedrockAgentAliasId: 'KLMNOPQRST',
        bedrockModelIdForCodegen: 'anthropic.claude-3-opus-20240229-v1:0',
        awsRegion: 'us-east-1'
      }),
      validateConfiguration: jest.fn()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any;

    (EnvironmentConfig.getInstance as jest.Mock).mockReturnValue(mockEnvironmentConfig);

    // Reset singleton instance
    (AWSClientFactory as any).instance = undefined;
  });

  afterEach(() => {
    // Restore console.log
    console.log = originalConsoleLog;

    // Reset singleton instance
    (AWSClientFactory as any).instance = undefined;
    
    jest.clearAllMocks();
  });

  describe('getInstance', () => {
    it('should create a singleton instance', () => {
      const instance1 = AWSClientFactory.getInstance();
      const instance2 = AWSClientFactory.getInstance();

      expect(instance1).toBe(instance2);
    });
  });

  describe('client initialization', () => {
    let clientFactory: AWSClientFactory;

    beforeEach(() => {
      clientFactory = AWSClientFactory.getInstance();
    });

    it('should initialize BedrockAgentRuntimeClient with correct configuration', () => {
      const client = clientFactory.getBedrockAgentRuntimeClient();
      
      expect(client).toBeDefined();
      expect(console.log).toHaveBeenCalledWith('🤖 Initialized Bedrock Agent Runtime Client with connection pooling');
    });

    it('should reuse BedrockAgentRuntimeClient instance', () => {
      const client1 = clientFactory.getBedrockAgentRuntimeClient();
      const client2 = clientFactory.getBedrockAgentRuntimeClient();
      
      expect(client1).toBe(client2);
      expect(countLogMessages('🤖 Initialized Bedrock Agent Runtime Client')).toBe(1);
    });

    it('should initialize BedrockRuntimeClient with correct configuration', () => {
      const client = clientFactory.getBedrockRuntimeClient();
      
      expect(client).toBeDefined();
      expect(console.log).toHaveBeenCalledWith('🧠 Initialized Bedrock Runtime Client with connection pooling');
    });

    it('should initialize BedrockClient with correct configuration', () => {
      const client = clientFactory.getBedrockClient();
      
      expect(client).toBeDefined();
      expect(console.log).toHaveBeenCalledWith('⚙️ Initialized Bedrock Management Client with connection pooling');
    });

    it('should initialize LambdaClient with correct configuration', () => {
      const client = clientFactory.getLambdaClient();
      
      expect(client).toBeDefined();
      expect(console.log).toHaveBeenCalledWith('⚡ Initialized Lambda Client with connection pooling');
    });

    it('should initialize IAMClient with correct configuration', () => {
      const client = clientFactory.getIAMClient();
      
      expect(client).toBeDefined();
      expect(console.log).toHaveBeenCalledWith('🔐 Initialized IAM Client with connection pooling');
    });

    it('should initialize DynamoDBClient with correct configuration', () => {
      const client = clientFactory.getDynamoDBClient();
      
      expect(client).toBeDefined();
      expect(console.log).toHaveBeenCalledWith('📊 Initialized DynamoDB Client with connection pooling');
    });

    it('should initialize DynamoDBDocumentClient with correct configuration', () => {
      const client = clientFactory.getDynamoDBDocumentClient();
      
      expect(client).toBeDefined();
      expect(console.log).toHaveBeenCalledWith('📋 Initialized DynamoDB Document Client');
    });

    it('should return configuration copy', () => {
      const config = clientFactory.getConfig();
      
      expect(config).toEqual({
        stateTableName: 'test-table',
        bedrockAgentId: 'ABCDEFGHIJ',
        bedrockAgentAliasId: 'KLMNOPQRST',
        bedrockModelIdForCodegen: 'anthropic.claude-3-opus-20240229-v1:0',
        awsRegion: 'us-east-1'
      });
      expect(mockEnvironmentConfig.getConfig).toHaveBeenCalled();
    });
  });

  describe('destroyClients', () => {
    it('should destroy all clients and reset instances', () => {
      const clientFactory = AWSClientFactory.getInstance();
      
      // Initialize some clients
      const bedrockClient = clientFactory.getBedrockAgentRuntimeClient();
      const lambdaClient = clientFactory.getLambdaClient();
      
      // Mock the destroy methods
      bedrockClient.destroy = jest.fn();
      lambdaClient.destroy = jest.fn();
      
      // Destroy clients
      clientFactory.destroyClients();
      
  expect(console.log).toHaveBeenCalledWith('🧹 All AWS clients and connection pools destroyed');
      
      // Verify new instances are created after destroy
      const newBedrockClient = clientFactory.getBedrockAgentRuntimeClient();
      expect(newBedrockClient).not.toBe(bedrockClient);
    });
  });
});