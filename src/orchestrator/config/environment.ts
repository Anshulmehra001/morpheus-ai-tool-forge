import { MorpheusConfig, MorpheusError } from '../models/interfaces';

/**
 * Validates and loads environment configuration for Morpheus
 */
export class EnvironmentConfig {
  private static instance: EnvironmentConfig;
  private config: MorpheusConfig;

  private constructor() {
    this.config = this.loadAndValidateConfig();
  }

  public static getInstance(): EnvironmentConfig {
    if (!EnvironmentConfig.instance) {
      EnvironmentConfig.instance = new EnvironmentConfig();
    }
    return EnvironmentConfig.instance;
  }

  public getConfig(): MorpheusConfig {
    return { ...this.config };
  }

  private loadAndValidateConfig(): MorpheusConfig {
    const requiredEnvVars = [
      'STATE_TABLE_NAME',
      'BEDROCK_AGENT_ID',
      'BEDROCK_AGENT_ALIAS_ID',
      'BEDROCK_MODEL_ID_FOR_CODEGEN',
      'AWS_REGION'
    ];

    const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);
    
    if (missingVars.length > 0) {
      const error: MorpheusError = new Error(
        `Missing required environment variables: ${missingVars.join(', ')}`
      ) as MorpheusError;
      error.code = 'MISSING_ENV_VARS';
      error.statusCode = 500;
      error.context = { missingVars };
      throw error;
    }

    // Validate Bedrock Agent ID format (should be alphanumeric)
    const agentIdPattern = /^[A-Z0-9]{10}$/;
    if (!agentIdPattern.test(process.env.BEDROCK_AGENT_ID!)) {
      console.warn('BEDROCK_AGENT_ID format may be invalid. Expected 10 character alphanumeric string.');
    }

    // Validate Bedrock Agent Alias ID format
    const aliasIdPattern = /^[A-Z0-9]{10}$/;
    if (!aliasIdPattern.test(process.env.BEDROCK_AGENT_ALIAS_ID!)) {
      console.warn('BEDROCK_AGENT_ALIAS_ID format may be invalid. Expected 10 character alphanumeric string.');
    }

    return {
      stateTableName: process.env.STATE_TABLE_NAME!,
      bedrockAgentId: process.env.BEDROCK_AGENT_ID!,
      bedrockAgentAliasId: process.env.BEDROCK_AGENT_ALIAS_ID!,
      bedrockModelIdForCodegen: process.env.BEDROCK_MODEL_ID_FOR_CODEGEN!,
      awsRegion: process.env.AWS_REGION!
    };
  }

  /**
   * Validates that all required configuration is present and properly formatted
   */
  public validateConfiguration(): void {
    const config = this.getConfig();
    
    // Check for placeholder values that need to be replaced
    const placeholderValues = ['YOUR_AGENT_ID', 'YOUR_AGENT_ALIAS_ID'];
    
    if (placeholderValues.includes(config.bedrockAgentId)) {
      const error: MorpheusError = new Error(
        'BEDROCK_AGENT_ID is still set to placeholder value. Please update with actual Agent ID.'
      ) as MorpheusError;
      error.code = 'PLACEHOLDER_CONFIG';
      error.statusCode = 500;
      throw error;
    }

    if (placeholderValues.includes(config.bedrockAgentAliasId)) {
      const error: MorpheusError = new Error(
        'BEDROCK_AGENT_ALIAS_ID is still set to placeholder value. Please update with actual Agent Alias ID.'
      ) as MorpheusError;
      error.code = 'PLACEHOLDER_CONFIG';
      error.statusCode = 500;
      throw error;
    }

    console.log('✅ Environment configuration validated successfully');
    console.log(`📊 State Table: ${config.stateTableName}`);
    console.log(`🤖 Bedrock Agent: ${config.bedrockAgentId}`);
    console.log(`🔗 Agent Alias: ${config.bedrockAgentAliasId}`);
    console.log(`🧠 Code Generation Model: ${config.bedrockModelIdForCodegen}`);
    console.log(`🌍 AWS Region: ${config.awsRegion}`);
  }
}