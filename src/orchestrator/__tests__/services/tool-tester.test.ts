import { ToolTester, ToolTestSuite } from '../../services/tool-tester';
import { GeneratedTool } from '../../models/interfaces';

describe('ToolTester', () => {
  describe('runTestSuite', () => {
    it('should pass all tests for a valid tool', async () => {
      const validTool: GeneratedTool = {
        code: `
          import { Context } from 'aws-lambda';
          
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
          
          export const handler = async (event: BedrockAgentEvent, context: Context): Promise<BedrockAgentResponse> => {
            try {
              console.log('Processing request');
              
              const result = await processRequest(event.parameters);
              
              return {
                messageVersion: event.messageVersion,
                response: {
                  actionGroup: event.actionGroup,
                  function: event.function,
                  functionResponse: {
                    responseBody: {
                      TEXT: {
                        body: JSON.stringify({ success: true, result })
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
                  actionGroup: event.actionGroup,
                  function: event.function,
                  functionResponse: {
                    responseBody: {
                      TEXT: {
                        body: JSON.stringify({ success: false, error: 'Processing failed' })
                      }
                    }
                  }
                }
              };
            }
          };
          
          async function processRequest(params: any): Promise<any> {
            return { processed: true, params };
          }
        `,
        schema: JSON.stringify({
          openapi: '3.0.0',
          info: { title: 'Test Tool', version: '1.0.0' },
          paths: {
            '/test': {
              post: {
                summary: 'Test operation',
                operationId: 'testOperation',
                requestBody: {
                  required: true,
                  content: {
                    'application/json': {
                      schema: {
                        type: 'object',
                        properties: {
                          input: { type: 'string' }
                        }
                      }
                    }
                  }
                },
                responses: {
                  '200': {
                    description: 'Success',
                    content: {
                      'application/json': {
                        schema: {
                          type: 'object',
                          properties: {
                            success: { type: 'boolean' },
                            result: { type: 'object' }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }),
        dependencies: ['@types/aws-lambda']
      };

      const testSuite = await ToolTester.runTestSuite(validTool, 'TestTool');
      
      expect(testSuite.overallPassed).toBe(true);
      expect(testSuite.results.every(r => r.passed)).toBe(true);
      expect(testSuite.toolName).toBe('TestTool');
      expect(testSuite.totalDuration).toBeGreaterThan(0);
    });

    it('should fail tests for invalid tool', async () => {
      const invalidTool: GeneratedTool = {
        code: `
          function badFunction() {
            eval('malicious code'); // Security issue
            return "bad";
          }
        `,
        schema: '{"invalid": "schema"}',
        dependencies: ['invalid-package-name!@#']
      };

      const testSuite = await ToolTester.runTestSuite(invalidTool, 'BadTool');
      
      expect(testSuite.overallPassed).toBe(false);
      expect(testSuite.results.some(r => !r.passed)).toBe(true);
      expect(testSuite.validationResult.isValid).toBe(false);
    });

    it('should generate comprehensive test report', async () => {
      const tool: GeneratedTool = {
        code: `export const handler = () => { return "test"; };`,
        schema: '{}',
        dependencies: []
      };

      const testSuite = await ToolTester.runTestSuite(tool, 'ReportTest');
      const report = ToolTester.generateTestReport(testSuite);
      
      expect(report).toContain('Test Report for ReportTest');
      expect(report).toContain('Overall Status:');
      expect(report).toContain('Total Duration:');
      expect(report).toContain('Test Results:');
    });
  });

  describe('individual test methods', () => {
    it('should validate syntax correctly', async () => {
      const validCode = `
        export const handler = async (event: any) => {
          return { success: true };
        };
      `;
      
      // Access private method through reflection for testing
      const testResult = await (ToolTester as any).testSyntaxValidity(validCode);
      
      expect(testResult.passed).toBe(true);
      expect(testResult.testName).toBe('Syntax Validity');
    });

    it('should detect syntax errors', async () => {
      const invalidCode = `
        export const handler = async (event: any) => {
          return { success: true // Missing closing brace
        };
      `;
      
      const testResult = await (ToolTester as any).testSyntaxValidity(invalidCode);
      
      expect(testResult.passed).toBe(false);
      expect(testResult.error).toBeDefined();
    });
  });
});