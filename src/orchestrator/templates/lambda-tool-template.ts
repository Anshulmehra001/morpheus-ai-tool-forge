/**
 * Standard TypeScript template for generated Lambda tools
 * This template provides the base structure for all dynamically generated tools
 */

export interface BedrockAgentEvent {
  messageVersion: string;
  inputText: string;
  sessionId: string;
  actionGroup: string;
  function: string;
  parameters: Record<string, any>;
}

export interface BedrockAgentResponse {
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

/**
 * Base template for Lambda tool generation
 * This template ensures consistent structure and error handling across all generated tools
 */
export class LambdaToolTemplate {
  /**
   * Generate the base TypeScript template for a Lambda tool
   * @param functionName - Name of the function to generate
   * @param description - Description of what the function does
   * @param parameters - Expected parameters for the function
   * @returns Complete TypeScript Lambda function code
   */
  public static generateTemplate(
    functionName: string,
    description: string,
    parameters: Array<{ name: string; type: string; required: boolean; description: string }>
  ): string {
    const parameterValidation = this.generateParameterValidation(parameters);
    const parameterTypes = this.generateParameterTypes(functionName, parameters);
    
    return `import { Context } from 'aws-lambda';

// Bedrock Agent event and response interfaces
interface BedrockAgentEvent {
  messageVersion: string;
  inputText: string;
  sessionId: string;
  actionGroup: string;
  function: string;
  parameters: Record<string, any>;
}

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

${parameterTypes}

/**
 * ${description}
 * Generated Lambda function for Bedrock Agent integration
 */
export const handler = async (
  event: BedrockAgentEvent,
  context: Context
): Promise<BedrockAgentResponse> => {
  console.log('🚀 ${functionName} Lambda invoked', {
    sessionId: event.sessionId,
    actionGroup: event.actionGroup,
    function: event.function,
    requestId: context.awsRequestId
  });

  try {
    // Validate input parameters
    ${parameterValidation}

    // Extract parameters
    const params = event.parameters as ${functionName}Parameters;
    
    // TODO: Implement the actual ${functionName} logic here
    const result = await execute${functionName}(params);

    // Return successful response
    return {
      messageVersion: event.messageVersion,
      response: {
        actionGroup: event.actionGroup,
        function: event.function,
        functionResponse: {
          responseBody: {
            TEXT: {
              body: JSON.stringify({
                success: true,
                result: result,
                timestamp: new Date().toISOString()
              })
            }
          }
        }
      }
    };

  } catch (error) {
    console.error('❌ ${functionName} execution failed:', error);
    
    // Return error response
    return {
      messageVersion: event.messageVersion,
      response: {
        actionGroup: event.actionGroup,
        function: event.function,
        functionResponse: {
          responseBody: {
            TEXT: {
              body: JSON.stringify({
                success: false,
                error: error instanceof Error ? error.message : 'Unknown error occurred',
                timestamp: new Date().toISOString()
              })
            }
          }
        }
      }
    };
  }
};

/**
 * Core business logic for ${functionName}
 * @param params - Validated parameters
 * @returns Promise<any> - Result of the operation
 */
async function execute${functionName}(params: ${functionName}Parameters): Promise<any> {
  // TODO: Implement the actual business logic here
  // This is where the AI-generated code will be inserted
  
  throw new Error('${functionName} implementation not yet generated');
}

/**
 * Validate input parameters against expected schema
 * @param parameters - Raw parameters from Bedrock Agent
 */
function validateParameters(parameters: Record<string, any>): void {
  if (!parameters) {
    throw new Error('Parameters are required');
  }

  ${this.generateValidationChecks(parameters)}
}`;
  }

  /**
   * Generate TypeScript interface for function parameters
   */
  private static generateParameterTypes(
    functionName: string,
    parameters: Array<{ name: string; type: string; required: boolean; description: string }>
  ): string {
    if (parameters.length === 0) {
      return `interface ${functionName}Parameters {}`;
    }

    const interfaceFields = parameters.map(param => {
      const optional = param.required ? '' : '?';
      return `  /** ${param.description} */\n  ${param.name}${optional}: ${param.type};`;
    }).join('\n');

    return `interface ${functionName}Parameters {\n${interfaceFields}\n}`;
  }

  /**
   * Generate parameter validation code
   */
  private static generateParameterValidation(
    parameters: Array<{ name: string; type: string; required: boolean; description: string }>
  ): string {
    if (parameters.length === 0) {
      return 'validateParameters(event.parameters);';
    }

    return 'validateParameters(event.parameters);';
  }

  /**
   * Generate validation checks for required parameters
   */
  private static generateValidationChecks(
    parameters: Array<{ name: string; type: string; required: boolean; description: string }>
  ): string {
    const requiredParams = parameters.filter(p => p.required);
    
    if (requiredParams.length === 0) {
      return '// No required parameters to validate';
    }

    return requiredParams.map(param => {
      return `  if (!parameters.${param.name}) {\n    throw new Error('Required parameter "${param.name}" is missing');\n  }`;
    }).join('\n');
  }

  /**
   * Generate OpenAPI 3.0 schema template
   */
  public static generateOpenAPISchema(
    functionName: string,
    description: string,
    parameters: Array<{ name: string; type: string; required: boolean; description: string }>
  ): string {
    const properties: Record<string, any> = {};
    const required: string[] = [];

    parameters.forEach(param => {
      properties[param.name] = {
        type: param.type === 'number' ? 'number' : 'string',
        description: param.description
      };
      
      if (param.required) {
        required.push(param.name);
      }
    });

    const schema = {
      openapi: '3.0.0',
      info: {
        title: `${functionName} Tool`,
        description: description,
        version: '1.0.0'
      },
      paths: {
        [`/${functionName.toLowerCase()}`]: {
          post: {
            summary: description,
            description: `Execute ${functionName} operation`,
            operationId: functionName,
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: properties,
                    required: required.length > 0 ? required : undefined
                  }
                }
              }
            },
            responses: {
              '200': {
                description: 'Successful operation',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        success: { type: 'boolean' },
                        result: { type: 'object' },
                        timestamp: { type: 'string', format: 'date-time' }
                      }
                    }
                  }
                }
              },
              '400': {
                description: 'Bad request - invalid parameters',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        success: { type: 'boolean' },
                        error: { type: 'string' },
                        timestamp: { type: 'string', format: 'date-time' }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    };

    return JSON.stringify(schema, null, 2);
  }
}