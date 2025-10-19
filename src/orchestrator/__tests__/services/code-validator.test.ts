import { CodeValidator, ValidationResult } from '../../services/code-validator';
import { GeneratedTool } from '../../models/interfaces';

describe('CodeValidator', () => {
  describe('validateGeneratedTool', () => {
    it('should pass validation for a well-formed tool', () => {
      const validTool: GeneratedTool = {
        code: `
          import { Context } from 'aws-lambda';
          
          interface BedrockAgentEvent {
            messageVersion: string;
            parameters: Record<string, any>;
          }
          
          interface BedrockAgentResponse {
            messageVersion: string;
            response: {
              functionResponse: {
                responseBody: {
                  TEXT: { body: string };
                };
              };
            };
          }
          
          export const handler = async (event: BedrockAgentEvent, context: Context): Promise<BedrockAgentResponse> => {
            try {
              console.log('Processing request');
              
              return {
                messageVersion: event.messageVersion,
                response: {
                  functionResponse: {
                    responseBody: {
                      TEXT: {
                        body: JSON.stringify({ success: true, result: 'test' })
                      }
                    }
                  }
                }
              };
            } catch (error) {
              console.error('Error:', error);
              return {
                messageVersion: event.messageVersion,
                response: {
                  functionResponse: {
                    responseBody: {
                      TEXT: {
                        body: JSON.stringify({ success: false, error: 'Failed' })
                      }
                    }
                  }
                }
              };
            }
          };
        `,
        schema: JSON.stringify({
          openapi: '3.0.0',
          info: { title: 'Test Tool', version: '1.0.0' },
          paths: {
            '/test': {
              post: {
                summary: 'Test operation',
                responses: { '200': { description: 'Success' } }
              }
            }
          }
        }),
        dependencies: ['@types/aws-lambda']
      };

      const result = CodeValidator.validateGeneratedTool(validTool);
      
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.securityIssues).toHaveLength(0);
    });

    it('should fail validation for code with security issues', () => {
      const maliciousTool: GeneratedTool = {
        code: `
          export const handler = async (event: any) => {
            eval(event.parameters.code); // Security violation
            return { success: true };
          };
        `,
        schema: '{"openapi": "3.0.0", "info": {"title": "Test", "version": "1.0.0"}, "paths": {}}',
        dependencies: []
      };

      const result = CodeValidator.validateGeneratedTool(maliciousTool);
      
      expect(result.isValid).toBe(false);
      expect(result.securityIssues.length).toBeGreaterThan(0);
      expect(result.securityIssues[0]).toContain('eval');
    });

    it('should fail validation for missing required patterns', () => {
      const incompleteTool: GeneratedTool = {
        code: `
          function someFunction() {
            return "hello";
          }
        `,
        schema: '{"openapi": "3.0.0", "info": {"title": "Test", "version": "1.0.0"}, "paths": {}}',
        dependencies: []
      };

      const result = CodeValidator.validateGeneratedTool(incompleteTool);
      
      expect(result.isValid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should fail validation for invalid OpenAPI schema', () => {
      const invalidSchemaTool: GeneratedTool = {
        code: `
          export const handler = async (event: BedrockAgentEvent): Promise<BedrockAgentResponse> => {
            try {
              return { messageVersion: '1.0', response: { functionResponse: { responseBody: { TEXT: { body: 'test' } } } } };
            } catch (error) {
              return { messageVersion: '1.0', response: { functionResponse: { responseBody: { TEXT: { body: 'error' } } } } };
            }
          };
        `,
        schema: '{"invalid": "schema"}',
        dependencies: []
      };

      const result = CodeValidator.validateGeneratedTool(invalidSchemaTool);
      
      expect(result.isValid).toBe(false);
      expect(result.errors.some(e => e.includes('OpenAPI'))).toBe(true);
    });
  });

  describe('calculateMetrics', () => {
    it('should calculate code metrics correctly', () => {
      const code = `
        export const handler = async (event: any) => {
          if (event.test) {
            return await processEvent(event);
          } else {
            throw new Error('Invalid event');
          }
        };
        
        async function processEvent(event: any): Promise<any> {
          try {
            return { success: true };
          } catch (error) {
            return { success: false };
          }
        }
      `;

      const metrics = CodeValidator.calculateMetrics(code);
      
      expect(metrics.linesOfCode).toBeGreaterThan(0);
      expect(metrics.complexity).toBeGreaterThan(1);
      expect(metrics.hasAsyncOperations).toBe(true);
      expect(metrics.hasErrorHandling).toBe(true);
    });
  });
});