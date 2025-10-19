import { GeneratedTool } from '../models/interfaces';

/**
 * Security patterns that should not appear in generated code
 */
const SECURITY_VIOLATIONS = [
  {
    pattern: /eval\s*\(/gi,
    message: 'Use of eval() is prohibited for security reasons'
  },
  {
    pattern: /new\s+Function\s*\(/gi,
    message: 'Dynamic function creation is prohibited'
  },
  {
    pattern: /require\s*\(\s*['"]child_process['"]\s*\)/gi,
    message: 'Child process execution is prohibited'
  },
  {
    pattern: /import.*child_process/gi,
    message: 'Child process imports are prohibited'
  },
  {
    pattern: /process\.exit/gi,
    message: 'Process exit calls are prohibited'
  },
  {
    pattern: /process\.kill/gi,
    message: 'Process kill calls are prohibited'
  },
  {
    pattern: /setTimeout\s*\(\s*['"`][^'"`]*['"`]/gi,
    message: 'String-based setTimeout is prohibited'
  },
  {
    pattern: /setInterval\s*\(\s*['"`][^'"`]*['"`]/gi,
    message: 'String-based setInterval is prohibited'
  },

  {
    pattern: /vm\.runInNewContext/gi,
    message: 'VM context execution is prohibited'
  }
];

/**
 * Required patterns that must appear in valid Lambda tools
 */
const REQUIRED_PATTERNS = [
  {
    pattern: /export\s+(const\s+)?handler/gi,
    message: 'Lambda function must export a handler'
  },
  {
    pattern: /BedrockAgentEvent/gi,
    message: 'Function must handle BedrockAgentEvent interface'
  },
  {
    pattern: /BedrockAgentResponse/gi,
    message: 'Function must return BedrockAgentResponse interface'
  }
];

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  securityIssues: string[];
}

export interface CodeMetrics {
  linesOfCode: number;
  complexity: number;
  dependencies: string[];
  hasAsyncOperations: boolean;
  hasErrorHandling: boolean;
}

/**
 * CodeValidator provides comprehensive validation and security scanning
 * for generated Lambda tool code
 */
export class CodeValidator {
  
  /**
   * Validate a generated tool for security, structure, and best practices
   * @param tool - The generated tool to validate
   * @returns ValidationResult with detailed feedback
   */
  public static validateGeneratedTool(tool: GeneratedTool): ValidationResult {
    const result: ValidationResult = {
      isValid: true,
      errors: [],
      warnings: [],
      securityIssues: []
    };

    // Validate code structure and security
    this.validateCodeSecurity(tool.code, result);
    this.validateCodeStructure(tool.code, result);
    this.validateOpenAPISchema(tool.schema, result);
    this.validateDependencies(tool.dependencies, result);
    
    // Check for best practices
    this.checkBestPractices(tool.code, result);
    
    // Final validation status
    result.isValid = result.errors.length === 0 && result.securityIssues.length === 0;
    
    return result;
  }

  /**
   * Scan code for security vulnerabilities
   */
  private static validateCodeSecurity(code: string, result: ValidationResult): void {
    for (const violation of SECURITY_VIOLATIONS) {
      if (violation.pattern.test(code)) {
        result.securityIssues.push(violation.message);
        result.isValid = false;
      }
    }

    // Check for potential injection vulnerabilities
    if (code.includes('${') && !code.includes('template literal')) {
      result.securityIssues.push('Potential template injection vulnerability detected');
    }

    // Check for hardcoded credentials patterns
    const credentialPatterns = [
      /password\s*[:=]\s*['"][^'"]+['"]/gi,
      /api[_-]?key\s*[:=]\s*['"][^'"]+['"]/gi,
      /secret\s*[:=]\s*['"][^'"]+['"]/gi,
      /token\s*[:=]\s*['"][^'"]+['"]/gi
    ];

    for (const pattern of credentialPatterns) {
      if (pattern.test(code)) {
        result.securityIssues.push('Potential hardcoded credentials detected');
      }
    }
  }  /**
   
* Validate required code structure patterns
   */
  private static validateCodeStructure(code: string, result: ValidationResult): void {
    for (const required of REQUIRED_PATTERNS) {
      if (!required.pattern.test(code)) {
        result.errors.push(required.message);
      }
    }

    // Check for proper TypeScript typing
    if (!code.includes('interface') && !code.includes('type')) {
      result.warnings.push('Consider adding TypeScript interfaces for better type safety');
    }

    // Check for error handling
    if (!code.includes('try') || !code.includes('catch')) {
      result.errors.push('Lambda function must include proper error handling with try-catch blocks');
    }

    // Check for logging
    if (!code.includes('console.log') && !code.includes('console.error')) {
      result.warnings.push('Consider adding logging for better observability');
    }
  }

  /**
   * Validate OpenAPI schema structure
   */
  private static validateOpenAPISchema(schema: string, result: ValidationResult): void {
    try {
      const parsed = JSON.parse(schema);
      
      // Check required OpenAPI fields
      if (!parsed.openapi) {
        result.errors.push('OpenAPI schema must include version field');
      }
      
      if (!parsed.info || !parsed.info.title || !parsed.info.version) {
        result.errors.push('OpenAPI schema must include info with title and version');
      }
      
      if (!parsed.paths || Object.keys(parsed.paths).length === 0) {
        result.errors.push('OpenAPI schema must define at least one path');
      }

      // Validate paths structure
      for (const [path, pathObj] of Object.entries(parsed.paths)) {
        if (typeof pathObj !== 'object' || !pathObj) {
          result.errors.push(`Invalid path definition for ${path}`);
          continue;
        }

        const methods = Object.keys(pathObj as object);
        if (methods.length === 0) {
          result.errors.push(`Path ${path} must define at least one HTTP method`);
        }
      }
      
    } catch (error) {
      result.errors.push('OpenAPI schema must be valid JSON');
    }
  }

  /**
   * Validate npm dependencies
   */
  private static validateDependencies(dependencies: string[], result: ValidationResult): void {
    if (!Array.isArray(dependencies)) {
      result.errors.push('Dependencies must be an array');
      return;
    }

    // Check for suspicious packages
    const suspiciousPackages = [
      'child_process',
      'fs-extra',
      'shelljs',
      'node-cmd',
      'exec'
    ];

    for (const dep of dependencies) {
      if (suspiciousPackages.includes(dep)) {
        result.securityIssues.push(`Suspicious dependency detected: ${dep}`);
      }
    }

    // Validate package name format
    for (const dep of dependencies) {
      if (!/^[@a-z0-9-_.\/]+$/i.test(dep)) {
        result.errors.push(`Invalid package name format: ${dep}`);
      }
    }
  } 
 /**
   * Check for coding best practices
   */
  private static checkBestPractices(code: string, result: ValidationResult): void {
    // Check for async/await usage
    if (code.includes('Promise') && !code.includes('await')) {
      result.warnings.push('Consider using async/await for better Promise handling');
    }

    // Check for proper parameter validation
    if (!code.includes('validate') && !code.includes('check')) {
      result.warnings.push('Consider adding input parameter validation');
    }

    // Check for response structure consistency
    if (!code.includes('messageVersion') || !code.includes('functionResponse')) {
      result.errors.push('Response must follow Bedrock Agent response format');
    }

    // Check for proper JSON handling
    if (code.includes('JSON.parse') && !code.includes('try')) {
      result.warnings.push('JSON parsing should be wrapped in try-catch blocks');
    }
  }

  /**
   * Calculate code complexity metrics
   */
  public static calculateMetrics(code: string): CodeMetrics {
    const lines = code.split('\n').filter(line => line.trim().length > 0);
    
    return {
      linesOfCode: lines.length,
      complexity: this.calculateCyclomaticComplexity(code),
      dependencies: this.extractImports(code),
      hasAsyncOperations: /async|await|Promise/.test(code),
      hasErrorHandling: /try|catch|throw/.test(code)
    };
  }

  /**
   * Calculate cyclomatic complexity (simplified)
   */
  private static calculateCyclomaticComplexity(code: string): number {
    const complexityPatterns = [
      /if\s*\(/g,
      /else\s+if/g,
      /while\s*\(/g,
      /for\s*\(/g,
      /catch\s*\(/g,
      /case\s+/g,
      /\?\s*:/g, // ternary operator
      /&&/g,
      /\|\|/g
    ];

    let complexity = 1; // Base complexity
    
    for (const pattern of complexityPatterns) {
      const matches = code.match(pattern);
      if (matches) {
        complexity += matches.length;
      }
    }

    return complexity;
  }

  /**
   * Extract import statements from code
   */
  private static extractImports(code: string): string[] {
    const importPattern = /import\s+.*?from\s+['"]([^'"]+)['"]/g;
    const requirePattern = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    
    const imports: string[] = [];
    let match;

    while ((match = importPattern.exec(code)) !== null) {
      imports.push(match[1]);
    }

    while ((match = requirePattern.exec(code)) !== null) {
      imports.push(match[1]);
    }

    return imports;
  }
}