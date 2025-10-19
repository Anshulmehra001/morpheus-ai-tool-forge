// Jest setup file to configure environment variables for testing

// Set required environment variables for tests
process.env.STATE_TABLE_NAME = 'test-morpheus-state';
process.env.PERFORMANCE_CACHE_TABLE_NAME = 'test-morpheus-performance-cache';
process.env.TEMPLATE_CACHE_TABLE_NAME = 'test-morpheus-template-cache';
process.env.BEDROCK_AGENT_ID = 'test-agent-id';
process.env.BEDROCK_AGENT_ALIAS_ID = 'test-agent-alias-id';
process.env.BEDROCK_MODEL_ID_FOR_CODEGEN = 'anthropic.claude-3-opus-20240229-v1:0';
process.env.AWS_REGION = 'us-east-1';
process.env.GENERATED_TOOLS_PREFIX = 'test-morpheus-tool';
process.env.GENERATED_LAMBDA_ROLE_ARN = 'arn:aws:iam::123456789012:role/test-lambda-role';
process.env.STACK_NAME = 'test-morpheus-stack';
process.env.LOG_LEVEL = 'INFO';
process.env.ENVIRONMENT = 'test';

// Security configuration
process.env.MAX_REQUESTS_PER_MINUTE = '10';
process.env.MAX_REQUESTS_PER_HOUR = '100';
process.env.MAX_REQUESTS_PER_DAY = '500';
process.env.MAX_TOOL_GENERATIONS_PER_DAY = '20';
process.env.MAX_CONCURRENT_FORGE_OPERATIONS = '3';
process.env.ENABLE_SECURITY_MONITORING = 'true';
process.env.SUSPICIOUS_INPUTS_THRESHOLD = '10';
process.env.RATE_LIMIT_THRESHOLD = '20';
process.env.DANGEROUS_CODE_THRESHOLD = '5';
process.env.SYSTEM_ERRORS_THRESHOLD = '5';

// Mock AWS credentials for testing
process.env.AWS_ACCESS_KEY_ID = 'test-access-key';
process.env.AWS_SECRET_ACCESS_KEY = 'test-secret-key';

console.log('Jest setup: Environment variables configured for testing');