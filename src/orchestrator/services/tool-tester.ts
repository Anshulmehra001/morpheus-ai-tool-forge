import { GeneratedTool } from '../models/interfaces';
import { CodeValidator, ValidationResult } from './code-validator';

export interface TestResult {
  passed: boolean;
  testName: string;
  error?: string;
  duration: number;
}

export interface ToolTestSuite {
  toolName: string;
  results: TestResult[];
  overallPassed: boolean;
  totalDuration: number;
  validationResult: ValidationResult;
}

/**
 * ToolTester provides comprehensive testing framework for generated Lambda tools
 * Tests include syntax validation, security scanning, and functional testing
 */
export class ToolTester {
  
  /**
   * Run complete test suite on a generated tool
   * @param tool - The generated tool to test
   * @param toolName - Name identifier for the tool
   * @returns Promise<ToolTestSuite> - Complete test results
   */
  public static async runTestSuite(tool: GeneratedTool, toolName: string): Promise<ToolTestSuite> {
    console.log(`🧪 Running test suite for tool: ${toolName}`);
    
    const startTime = Date.now();
    const results: TestResult[] = [];
    
    // Run validation first
    const validationResult = CodeValidator.validateGeneratedTool(tool);
    
    // Syntax and structure tests
    results.push(await this.testSyntaxValidity(tool.code));
    results.push(await this.testTypeScriptCompilation(tool.code));
    results.push(await this.testBedrockAgentCompliance(tool.code));
    
    // Schema tests
    results.push(await this.testOpenAPISchemaValidity(tool.schema));
    
    // Security tests
    results.push(await this.testSecurityCompliance(tool.code));
    
    // Dependency tests
    results.push(await this.testDependencyValidity(tool.dependencies));
    
    // Functional tests
    results.push(await this.testErrorHandling(tool.code));
    results.push(await this.testResponseFormat(tool.code));
    
    const totalDuration = Date.now() - startTime;
    const overallPassed = results.every(r => r.passed) && validationResult.isValid;
    
    const testSuite: ToolTestSuite = {
      toolName,
      results,
      overallPassed,
      totalDuration,
      validationResult
    };
    
    console.log(`${overallPassed ? '✅' : '❌'} Test suite completed for ${toolName} in ${totalDuration}ms`);
    
    return testSuite;
  } 
 /**
   * Test if the generated code has valid JavaScript/TypeScript syntax
   */
  private static async testSyntaxValidity(code: string): Promise<TestResult> {
    const startTime = Date.now();
    
    try {
      // Basic syntax checks
      if (!code.trim()) {
        throw new Error('Code is empty');
      }
      
      // Check for balanced brackets
      const brackets = { '(': 0, '[': 0, '{': 0 };
      for (const char of code) {
        if (char === '(') brackets['(']++;
        else if (char === ')') brackets['(']--;
        else if (char === '[') brackets['[']++;
        else if (char === ']') brackets['[']--;
        else if (char === '{') brackets['{']++;
        else if (char === '}') brackets['{']--;
      }
      
      for (const [bracket, count] of Object.entries(brackets)) {
        if (count !== 0) {
          throw new Error(`Unbalanced ${bracket} brackets`);
        }
      }
      
      // Check for basic TypeScript/JavaScript patterns
      if (!code.includes('export') && !code.includes('module.exports')) {
        throw new Error('Code must export functions');
      }
      
      return {
        passed: true,
        testName: 'Syntax Validity',
        duration: Date.now() - startTime
      };
      
    } catch (error) {
      return {
        passed: false,
        testName: 'Syntax Validity',
        error: error instanceof Error ? error.message : 'Unknown syntax error',
        duration: Date.now() - startTime
      };
    }
  }

