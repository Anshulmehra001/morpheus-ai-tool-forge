import { EnvironmentConfig } from '../../config/environment';
import { MorpheusError } from '../../models/interfaces';

describe('EnvironmentConfig', () => {
  let originalEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    // Save original environment
    originalEnv = { ...process.env };
    
    // Clear environment variables
    delete process.env.STATE_TABLE_NAME;
    delete process.env.BEDROCK_AGENT_ID;
    delete process.env.BEDROCK_AGENT_ALIAS_ID;
    delete process.env.BEDROCK_MODEL_ID_FOR_CODEGEN;
    delete process.env.AWS_REGION;

    // Reset singleton instance
    (EnvironmentConfig as any).instance = undefined;
  });

  afterEach(() => {
    // Restore original environment
    process.env = originalEnv;
    
    // Reset singleton instance
    (EnvironmentConfig as any).instance = undefined;
  });

  describe('getInstance', () => {
    it('should create a singleton instance', () => {
      // Set up valid environment
      process.env.STATE_TABLE_NAME = 'test-table';
      process.env.BEDROCK_AGENT_ID = 'ABCDEFGHIJ';
      process.env.BEDROCK_AGENT_ALIAS_ID = 'KLMNOPQRST';
      process.env.BEDROCK_MODEL_ID_FOR_CODEGEN = 'anthropic.claude-3-opus-20240229-v1:0';
      process.env.AWS_REGION = 'us-east-1';

      const instance1 = EnvironmentConfig.getInstance();
      const instance2 = EnvironmentConfig.getInstance();

      expect(instance1).toBe(instance2);
    });
  });

  describe('loadAndValidateConfig', () => {
    it('should load valid configuration successfully', () => {
      process.env.STATE_TABLE_NAME = 'morpheus-state-table';
      process.env.BEDROCK_AGENT_ID = 'ABCDEFGHIJ';
      process.env.BEDROCK_AGENT_ALIAS_ID = 'KLMNOPQRST';
      process.env.BEDROCK_MODEL_ID_FOR_CODEGEN = 'anthropic.claude-3-opus-20240229-v1:0';
      process.env.AWS_REGION = 'us-east-1';

      const config = EnvironmentConfig.getInstance();
      const result = config.getConfig();

      expect(result).toEqual({
        stateTableName: 'morpheus-state-table',
        bedrockAgentId: 'ABCDEFGHIJ',
        bedrockAgentAliasId: 'KLMNOPQRST',
        bedrockModelIdForCodegen: 'anthropic.claude-3-opus-20240229-v1:0',
        awsRegion: 'us-east-1'
      });
    });

    it('should throw error for missing environment variables', () => {
      process.env.STATE_TABLE_NAME = 'test-table';
      // Missing other required variables

      expect(() => {
        EnvironmentConfig.getInstance();
      }).toThrow();

      try {
        EnvironmentConfig.getInstance();
      } catch (error) {
        const morpheusError = error as MorpheusError;
        expect(morpheusError.code).toBe('MISSING_ENV_VARS');
        expect(morpheusError.statusCode).toBe(500);
        expect(morpheusError.message).toContain('Missing required environment variables');
      }
    });

    it('should identify all missing environment variables', () => {
      try {
        EnvironmentConfig.getInstance();
      } catch (error) {
        const morpheusError = error as MorpheusError;
        expect(morpheusError.context?.missingVars).toEqual([
          'STATE_TABLE_NAME',
          'BEDROCK_AGENT_ID',
          'BEDROCK_AGENT_ALIAS_ID',
          'BEDROCK_MODEL_ID_FOR_CODEGEN',
          'AWS_REGION'
        ]);
      }
    });
  });

  describe('validateConfiguration', () => {
    it('should validate configuration successfully', () => {
      process.env.STATE_TABLE_NAME = 'morpheus-state-table';
      process.env.BEDROCK_AGENT_ID = 'ABCDEFGHIJ';
      process.env.BEDROCK_AGENT_ALIAS_ID = 'KLMNOPQRST';
      process.env.BEDROCK_MODEL_ID_FOR_CODEGEN = 'anthropic.claude-3-opus-20240229-v1:0';
      process.env.AWS_REGION = 'us-east-1';

      const config = EnvironmentConfig.getInstance();
      
      expect(() => {
        config.validateConfiguration();
      }).not.toThrow();
    });

    it('should throw error for placeholder agent ID', () => {
      process.env.STATE_TABLE_NAME = 'morpheus-state-table';
      process.env.BEDROCK_AGENT_ID = 'YOUR_AGENT_ID';
      process.env.BEDROCK_AGENT_ALIAS_ID = 'KLMNOPQRST';
      process.env.BEDROCK_MODEL_ID_FOR_CODEGEN = 'anthropic.claude-3-opus-20240229-v1:0';
      process.env.AWS_REGION = 'us-east-1';

      const config = EnvironmentConfig.getInstance();
      
      expect(() => {
        config.validateConfiguration();
      }).toThrow();

      try {
        config.validateConfiguration();
      } catch (error) {
        const morpheusError = error as MorpheusError;
        expect(morpheusError.code).toBe('PLACEHOLDER_CONFIG');
        expect(morpheusError.message).toContain('BEDROCK_AGENT_ID is still set to placeholder value');
      }
    });

    it('should throw error for placeholder agent alias ID', () => {
      process.env.STATE_TABLE_NAME = 'morpheus-state-table';
      process.env.BEDROCK_AGENT_ID = 'ABCDEFGHIJ';
      process.env.BEDROCK_AGENT_ALIAS_ID = 'YOUR_AGENT_ALIAS_ID';
      process.env.BEDROCK_MODEL_ID_FOR_CODEGEN = 'anthropic.claude-3-opus-20240229-v1:0';
      process.env.AWS_REGION = 'us-east-1';

      const config = EnvironmentConfig.getInstance();
      
      expect(() => {
        config.validateConfiguration();
      }).toThrow();

      try {
        config.validateConfiguration();
      } catch (error) {
        const morpheusError = error as MorpheusError;
        expect(morpheusError.code).toBe('PLACEHOLDER_CONFIG');
        expect(morpheusError.message).toContain('BEDROCK_AGENT_ALIAS_ID is still set to placeholder value');
      }
    });
  });

  describe('getConfig', () => {
    it('should return a copy of the configuration', () => {
      process.env.STATE_TABLE_NAME = 'morpheus-state-table';
      process.env.BEDROCK_AGENT_ID = 'ABCDEFGHIJ';
      process.env.BEDROCK_AGENT_ALIAS_ID = 'KLMNOPQRST';
      process.env.BEDROCK_MODEL_ID_FOR_CODEGEN = 'anthropic.claude-3-opus-20240229-v1:0';
      process.env.AWS_REGION = 'us-east-1';

      const config = EnvironmentConfig.getInstance();
      const result1 = config.getConfig();
      const result2 = config.getConfig();

      expect(result1).toEqual(result2);
      expect(result1).not.toBe(result2); // Should be different objects (copies)
    });
  });
});