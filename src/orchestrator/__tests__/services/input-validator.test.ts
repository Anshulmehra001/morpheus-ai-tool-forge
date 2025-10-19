import { InputValidator } from '../../services/input-validator';

describe('InputValidator', () => {
  describe('validateUserPrompt', () => {
    it('should accept valid prompts', () => {
      const validPrompts = [
        'Get the current weather in New York',
        'Calculate the square root of 144',
        'What is the capital of France?',
        'Help me write a function to sort an array'
      ];

      for (const prompt of validPrompts) {
        const result = InputValidator.validateUserPrompt(prompt);
        expect(result.isValid).toBe(true);
        expect(result.errors).toHaveLength(0);
        expect(result.sanitized).toBe(prompt);
      }
    });

    it('should reject prompts with dangerous patterns', () => {
      const dangerousPrompts = [
        'eval("malicious code")',
        'require("child_process").exec("rm -rf /")',
        'process.exit(1)',
        'import("fs").then(fs => fs.unlinkSync("/etc/passwd"))',
        '<script>alert("xss")</script>',
        'javascript:alert("xss")',
        'Function("return process")().exit()',
        '../../../etc/passwd'
      ];

      for (const prompt of dangerousPrompts) {
        const result = InputValidator.validateUserPrompt(prompt);
        expect(result.isValid).toBe(false);
        expect(result.errors.some(error => error.includes('potentially dangerous patterns'))).toBe(true);
      }
    });

    it('should reject prompts that are too long', () => {
      const longPrompt = 'a'.repeat(10001);
      const result = InputValidator.validateUserPrompt(longPrompt);
      
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Prompt exceeds maximum length of 10000 characters');
    });

    it('should reject prompts with invalid characters', () => {
      const invalidPrompts = [
        'Hello\x00world', // null byte
        'Test\x01\x02\x03', // control characters
        'Unicode\u202e\u202d' // unicode direction override
      ];

      for (const prompt of invalidPrompts) {
        const result = InputValidator.validateUserPrompt(prompt);
        expect(result.isValid).toBe(false);
        expect(result.errors).toContain('Prompt contains invalid characters');
      }
    });

    it('should sanitize input by removing dangerous elements', () => {
      const input = '<script>alert("test")</script>Get weather';
      const result = InputValidator.validateUserPrompt(input);
      
      expect(result.sanitized).not.toContain('<script>');
      expect(result.sanitized).not.toContain('</script>');
      expect(result.sanitized).toContain('Get weather');
    });

    it('should handle empty or null inputs', () => {
      const invalidInputs = ['', null, undefined];

      for (const input of invalidInputs) {
        const result = InputValidator.validateUserPrompt(input as any);
        expect(result.isValid).toBe(false);
        expect(result.errors).toContain('Prompt must be a non-empty string');
      }
    });
  });

  describe('validateTaskDescription', () => {
    it('should accept valid task descriptions', () => {
      const validTasks = [
        'Create a function to fetch weather data from an API',
        'Implement user authentication with JWT tokens',
        'Build a REST endpoint for user management'
      ];

      for (const task of validTasks) {
        const result = InputValidator.validateTaskDescription(task);
        expect(result.isValid).toBe(true);
        expect(result.errors).toHaveLength(0);
      }
    });

    it('should reject task descriptions with dangerous patterns', () => {
      const dangerousTasks = [
        'Create a function that uses eval() to execute code',
        'Build a tool that can access process.env',
        'Implement file system access with fs.unlinkSync'
      ];

      for (const task of dangerousTasks) {
        const result = InputValidator.validateTaskDescription(task);
        expect(result.isValid).toBe(false);
        expect(result.errors.some(error => error.includes('potentially dangerous patterns'))).toBe(true);
      }
    });

    it('should enforce length limits for task descriptions', () => {
      const longTask = 'a'.repeat(5001);
      const result = InputValidator.validateTaskDescription(longTask);
      
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Task description exceeds maximum length of 5000 characters');
    });
  });

  describe('validateGeneratedCode', () => {
    it('should accept safe generated code', () => {
      const safeCode = `
        export const handler = async (event) => {
          const { inputText } = event;
          return {
            messageVersion: "1.0",
            response: {
              actionGroup: "weather",
              function: "getCurrentWeather",
              functionResponse: {
                responseBody: {
                  TEXT: {
                    body: JSON.stringify({ temperature: 72, condition: "sunny" })
                  }
                }
              }
            }
          };
        };
      `;

      const result = InputValidator.validateGeneratedCode(safeCode);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject code with dangerous patterns', () => {
      const dangerousCode = `
        export const handler = async (event) => {
          eval(event.inputText);
          require('child_process').exec('rm -rf /');
          return { result: 'done' };
        };
      `;

      const result = InputValidator.validateGeneratedCode(dangerousCode);
      expect(result.isValid).toBe(false);
      expect(result.errors.some(error => error.includes('potentially dangerous patterns'))).toBe(true);
    });

    it('should detect SQL injection patterns', () => {
      const sqlInjectionCode = `
        export const handler = async (event) => {
          const query = "DROP TABLE users; --";
          const result = await db.query(query);
          return result;
        };
      `;

      const result = InputValidator.validateGeneratedCode(sqlInjectionCode);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Generated code contains potential SQL injection patterns');
    });

    it('should handle network access patterns appropriately', () => {
      const networkCode = `
        export const handler = async (event) => {
          const response = await fetch('https://api.weather.com/data');
          return response.json();
        };
      `;

      // This should be valid but logged as a warning
      const consoleSpy = jest.spyOn(console, 'warn').mockImplementation();
      const result = InputValidator.validateGeneratedCode(networkCode);
      
      expect(result.isValid).toBe(true);
      expect(consoleSpy).toHaveBeenCalledWith(
        'Generated code contains network access patterns - ensure proper validation'
      );
      
      consoleSpy.mockRestore();
    });
  });

  describe('validateOpenAPISchema', () => {
    it('should accept valid OpenAPI schemas', () => {
      const validSchema = JSON.stringify({
        openapi: '3.0.0',
        info: {
          title: 'Weather API',
          version: '1.0.0'
        },
        paths: {
          '/weather': {
            get: {
              parameters: [
                {
                  name: 'city',
                  in: 'query',
                  schema: {
                    type: 'string',
                    maxLength: 100
                  }
                }
              ]
            }
          }
        }
      });

      const result = InputValidator.validateOpenAPISchema(validSchema);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject schemas with localhost servers', () => {
      const schemaWithLocalhost = JSON.stringify({
        openapi: '3.0.0',
        info: { title: 'Test', version: '1.0.0' },
        servers: [
          { url: 'http://localhost:3000' }
        ],
        paths: {}
      });

      const result = InputValidator.validateOpenAPISchema(schemaWithLocalhost);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('OpenAPI schema contains localhost server URLs');
    });

    it('should warn about missing parameter constraints', () => {
      const schemaWithoutConstraints = JSON.stringify({
        openapi: '3.0.0',
        info: { title: 'Test', version: '1.0.0' },
        paths: {
          '/test': {
            get: {
              parameters: [
                {
                  name: 'query',
                  in: 'query',
                  schema: { type: 'string' } // Missing maxLength
                }
              ]
            }
          }
        }
      });

      const result = InputValidator.validateOpenAPISchema(schemaWithoutConstraints);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Query parameters should have maxLength constraints');
    });

    it('should reject invalid JSON', () => {
      const invalidJson = '{ invalid json }';
      const result = InputValidator.validateOpenAPISchema(invalidJson);
      
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Invalid JSON in OpenAPI schema');
    });
  });

  describe('validateSessionId', () => {
    it('should accept valid session IDs', () => {
      const validIds = [
        'abc123def456',
        'session-123-456',
        'user_session_789',
        'A1B2C3D4E5F6'
      ];

      for (const id of validIds) {
        expect(InputValidator.validateSessionId(id)).toBe(true);
      }
    });

    it('should reject invalid session IDs', () => {
      const invalidIds = [
        'short',
        'contains spaces',
        'has@special#chars',
        'way-too-long-session-id-that-exceeds-the-maximum-allowed-length-limit',
        ''
      ];

      for (const id of invalidIds) {
        expect(InputValidator.validateSessionId(id)).toBe(false);
      }
    });
  });

  describe('validateFunctionName', () => {
    it('should accept valid function names', () => {
      const validNames = [
        'weatherTool',
        'user-auth',
        'data_processor',
        'API123'
      ];

      for (const name of validNames) {
        expect(InputValidator.validateFunctionName(name)).toBe(true);
      }
    });

    it('should reject invalid function names', () => {
      const invalidNames = [
        'function with spaces',
        'function@with#special',
        'way-too-long-function-name-that-exceeds-the-maximum-allowed-length',
        ''
      ];

      for (const name of invalidNames) {
        expect(InputValidator.validateFunctionName(name)).toBe(false);
      }
    });
  });
});