  /**
   * Test TypeScript compilation compatibility
   */
  private static async testTypeScriptCompilation(code: string): Promise<TestResult> {
    const startTime = Date.now();
    
    try {
      // Check for TypeScript-specific patterns
      const hasInterfaces = /interface\s+\w+/.test(code);
      const hasTypes = /:\s*(string|number|boolean|object|any)/.test(code);
      const hasAsyncTypes = /Promise</.test(code);
      
      if (!hasTypes && !hasInterfaces) {
        throw new Error('Code should include TypeScript type annotations');
      }
      
      // Check for proper async typing
      if (code.includes('async') && !hasAsyncTypes && !code.includes('Promise')) {
        throw new Error('Async functions should have proper return type annotations');
      }
      
      return {
        passed: true,
        testName: 'TypeScript Compilation',
        duration: Date.now() - startTime
      };
      
    } catch (error) {
      return {
        passed: false,
        testName: 'TypeScript Compilation',
        error: error instanceof Error ? error.message : 'TypeScript compilation error',
        duration: Date.now() - startTime
      };
    }
  }

  /**
   * Test Bedrock Agent event handling compliance
   */
  private static async testBedrockAgentCompliance(code: string): Promise<TestResult> {
    const startTime = Date.now();
    
    try {
      // Check for required Bedrock Agent interfaces
      if (!code.includes('BedrockAgentEvent')) {
        throw new Error('Code must handle BedrockAgentEvent interface');
      }
      
      if (!code.includes('BedrockAgentResponse')) {
        throw new Error('Code must return BedrockAgentResponse interface');
      }
      
      // Check for proper event handling
      if (!code.includes('event.parameters')) {
        throw new Error('Code must access event.parameters');
      }
      
      if (!code.includes('messageVersion')) {
        throw new Error('Response must include messageVersion');
      }
      
      if (!code.includes('functionResponse')) {
        throw new Error('Response must include functionResponse');
      }
      
      return {
        passed: true,
        testName: 'Bedrock Agent Compliance',
        duration: Date.now() - startTime
      };
      
    } catch (error) {
      return {
        passed: false,
        testName: 'Bedrock Agent Compliance',
        error: error instanceof Error ? error.message : 'Bedrock Agent compliance error',
        duration: Date.now() - startTime
      };
    }
  } 
 /**
   * Test OpenAPI schema validity
   */
  private static async testOpenAPISchemaValidity(schema: string): Promise<TestResult> {
    const startTime = Date.now();
    
    try {
      const parsed = JSON.parse(schema);
      
      // Check OpenAPI version
      if (!parsed.openapi || !parsed.openapi.startsWith('3.')) {
        throw new Error('Schema must be OpenAPI 3.x format');
      }
      
      // Check required fields
      if (!parsed.info || !parsed.info.title || !parsed.info.version) {
        throw new Error('Schema must include info with title and version');
      }
      
      if (!parsed.paths || Object.keys(parsed.paths).length === 0) {
        throw new Error('Schema must define at least one path');
      }
      
      // Validate path structure
      for (const [path, pathObj] of Object.entries(parsed.paths)) {
        if (typeof pathObj !== 'object' || !pathObj) {
          throw new Error(`Invalid path definition: ${path}`);
        }
        
        const methods = Object.keys(pathObj as object);
        const validMethods = ['get', 'post', 'put', 'delete', 'patch', 'options', 'head'];
        
        for (const method of methods) {
          if (!validMethods.includes(method.toLowerCase())) {
            throw new Error(`Invalid HTTP method: ${method}`);
          }
        }
      }
      
      return {
        passed: true,
        testName: 'OpenAPI Schema Validity',
        duration: Date.now() - startTime
      };
      
    } catch (error) {
      return {
        passed: false,
        testName: 'OpenAPI Schema Validity',
        error: error instanceof Error ? error.message : 'Schema validation error',
        duration: Date.now() - startTime
      };
    }
  }

  /**
   * Test security compliance
   */
  private static async testSecurityCompliance(code: string): Promise<TestResult> {
    const startTime = Date.now();
    
    try {
      const validationResult = CodeValidator.validateGeneratedTool({
        code,
        schema: '{}',
        dependencies: []
      });
      
      if (validationResult.securityIssues.length > 0) {
        throw new Error(`Security issues found: ${validationResult.securityIssues.join(', ')}`);
      }
      
      return {
        passed: true,
        testName: 'Security Compliance',
        duration: Date.now() - startTime
      };
      
    } catch (error) {
      return {
        passed: false,
        testName: 'Security Compliance',
        error: error instanceof Error ? error.message : 'Security compliance error',
        duration: Date.now() - startTime
      };
    }
  }

