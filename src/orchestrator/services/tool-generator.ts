import {
  BedrockRuntimeClient,
  InvokeModelCommand,
  InvokeModelCommandInput,
  InvokeModelCommandOutput
} from '@aws-sdk/client-bedrock-runtime';

import { AWSClientFactory } from '../clients/aws-clients';
import { GeneratedTool, MorpheusError } from '../models/interfaces';
import { LambdaToolTemplate } from '../templates/lambda-tool-template';
import { CodeValidator, ValidationResult } from './code-validator';
import { ToolTester } from './tool-tester';
import { PerformanceCache } from './performance-cache';

/**
 * ToolGenerator class handles AI-powered code generation for Lambda tools
 * Uses Claude 3 Opus to generate TypeScript Lambda functions with Bedrock Agent integration
 */
export class ToolGenerator {
  private bedrockRuntimeClient: BedrockRuntimeClient;
  private modelId: string;
  private cache: PerformanceCache;

  constructor(
    bedrockRuntimeClient?: BedrockRuntimeClient,
    modelId: string = 'anthropic.claude-3-opus-20240229-v1:0'
  ) {
    this.bedrockRuntimeClient = bedrockRuntimeClient || 
      AWSClientFactory.getInstance().getBedrockRuntimeClient();
    this.modelId = modelId;
    this.cache = new PerformanceCache();
  }

  /**
   * Generate a complete Lambda tool based on task description
   * @param taskDescription - Natural language description of the required tool
   * @returns Promise<GeneratedTool> - Complete tool with code, schema, and dependencies
   */
  public async generateTool(taskDescription: string): Promise<GeneratedTool> {
    try {
      console.log(`🔧 Generating tool for task: ${taskDescription}`);
      
      // Validate input
      this.validateTaskDescription(taskDescription);
      
      // Check cache first
      const cachedTool = await this.cache.getCachedTool(taskDescription);
      if (cachedTool) {
        console.log(`💾 Using cached tool for: ${taskDescription.substring(0, 50)}...`);
        return cachedTool;
      }
      
      // Build the prompt for Claude 3 Opus
      const prompt = this.buildCodeGenerationPrompt(taskDescription);
      
      // Invoke Claude 3 Opus
      const response = await this.invokeClaudeModel(prompt);
      
      // Parse and validate the response
      const generatedTool = this.parseGeneratedResponse(response);
      
      // Validate the generated tool
      this.validateGeneratedTool(generatedTool);
      
      // Cache the successful generation
      await this.cache.cacheGeneratedTool(taskDescription, generatedTool);
      
      console.log(`✅ Successfully generated and cached tool for: ${taskDescription}`);
      return generatedTool;
      
    } catch (error) {
      console.error('❌ Tool generation failed:', error);
      throw this.createToolGenerationError(error, taskDescription);
    }
  }

  /**
   * Build a comprehensive prompt for Claude 3 Opus to generate Lambda tool code
   * @param taskDescription - The task the tool should accomplish
   * @returns string - Complete prompt for code generation
   */
  private buildCodeGenerationPrompt(taskDescription: string): string {
    return `You are an expert TypeScript developer creating AWS Lambda functions that integrate with Amazon Bedrock Agents. 

TASK: Create a Lambda function that can ${taskDescription}

REQUIREMENTS:
1. Generate a complete TypeScript Lambda function for Node.js 20.x runtime
2. The function must handle Bedrock Agent events and return proper responses
3. Include comprehensive error handling and logging
4. Generate a valid OpenAPI 3.0 schema for the tool's API
5. List all required npm dependencies

BEDROCK AGENT EVENT FORMAT:
The Lambda will receive events in this format:
\`\`\`typescript
interface BedrockAgentEvent {
  messageVersion: string;
  inputText: string;
  sessionId: string;
  actionGroup: string;
  function: string;
  parameters: Record<string, any>;
}
\`\`\`

BEDROCK AGENT RESPONSE FORMAT:
The Lambda must return responses in this format:
\`\`\`typescript
interface BedrockAgentResponse {
  messageVersion: string;
  response: {
    actionGroup: string;
    function: string;
    functionResponse: {
      responseBody: {
        TEXT: {
          body: string;
        };
      };
    };
  };
}
\`\`\`

RESPONSE FORMAT:
Provide your response as a JSON object with exactly these three fields:
\`\`\`json
{
  "code": "// Complete TypeScript Lambda function code here",
  "schema": "// Complete OpenAPI 3.0 schema as a JSON string",
  "dependencies": ["array", "of", "npm", "package", "names"]
}
\`\`\`

GUIDELINES:
- Use modern TypeScript with proper typing
- Include input validation and sanitization
- Add comprehensive error handling with try-catch blocks
- Use console.log for debugging and monitoring
- Make the function robust and production-ready
- Keep external dependencies minimal but include what's necessary
- The function name in the code should be descriptive of the task
- Include JSDoc comments for the main handler function

Generate the complete solution now:`;
  }

