import { LambdaToolTemplate } from '../../templates/lambda-tool-template';

describe('LambdaToolTemplate', () => {
  describe('generateTemplate', () => {
    it('should generate a complete Lambda function template', () => {
      const functionName = 'GetWeather';
      const description = 'Get current weather information';
      const parameters = [
        { name: 'city', type: 'string', required: true, description: 'City name' },
        { name: 'units', type: 'string', required: false, description: 'Temperature units' }
      ];

      const code = LambdaToolTemplate.generateTemplate(functionName, description, parameters);

      expect(code).toContain('export const handler');
      expect(code).toContain('BedrockAgentEvent');
      expect(code).toContain('BedrockAgentResponse');
      expect(code).toContain('GetWeather');
      expect(code).toContain('Get current weather information');
      expect(code).toContain('try');
      expect(code).toContain('catch');
      expect(code).toContain('console.log');
      expect(code).toContain('console.error');
      expect(code).toContain('JSON.stringify');
    });

    it('should handle functions with no parameters', () => {
      const functionName = 'GetTime';
      const description = 'Get current time';
      const parameters: Array<{ name: string; type: string; required: boolean; description: string }> = [];

      const code = LambdaToolTemplate.generateTemplate(functionName, description, parameters);

      expect(code).toContain('export const handler');
      expect(code).toContain('GetTime');
      expect(code).toContain('interface GetTimeParameters {}');
    });

    it('should include proper parameter validation', () => {
      const functionName = 'TestFunction';
      const description = 'Test function';
      const parameters = [
        { name: 'requiredParam', type: 'string', required: true, description: 'Required parameter' },
        { name: 'optionalParam', type: 'number', required: false, description: 'Optional parameter' }
      ];

      const code = LambdaToolTemplate.generateTemplate(functionName, description, parameters);

      expect(code).toContain('validateParameters');
      expect(code).toContain('requiredParam');
      expect(code).toContain('optionalParam');
    });
  });

  describe('generateOpenAPISchema', () => {
    it('should generate valid OpenAPI 3.0 schema', () => {
      const functionName = 'TestAPI';
      const description = 'Test API function';
      const parameters = [
        { name: 'input', type: 'string', required: true, description: 'Input parameter' },
        { name: 'count', type: 'number', required: false, description: 'Count parameter' }
      ];

      const schemaStr = LambdaToolTemplate.generateOpenAPISchema(functionName, description, parameters);
      const schema = JSON.parse(schemaStr);

      expect(schema.openapi).toBe('3.0.0');
      expect(schema.info.title).toBe('TestAPI Tool');
      expect(schema.info.description).toBe(description);
      expect(schema.info.version).toBe('1.0.0');
      
      expect(schema.paths).toBeDefined();
      expect(schema.paths['/testapi']).toBeDefined();
      expect(schema.paths['/testapi'].post).toBeDefined();
      expect(schema.paths['/testapi'].post.operationId).toBe('TestAPI');
      
      const requestSchema = schema.paths['/testapi'].post.requestBody.content['application/json'].schema;
      expect(requestSchema.properties.input).toBeDefined();
      expect(requestSchema.properties.count).toBeDefined();
      expect(requestSchema.required).toContain('input');
      expect(requestSchema.required).not.toContain('count');
    });

    it('should handle functions with no parameters', () => {
      const functionName = 'SimpleFunction';
      const description = 'Simple function with no parameters';
      const parameters: Array<{ name: string; type: string; required: boolean; description: string }> = [];

      const schemaStr = LambdaToolTemplate.generateOpenAPISchema(functionName, description, parameters);
      const schema = JSON.parse(schemaStr);

      expect(schema.openapi).toBe('3.0.0');
      expect(schema.paths['/simplefunction'].post.requestBody.content['application/json'].schema.properties).toEqual({});
      expect(schema.paths['/simplefunction'].post.requestBody.content['application/json'].schema.required).toBeUndefined();
    });

    it('should include proper response schemas', () => {
      const functionName = 'ResponseTest';
      const description = 'Test response schemas';
      const parameters = [{ name: 'test', type: 'string', required: true, description: 'Test param' }];

      const schemaStr = LambdaToolTemplate.generateOpenAPISchema(functionName, description, parameters);
      const schema = JSON.parse(schemaStr);

      const responses = schema.paths['/responsetest'].post.responses;
      
      expect(responses['200']).toBeDefined();
      expect(responses['200'].description).toBe('Successful operation');
      expect(responses['200'].content['application/json'].schema.properties.success).toBeDefined();
      expect(responses['200'].content['application/json'].schema.properties.result).toBeDefined();
      expect(responses['200'].content['application/json'].schema.properties.timestamp).toBeDefined();
      
      expect(responses['400']).toBeDefined();
      expect(responses['400'].description).toBe('Bad request - invalid parameters');
      expect(responses['400'].content['application/json'].schema.properties.success).toBeDefined();
      expect(responses['400'].content['application/json'].schema.properties.error).toBeDefined();
    });
  });

  describe('parameter type handling', () => {
    it('should correctly map parameter types', () => {
      const parameters = [
        { name: 'stringParam', type: 'string', required: true, description: 'String parameter' },
        { name: 'numberParam', type: 'number', required: true, description: 'Number parameter' },
        { name: 'booleanParam', type: 'boolean', required: false, description: 'Boolean parameter' }
      ];

      const schemaStr = LambdaToolTemplate.generateOpenAPISchema('TypeTest', 'Test types', parameters);
      const schema = JSON.parse(schemaStr);

      const properties = schema.paths['/typetest'].post.requestBody.content['application/json'].schema.properties;
      
      expect(properties.stringParam.type).toBe('string');
      expect(properties.numberParam.type).toBe('number');
      expect(properties.booleanParam.type).toBe('string'); // All non-number types become string in OpenAPI
    });
  });
});