  /**
   * Test dependency validity
   */
  private static async testDependencyValidity(dependencies: string[]): Promise<TestResult> {
    const startTime = Date.now();
    
    try {
      if (!Array.isArray(dependencies)) {
        throw new Error('Dependencies must be an array');
      }
      
      // Check for valid npm package names
      for (const dep of dependencies) {
        if (typeof dep !== 'string') {
          throw new Error(`Invalid dependency type: ${typeof dep}`);
        }
        
        if (!/^[@a-z0-9-_.\/]+$/i.test(dep)) {
          throw new Error(`Invalid package name: ${dep}`);
        }
      }
      
      return {
        passed: true,
        testName: 'Dependency Validity',
        duration: Date.now() - startTime
      };
      
    } catch (error) {
      return {
        passed: false,
        testName: 'Dependency Validity',
        error: error instanceof Error ? error.message : 'Dependency validation error',
        duration: Date.now() - startTime
      };
    }
  }  /**
   
* Test error handling implementation
   */
  private static async testErrorHandling(code: string): Promise<TestResult> {
    const startTime = Date.now();
    
    try {
      if (!code.includes('try') || !code.includes('catch')) {
        throw new Error('Code must include try-catch error handling');
      }
      
      if (!code.includes('console.error') && !code.includes('console.log')) {
        throw new Error('Code should include error logging');
      }
      
      // Check for proper error response format
      if (!code.includes('success: false') && !code.includes('"success":false')) {
        throw new Error('Error responses should include success: false');
      }
      
      return {
        passed: true,
        testName: 'Error Handling',
        duration: Date.now() - startTime
      };
      
    } catch (error) {
      return {
        passed: false,
        testName: 'Error Handling',
        error: error instanceof Error ? error.message : 'Error handling test failed',
        duration: Date.now() - startTime
      };
    }
  }

  /**
   * Test response format compliance
   */
  private static async testResponseFormat(code: string): Promise<TestResult> {
    const startTime = Date.now();
    
    try {
      // Check for proper response structure
      const requiredFields = [
        'messageVersion',
        'response',
        'actionGroup',
        'function',
        'functionResponse',
        'responseBody',
        'TEXT',
        'body'
      ];
      
      for (const field of requiredFields) {
        if (!code.includes(field)) {
          throw new Error(`Response must include ${field} field`);
        }
      }
      
      // Check for JSON response body
      if (!code.includes('JSON.stringify')) {
        throw new Error('Response body should be JSON stringified');
      }
      
      return {
        passed: true,
        testName: 'Response Format',
        duration: Date.now() - startTime
      };
      
    } catch (error) {
      return {
        passed: false,
        testName: 'Response Format',
        error: error instanceof Error ? error.message : 'Response format test failed',
        duration: Date.now() - startTime
      };
    }
  }

  /**
   * Generate a comprehensive test report
   */
  public static generateTestReport(testSuite: ToolTestSuite): string {
    const { toolName, results, overallPassed, totalDuration, validationResult } = testSuite;
    
    let report = `\n=== Test Report for ${toolName} ===\n`;
    report += `Overall Status: ${overallPassed ? '✅ PASSED' : '❌ FAILED'}\n`;
    report += `Total Duration: ${totalDuration}ms\n\n`;
    
    // Individual test results
    report += 'Test Results:\n';
    for (const result of results) {
      const status = result.passed ? '✅' : '❌';
      report += `  ${status} ${result.testName} (${result.duration}ms)\n`;
      if (result.error) {
        report += `     Error: ${result.error}\n`;
      }
    }
    
    // Validation results
    if (validationResult.errors.length > 0) {
      report += '\nValidation Errors:\n';
      for (const error of validationResult.errors) {
        report += `  ❌ ${error}\n`;
      }
    }
    
    if (validationResult.securityIssues.length > 0) {
      report += '\nSecurity Issues:\n';
      for (const issue of validationResult.securityIssues) {
        report += `  🔒 ${issue}\n`;
      }
    }
    
    if (validationResult.warnings.length > 0) {
      report += '\nWarnings:\n';
      for (const warning of validationResult.warnings) {
        report += `  ⚠️  ${warning}\n`;
      }
    }
    
    report += '\n=== End Report ===\n';
    
    return report;
  }
}