  /**
   * Invoke Claude 3 Opus model with the generation prompt
   * @param prompt - The complete prompt for code generation
   * @returns Promise<string> - Raw response from Claude
   */
  private async invokeClaudeModel(prompt: string): Promise<string> {
    const input: InvokeModelCommandInput = {
      modelId: this.modelId,
      contentType: 'application/json',
      accept: 'application/json',
      body: JSON.stringify({
        anthropic_version: 'bedrock-2023-05-31',
        max_tokens: 4000,
        temperature: 0.1, // Low temperature for consistent code generation
        messages: [
          {
            role: 'user',
            content: prompt
          }
        ]
      })
    };

    console.log(`🧠 Invoking Claude 3 Opus model: ${this.modelId}`);
    
    const command = new InvokeModelCommand(input);
    const response: InvokeModelCommandOutput = await this.bedrockRuntimeClient.send(command);
    
    if (!response.body) {
      throw new Error('Empty response from Claude 3 Opus');
    }

    // Parse the response body
    let responseBody;
    if (response.body instanceof Uint8Array) {
      responseBody = JSON.parse(new TextDecoder().decode(response.body));
    } else {
      responseBody = JSON.parse(response.body as string);
    }
    
    if (!responseBody.content || !responseBody.content[0] || !responseBody.content[0].text) {
      throw new Error('Invalid response format from Claude 3 Opus');
    }

    return responseBody.content[0].text;
  }

