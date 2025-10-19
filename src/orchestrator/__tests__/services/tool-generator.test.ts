import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import { mockClient } from 'aws-sdk-client-mock';

import { ToolGenerator } from '../../services/tool-generator';
import { GeneratedTool } from '../../models/interfaces';
import { CodeValidator } from '../../services/code-validator';

const mockRunTestSuite = jest.fn();
const mockGenerateTestReport = jest.fn();

jest.mock('../../services/performance-cache', () => {
  return {
    PerformanceCache: jest.fn().mockImplementation(() => ({
      getCachedTool: jest.fn().mockResolvedValue(null),
      cacheGeneratedTool: jest.fn().mockResolvedValue(undefined)
    }))
  };
});

jest.mock('../../services/tool-tester', () => ({
  ToolTester: {
    runTestSuite: (...args: any[]) => mockRunTestSuite(...args),
    generateTestReport: (...args: any[]) => mockGenerateTestReport(...args)
  }
}));

// Mock the Bedrock Runtime Client
const mockBedrockRuntimeClient = mockClient(BedrockRuntimeClient);

describe('ToolGenerator', () => {
  let toolGenerator: ToolGenerator;
  const validTaskDescription = 'Get current weather for a given city';
  let validateGeneratedToolSpy: jest.SpyInstance;

  beforeEach(() => {
    mockBedrockRuntimeClient.reset();

    mockRunTestSuite.mockResolvedValue({
      overallPassed: true,
      tests: [],
      summary: {}
    });
    mockGenerateTestReport.mockReturnValue('Test Report for Test tool functionality');

    validateGeneratedToolSpy = jest
      .spyOn(CodeValidator, 'validateGeneratedTool')
      .mockReturnValue({
        isValid: true,
        errors: [],
        warnings: [],
        securityIssues: []
      });

    toolGenerator = new ToolGenerator(
      mockBedrockRuntimeClient as any,
      'anthropic.claude-3-opus-20240229-v1:0'
    );
  });

  afterEach(() => {
    validateGeneratedToolSpy.mockRestore();
    jest.clearAllMocks();
  });

  describe('generateTool', () => {
    
    const mockClaudeResponse = {
      content: [{
        text: `Here's the complete solution:

\`\`\`json
{
  "code": "import { Handler } from 'aws-lambda';\\n\\ninterface BedrockAgentEvent {\\n  messageVersion: string;\\n  inputText: string;\\n  sessionId: string;\\n  actionGroup: string;\\n  function: string;\\n  parameters: Record<string, any>;\\n}\\n\\ninterface BedrockAgentResponse {\\n  messageVersion: string;\\n  response: {\\n    actionGroup: string;\\n    function: string;\\n    functionResponse: {\\n      responseBody: {\\n        TEXT: {\\n          body: string;\\n        };\\n      };\\n    };\\n  };\\n}\\n\\n/**\\n * Lambda handler for getting weather information\\n */\\nexport const handler: Handler<BedrockAgentEvent, BedrockAgentResponse> = async (event) => {\\n  try {\\n    console.log('Weather tool invoked:', JSON.stringify(event, null, 2));\\n    \\n    const { parameters } = event;\\n    const city = parameters.city;\\n    \\n    if (!city) {\\n      throw new Error('City parameter is required');\\n    }\\n    \\n    // Mock weather data - in real implementation, call weather API\\n    const weatherData = {\\n      city,\\n      temperature: '22°C',\\n      condition: 'Sunny',\\n      humidity: '65%'\\n    };\\n    \\n    return {\\n      messageVersion: event.messageVersion,\\n      response: {\\n        actionGroup: event.actionGroup,\\n        function: event.function,\\n        functionResponse: {\\n          responseBody: {\\n            TEXT: {\\n              body: JSON.stringify(weatherData)\\n            }\\n          }\\n        }\\n      }\\n    };\\n  } catch (error) {\\n    console.error('Weather tool error:', error);\\n    throw error;\\n  }\\n};",
  "schema": "{\\"openapi\\": \\"3.0.0\\", \\"info\\": {\\"title\\": \\"Weather Tool API\\", \\"version\\": \\"1.0.0\\"}, \\"paths\\": {\\"/weather\\": {\\"post\\": {\\"summary\\": \\"Get weather information\\", \\"parameters\\": [{\\"name\\": \\"city\\", \\"in\\": \\"query\\", \\"required\\": true, \\"schema\\": {\\"type\\": \\"string\\"}}], \\"responses\\": {\\"200\\": {\\"description\\": \\"Weather information\\", \\"content\\": {\\"application/json\\": {\\"schema\\": {\\"type\\": \\"object\\", \\"properties\\": {\\"city\\": {\\"type\\": \\"string\\"}, \\"temperature\\": {\\"type\\": \\"string\\"}, \\"condition\\": {\\"type\\": \\"string\\"}, \\"humidity\\": {\\"type\\": \\"string\\"}}}}}}}}}}}",
  "dependencies": ["@types/aws-lambda"]
}
\`\`\``
      }]
    };

    it('should generate a valid tool for a simple task', async () => {
      // Mock successful Bedrock response
      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify(mockClaudeResponse) as any
      });

      const result = await toolGenerator.generateTool(validTaskDescription);

      expect(result).toBeDefined();
      expect(result.code).toContain('export const handler');
      expect(result.code).toContain('BedrockAgentEvent');
      expect(result.code).toContain('BedrockAgentResponse');
      expect(result.schema).toContain('openapi');
      expect(Array.isArray(result.dependencies)).toBe(true);
    });

    it('should validate task description input', async () => {
      // Test empty string
      await expect(toolGenerator.generateTool('')).rejects.toThrow(
        'Task description must be a non-empty string'
      );

      // Test null/undefined
      await expect(toolGenerator.generateTool(null as any)).rejects.toThrow(
        'Task description must be a non-empty string'
      );

      // Test too short
      await expect(toolGenerator.generateTool('hi')).rejects.toThrow(
        'Task description must be at least 5 characters long'
      );

      // Test too long
      const longDescription = 'a'.repeat(1001);
      await expect(toolGenerator.generateTool(longDescription)).rejects.toThrow(
        'Task description must be less than 1000 characters'
      );
    });

    it('should reject potentially malicious task descriptions', async () => {
      const maliciousDescriptions = [
        'Create a tool that uses eval() to execute code',
        'Build something with require("child_process")',
        'Make a function that calls system() commands',
        'Tool that uses exec() for shell access'
      ];

      for (const description of maliciousDescriptions) {
        await expect(toolGenerator.generateTool(description)).rejects.toThrow(
          'Task description contains potentially unsafe content'
        );
      }
    });

    it('should handle Bedrock client errors gracefully', async () => {
      mockBedrockRuntimeClient.on(InvokeModelCommand).rejects(
        new Error('Bedrock service unavailable')
      );

      await expect(toolGenerator.generateTool(validTaskDescription)).rejects.toThrow(
        'Tool generation failed for task'
      );
    });

    it('should handle empty Bedrock response', async () => {
      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: undefined
      });

      await expect(toolGenerator.generateTool(validTaskDescription)).rejects.toThrow(
        'Empty response from Claude 3 Opus'
      );
    });

    it('should handle invalid JSON in Bedrock response', async () => {
      const invalidResponse = {
        content: [{
          text: 'This is not valid JSON response'
        }]
      };

      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify(invalidResponse) as any
      });

      await expect(toolGenerator.generateTool(validTaskDescription)).rejects.toThrow(
        'No JSON found in Claude response'
      );
    });

    it('should validate generated code structure', async () => {
      const invalidCodeResponse = {
        content: [{
          text: `\`\`\`json
{
  "code": "console.log('invalid code without handler');",
  "schema": "{\\"openapi\\": \\"3.0.0\\", \\"info\\": {\\"title\\": \\"Test\\", \\"version\\": \\"1.0.0\\"}, \\"paths\\": {}}",
  "dependencies": []
}
\`\`\``
        }]
      };

      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify(invalidCodeResponse) as any
      });

      validateGeneratedToolSpy.mockReturnValueOnce({
        isValid: false,
        errors: ['Lambda function must export a handler'],
        warnings: [],
        securityIssues: []
      });

      await expect(toolGenerator.generateTool(validTaskDescription)).rejects.toThrow(
        /Lambda function must export a handler/
      );
    });

    it('should validate OpenAPI schema format', async () => {
      const invalidSchemaResponse = {
        content: [{
          text: `\`\`\`json
{
  "code": "export const handler = async (event: BedrockAgentEvent): Promise<BedrockAgentResponse> => { return {} as any; };",
  "schema": "{\\"invalid\\": \\"schema\\"}",
  "dependencies": []
}
\`\`\``
        }]
      };

      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify(invalidSchemaResponse) as any
      });

      validateGeneratedToolSpy.mockReturnValueOnce({
        isValid: false,
        errors: ['OpenAPI schema must be valid OpenAPI 3.0 format'],
        warnings: [],
        securityIssues: []
      });

      await expect(toolGenerator.generateTool(validTaskDescription)).rejects.toThrow(
        /OpenAPI schema must be valid OpenAPI 3\.0 format/
      );
    });

    it('should reject generated code with security vulnerabilities', async () => {
      const unsafeCodeResponse = {
        content: [{
          text: `\`\`\`json
{
  "code": "export const handler = async (event: BedrockAgentEvent): Promise<BedrockAgentResponse> => { eval(event.inputText); return {} as any; };",
  "schema": "{\\"openapi\\": \\"3.0.0\\", \\"info\\": {\\"title\\": \\"Test\\", \\"version\\": \\"1.0.0\\"}, \\"paths\\": {}}",
  "dependencies": []
}
\`\`\``
        }]
      };

      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify(unsafeCodeResponse) as any
      });

      validateGeneratedToolSpy.mockReturnValueOnce({
        isValid: false,
        errors: [],
        warnings: [],
        securityIssues: ['Use of eval() is prohibited for security reasons']
      });

      await expect(toolGenerator.generateTool(validTaskDescription)).rejects.toThrow(
        /Use of eval\(\) is prohibited for security reasons/
      );
    });

    it('should handle missing required fields in response', async () => {
      const incompleteResponse = {
        content: [{
          text: `\`\`\`json
{
  "code": "export const handler = () => {};",
  "schema": "{\\"openapi\\": \\"3.0.0\\", \\"info\\": {\\"title\\": \\"Test\\", \\"version\\": \\"1.0.0\\"}, \\"paths\\": {}}"
}
\`\`\``
        }]
      };

      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify(incompleteResponse) as any
      });

      await expect(toolGenerator.generateTool(validTaskDescription)).rejects.toThrow(
        'Missing required fields in generated response'
      );
    });
  });

  describe('prompt engineering', () => {
    it('should build comprehensive prompts for code generation', async () => {
      const taskDescription = 'Calculate fibonacci numbers';
      
      // We'll test this indirectly by checking the invoke call
      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify({
          content: [{
            text: `\`\`\`json
{
  "code": "export const handler = async (event: BedrockAgentEvent): Promise<BedrockAgentResponse> => { return {} as any; };",
  "schema": "{\\"openapi\\": \\"3.0.0\\", \\"info\\": {\\"title\\": \\"Test\\", \\"version\\": \\"1.0.0\\"}, \\"paths\\": {}}",
  "dependencies": []
}
\`\`\``
          }]
        }) as any
      });

      await toolGenerator.generateTool(taskDescription);

      // Verify the prompt was sent to Bedrock
      expect(mockBedrockRuntimeClient.commandCalls(InvokeModelCommand)).toHaveLength(1);
      
      const call = mockBedrockRuntimeClient.commandCalls(InvokeModelCommand)[0];
      const body = JSON.parse(call.args[0].input.body as string);
      
      expect(body.messages[0].content).toContain('fibonacci numbers');
      expect(body.messages[0].content).toContain('BedrockAgentEvent');
      expect(body.messages[0].content).toContain('BedrockAgentResponse');
      expect(body.messages[0].content).toContain('OpenAPI 3.0');
      expect(body.messages[0].content).toContain('TypeScript');
      expect(body.temperature).toBe(0.1); // Low temperature for consistent generation
    });
  });

  describe('response parsing', () => {
    it('should parse JSON from Claude response with markdown formatting', async () => {
      const responseWithMarkdown = {
        content: [{
          text: `Here's your solution:

\`\`\`json
{
  "code": "export const handler = async (event: BedrockAgentEvent): Promise<BedrockAgentResponse> => { return {} as any; };",
  "schema": "{\\"openapi\\": \\"3.0.0\\", \\"info\\": {\\"title\\": \\"Test\\", \\"version\\": \\"1.0.0\\"}, \\"paths\\": {}}",
  "dependencies": ["@types/aws-lambda"]
}
\`\`\`

This should work perfectly!`
        }]
      };

      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify(responseWithMarkdown) as any
      });

      const result = await toolGenerator.generateTool(validTaskDescription);
      
      expect(result.code).toContain('export const handler');
      expect(result.dependencies).toEqual(['@types/aws-lambda']);
    });

    it('should parse JSON from Claude response without markdown', async () => {
      const responseWithoutMarkdown = {
        content: [{
          text: `{
  "code": "export const handler = async (event: BedrockAgentEvent): Promise<BedrockAgentResponse> => { return {} as any; };",
  "schema": "{\\"openapi\\": \\"3.0.0\\", \\"info\\": {\\"title\\": \\"Test\\", \\"version\\": \\"1.0.0\\"}, \\"paths\\": {}}",
  "dependencies": []
}`
        }]
      };

      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify(responseWithoutMarkdown) as any
      });

      const result = await toolGenerator.generateTool(validTaskDescription);
      
      expect(result.code).toContain('export const handler');
      expect(Array.isArray(result.dependencies)).toBe(true);
    });

    it('should handle schema as object and convert to string', async () => {
      const responseWithObjectSchema = {
        content: [{
          text: `\`\`\`json
{
  "code": "export const handler = async (event: BedrockAgentEvent): Promise<BedrockAgentResponse> => { return {} as any; };",
  "schema": {"openapi": "3.0.0", "info": {"title": "Test", "version": "1.0.0"}, "paths": {}},
  "dependencies": []
}
\`\`\``
        }]
      };

      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify(responseWithObjectSchema) as any
      });

      const result = await toolGenerator.generateTool(validTaskDescription);
      
      expect(typeof result.schema).toBe('string');
      expect(result.schema).toContain('openapi');
    });
  });

  describe('error handling', () => {
    it('should create standardized MorpheusError for failures', async () => {
      mockBedrockRuntimeClient.on(InvokeModelCommand).rejects(
        new Error('Network timeout')
      );

      try {
        await toolGenerator.generateTool(validTaskDescription);
        fail('Should have thrown an error');
      } catch (error: any) {
        expect(error.code).toBe('TOOL_GENERATION_ERROR');
        expect(error.statusCode).toBe(500);
        expect(error.context).toBeDefined();
        expect(error.context.taskDescription).toBe(validTaskDescription);
        expect(error.context.originalError).toBe('Network timeout');
        expect(error.context.modelId).toBe('anthropic.claude-3-opus-20240229-v1:0');
      }
    });

    it('should handle malformed Bedrock response structure', async () => {
      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify({
          // Missing content field
          invalid: 'response'
        }) as any
      });

      await expect(toolGenerator.generateTool(validTaskDescription)).rejects.toThrow(
        'Invalid response format from Claude 3 Opus'
      );
    });
  });

  describe('generateAndTestTool', () => {
    it('should generate and test a tool successfully', async () => {
      const validResponse = {
        content: [{
          text: `\`\`\`json
{
  "code": "import { Context } from 'aws-lambda';\\n\\ninterface BedrockAgentEvent {\\n  messageVersion: string;\\n  inputText: string;\\n  sessionId: string;\\n  actionGroup: string;\\n  function: string;\\n  parameters: Record<string, any>;\\n}\\n\\ninterface BedrockAgentResponse {\\n  messageVersion: string;\\n  response: {\\n    actionGroup: string;\\n    function: string;\\n    functionResponse: {\\n      responseBody: {\\n        TEXT: {\\n          body: string;\\n        };\\n      };\\n    };\\n  };\\n}\\n\\nexport const handler = async (event: BedrockAgentEvent, context: Context): Promise<BedrockAgentResponse> => {\\n  try {\\n    console.log('Processing request');\\n    return {\\n      messageVersion: event.messageVersion,\\n      response: {\\n        actionGroup: event.actionGroup,\\n        function: event.function,\\n        functionResponse: {\\n          responseBody: {\\n            TEXT: {\\n              body: JSON.stringify({ success: true, result: 'test' })\\n            }\\n          }\\n        }\\n      }\\n    };\\n  } catch (error) {\\n    console.error('Error:', error);\\n    return {\\n      messageVersion: event.messageVersion,\\n      response: {\\n        actionGroup: event.actionGroup,\\n        function: event.function,\\n        functionResponse: {\\n          responseBody: {\\n            TEXT: {\\n              body: JSON.stringify({ success: false, error: 'Failed' })\\n            }\\n          }\\n        }\\n      }\\n    };\\n  }\\n};",
  "schema": "{\\"openapi\\": \\"3.0.0\\", \\"info\\": {\\"title\\": \\"Test Tool\\", \\"version\\": \\"1.0.0\\"}, \\"paths\\": {\\"/test\\": {\\"post\\": {\\"summary\\": \\"Test operation\\", \\"responses\\": {\\"200\\": {\\"description\\": \\"Success\\"}}}}}}",
  "dependencies": ["@types/aws-lambda"]
}
\`\`\``
        }]
      };

      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify(validResponse) as any
      });

      const result = await toolGenerator.generateAndTestTool('Test tool functionality');
      
      expect(result.tool).toBeDefined();
      expect(result.testReport).toContain('Test Report');
      expect(result.tool.code).toContain('export const handler');
    });

    it('should throw error if generated tool fails tests', async () => {
      const invalidResponse = {
        content: [{
          text: `\`\`\`json
{
  "code": "function badCode() { eval('test'); }",
  "schema": "{\\"invalid\\": \\"schema\\"}",
  "dependencies": []
}
\`\`\``
        }]
      };

      mockBedrockRuntimeClient.on(InvokeModelCommand).resolves({
        body: JSON.stringify(invalidResponse) as any
      });

      mockRunTestSuite.mockResolvedValueOnce({
        overallPassed: false,
        tests: [],
        summary: {}
      });
      mockGenerateTestReport.mockReturnValueOnce('Generated tool failed validation tests: report');

      await expect(toolGenerator.generateAndTestTool('Bad tool')).rejects.toThrow(
        /Generated tool failed validation tests/
      );
    });
  });

  describe('generateToolFromTemplate', () => {
    it('should generate tool using template system', () => {
      const functionName = 'TestFunction';
      const description = 'Test function description';
      const parameters = [
        { name: 'input', type: 'string', required: true, description: 'Input parameter' }
      ];

      const result = toolGenerator.generateToolFromTemplate(functionName, description, parameters);
      
      expect(result.code).toContain('export const handler');
      expect(result.code).toContain('TestFunction');
      expect(result.code).toContain('Test function description');
      expect(result.schema).toContain('openapi');
      expect(result.dependencies).toContain('@types/aws-lambda');
    });

    it('should handle template generation with no parameters', () => {
      const result = toolGenerator.generateToolFromTemplate('SimpleFunction', 'Simple test', []);
      
      expect(result.code).toContain('export const handler');
      expect(result.code).toContain('SimpleFunction');
      expect(result.schema).toContain('openapi');
    });
  });
});