  /**
   * Parse the generated response from Claude into a GeneratedTool object
   * @param response - Raw response text from Claude
   * @returns GeneratedTool - Parsed tool object
   */
  private parseGeneratedResponse(response: string): GeneratedTool {
    try {
      // Extract JSON from the response (Claude might include additional text)
      const jsonMatch = response.match(/```json\s*([\s\S]*?)\s*```/) || 
                       response.match(/\{[\s\S]*\}/);
      
      if (!jsonMatch) {
        throw new Error('No JSON found in Claude response');
      }

      const jsonStr = jsonMatch[1] || jsonMatch[0];
      const parsed = JSON.parse(jsonStr);

      // Validate required fields
      if (!parsed.code || !parsed.schema || !parsed.dependencies) {
        throw new Error('Missing required fields in generated response');
      }

      return {
        code: parsed.code.trim(),
        schema: typeof parsed.schema === 'string' ? parsed.schema : JSON.stringify(parsed.schema),
        dependencies: Array.isArray(parsed.dependencies) ? parsed.dependencies : []
      };

    } catch (error) {
      console.error('Failed to parse Claude response:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new Error(`Failed to parse generated tool response: ${errorMessage}`);
    }
  }

  /**
   * Validate the task description input
   * @param taskDescription - The task description to validate
   */
  private validateTaskDescription(taskDescription: string): void {
    if (!taskDescription || typeof taskDescription !== 'string') {
      throw new Error('Task description must be a non-empty string');
    }

    if (taskDescription.trim().length < 5) {
      throw new Error('Task description must be at least 5 characters long');
    }

    if (taskDescription.length > 1000) {
      throw new Error('Task description must be less than 1000 characters');
    }

    // Check for potentially malicious content
    const suspiciousPatterns = [
      /eval\s*\(/i,
      /exec\s*\(/i,
      /system\s*\(/i,
      /require\s*\(\s*['"]child_process['"]\s*\)/i,
      /import.*child_process/i
    ];

    for (const pattern of suspiciousPatterns) {
      if (pattern.test(taskDescription)) {
        throw new Error('Task description contains potentially unsafe content');
      }
    }
  }

  /**
   * Validate the generated tool using comprehensive validation system
   * @param tool - The generated tool to validate
   */
  private validateGeneratedTool(tool: GeneratedTool): void {
    console.log('🔍 Running comprehensive tool validation...');
    
    const validationResult: ValidationResult = CodeValidator.validateGeneratedTool(tool);
    
    if (!validationResult.isValid) {
      const errorMessages = [
        ...validationResult.errors,
        ...validationResult.securityIssues
      ];
      
      console.error('❌ Tool validation failed:', errorMessages);
      throw new Error(`Tool validation failed: ${errorMessages.join('; ')}`);
    }
    
    if (validationResult.warnings.length > 0) {
      console.warn('⚠️ Tool validation warnings:', validationResult.warnings);
    }

    console.log('✅ Generated tool passed comprehensive validation checks');
  }

  /**
   * Create a standardized error for tool generation failures
   * @param error - The original error
   * @param taskDescription - The task that failed
   * @returns MorpheusError - Standardized error object
   */
  private createToolGenerationError(error: any, taskDescription: string): MorpheusError {
    const morpheusError = new Error(
      `Tool generation failed for task "${taskDescription}": ${error.message}`
    ) as MorpheusError;
    
    morpheusError.code = 'TOOL_GENERATION_ERROR';
    morpheusError.statusCode = 500;
    morpheusError.context = {
      taskDescription,
      originalError: error.message,
      modelId: this.modelId
    };

    return morpheusError;
  }

  /**
   * Generate and test a tool with comprehensive validation
   * @param taskDescription - Natural language description of the required tool
   * @returns Promise<{ tool: GeneratedTool, testReport: string }> - Tool and test results
   */
  public async generateAndTestTool(taskDescription: string): Promise<{ 
    tool: GeneratedTool; 
    testReport: string; 
  }> {
    console.log(`🔧 Generating and testing tool for: ${taskDescription}`);
    
    // Generate the tool
    const tool = await this.generateTool(taskDescription);
    
    // Run comprehensive test suite
    const testSuite = await ToolTester.runTestSuite(tool, taskDescription);
    const testReport = ToolTester.generateTestReport(testSuite);
    
    if (!testSuite.overallPassed) {
      console.error('❌ Generated tool failed test suite');
      console.error(testReport);
      throw new Error(`Generated tool failed validation tests: ${testReport}`);
    }
    
    console.log('✅ Tool generated and tested successfully');
    console.log(testReport);
    
    return { tool, testReport };
  }

  /**
   * Generate a tool using the standard template system
   * @param functionName - Name of the function
   * @param description - Description of the function
   * @param parameters - Function parameters
   * @returns GeneratedTool with template-based code
   */
  public generateToolFromTemplate(
    functionName: string,
    description: string,
    parameters: Array<{ name: string; type: string; required: boolean; description: string }>
  ): GeneratedTool {
    console.log(`🏗️ Generating tool from template: ${functionName}`);
    
    const code = LambdaToolTemplate.generateTemplate(functionName, description, parameters);
    const schema = LambdaToolTemplate.generateOpenAPISchema(functionName, description, parameters);
    
    // Basic dependencies for Lambda tools
    const dependencies = ['@types/aws-lambda'];
    
    const tool: GeneratedTool = {
      code,
      schema,
      dependencies
    };
    
    // Validate the template-generated tool
    this.validateGeneratedTool(tool);
    
    console.log(`✅ Template-based tool generated: ${functionName}`);
    return tool;
  }
}