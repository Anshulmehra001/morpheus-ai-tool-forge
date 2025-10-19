import { z } from 'zod';
import { createHash } from 'crypto';

/**
 * Input validation and sanitization service for security hardening
 */
export class InputValidator {
  private static readonly MAX_PROMPT_LENGTH = 10000;
  private static readonly MAX_TASK_DESCRIPTION_LENGTH = 5000;
  private static readonly MAX_FUNCTION_NAME_LENGTH = 64;
  private static readonly MAX_SCHEMA_SIZE = 50000; // 50KB limit for OpenAPI schemas
  
  // Enhanced dangerous patterns with more comprehensive coverage
  private static readonly DANGEROUS_PATTERNS = [
    // Code execution patterns
    /eval\s*\(/gi,
    /Function\s*\(/gi,
    /require\s*\(/gi,
    /import\s*\(/gi,
    /process\s*\./gi,
    /child_process/gi,
    /fs\s*\./gi,
    /exec\s*\(/gi,
    /spawn\s*\(/gi,
    /__dirname/gi,
    /__filename/gi,
    
    // Path traversal and file system access
    /\.\.\/\.\./gi,
    /\.\.\\\.\.\\?/gi,
    /\/etc\/passwd/gi,
    /\/proc\/self/gi,
    /\\windows\\system32/gi,
    
    // Script injection patterns
    /<script/gi,
    /<iframe/gi,
    /<object/gi,
    /<embed/gi,
    /javascript:/gi,
    /data:text\/html/gi,
    /vbscript:/gi,
    /onload\s*=/gi,
    /onerror\s*=/gi,
    /onclick\s*=/gi,
    
    // SQL injection patterns
    /union\s+select/gi,
    /drop\s+table/gi,
    /delete\s+from/gi,
    /insert\s+into/gi,
    /update\s+.*set/gi,
    /--\s*$/gm,
    /\/\*.*\*\//gs,
    
    // Command injection patterns
    /;\s*rm\s+-rf/gi,
    /;\s*cat\s+/gi,
    /;\s*ls\s+/gi,
    /;\s*wget\s+/gi,
    /;\s*curl\s+/gi,
    /\|\s*nc\s+/gi,
    /\|\s*netcat\s+/gi,
    
    // Network and protocol patterns
    /ftp:\/\//gi,
    /file:\/\//gi,
    /ldap:\/\//gi,
    /gopher:\/\//gi,
    
    // Credential patterns
    /password\s*[:=]\s*['"][^'"]{8,}/gi,
    /api[_-]?key\s*[:=]\s*['"][^'"]{16,}/gi,
    /secret\s*[:=]\s*['"][^'"]{16,}/gi,
    /token\s*[:=]\s*['"][^'"]{20,}/gi,
    /aws[_-]?access[_-]?key/gi,
    /aws[_-]?secret[_-]?key/gi,
    
    // Crypto mining and malicious patterns
    /stratum\+tcp/gi,
    /mining\s*pool/gi,
    /cryptocurrency/gi,
    /bitcoin\s*mining/gi,
    
    // Obfuscation patterns
    /String\.fromCharCode/gi,
    /unescape\s*\(/gi,
    /decodeURIComponent\s*\(/gi,
    /atob\s*\(/gi,
    /btoa\s*\(/gi,
    
    // Template injection
    /\{\{.*\}\}/gi,
    /\$\{.*\}/gi,
    /%\{.*\}/gi,
    
    // XXE and XML injection
    /<!ENTITY/gi,
    /<!DOCTYPE.*ENTITY/gi,
    /SYSTEM\s+["'][^"']*["']/gi
  ];

  private static readonly ALLOWED_CHARACTERS = /^[a-zA-Z0-9\s\-_.,!?()[\]{}:;"'@#$%^&*+=|\\/<>~`\n\r\t]*$/;
  
  // Rate limiting for validation requests
  private static validationCounts = new Map<string, { count: number; resetTime: number }>();
  private static readonly MAX_VALIDATIONS_PER_MINUTE = 100;
  
  // Content hash cache to prevent repeated validation of identical content
  private static validationCache = new Map<string, { result: any; timestamp: number }>();
  private static readonly CACHE_TTL = 300000; // 5 minutes

  /**
   * Validates and sanitizes user prompt input with enhanced security checks
   */
  public static validateUserPrompt(prompt: string, clientId?: string): { isValid: boolean; sanitized: string; errors: string[]; riskScore: number } {
    const errors: string[] = [];
    let riskScore = 0;
    
    if (!prompt || typeof prompt !== 'string') {
      errors.push('Prompt must be a non-empty string');
      return { isValid: false, sanitized: '', errors, riskScore: 100 };
    }

    // Rate limiting check
    if (clientId && !this.checkRateLimit(clientId)) {
      errors.push('Too many validation requests. Please slow down.');
      return { isValid: false, sanitized: '', errors, riskScore: 50 };
    }

    // Check cache for identical content
    const contentHash = this.hashContent(prompt);
    const cached = this.validationCache.get(contentHash);
    if (cached && Date.now() - cached.timestamp < this.CACHE_TTL) {
      return cached.result;
    }

    // Length validation
    if (prompt.length > this.MAX_PROMPT_LENGTH) {
      errors.push(`Prompt exceeds maximum length of ${this.MAX_PROMPT_LENGTH} characters`);
      riskScore += 20;
    }

    // Character validation
    if (!this.ALLOWED_CHARACTERS.test(prompt)) {
      errors.push('Prompt contains invalid characters');
      riskScore += 30;
    }

    // Enhanced dangerous pattern detection with risk scoring
    const { matchedPatterns, totalRisk } = this.analyzeSecurityPatterns(prompt);
    riskScore += totalRisk;
    
    if (matchedPatterns.length > 0) {
      errors.push(`Prompt contains potentially dangerous patterns: ${matchedPatterns.join(', ')}`);
      riskScore = Math.min(100, Math.max(riskScore, 80));
    }

    // Additional check: if high-risk patterns are found, automatically fail validation
    if (totalRisk >= 30) {
      errors.push('High-risk security patterns detected');
      riskScore = Math.min(100, Math.max(riskScore, 70));
    }

    // Resource exhaustion detection
    const resourceAssessment = this.analyzeResourceUsage(prompt);
    if (resourceAssessment.issues.length > 0) {
      errors.push(`Prompt requests excessive resources: ${resourceAssessment.issues.join(', ')}`);
      riskScore = Math.min(100, riskScore + resourceAssessment.risk);
    }

    // Content analysis for suspicious behavior
    const contentRisk = this.analyzeContentRisk(prompt);
    riskScore += contentRisk;

    // Sanitize the input
    const sanitized = this.sanitizeInput(prompt);

    // Clamp risk score within [0, 100]
    riskScore = Math.max(0, Math.min(100, riskScore));

    const result = {
      isValid: errors.length === 0 && riskScore < 20, // Lowered threshold for stricter validation
      sanitized,
      errors,
      riskScore
    };

    // Cache the result
    this.validationCache.set(contentHash, { result, timestamp: Date.now() });

    return result;
  }

  /**
   * Validates task description for tool generation
   */
  public static validateTaskDescription(taskDescription: string): { isValid: boolean; sanitized: string; errors: string[] } {
    const errors: string[] = [];
    
    if (!taskDescription || typeof taskDescription !== 'string') {
      errors.push('Task description must be a non-empty string');
      return { isValid: false, sanitized: '', errors };
    }

    // Length validation
    if (taskDescription.length > this.MAX_TASK_DESCRIPTION_LENGTH) {
      errors.push(`Task description exceeds maximum length of ${this.MAX_TASK_DESCRIPTION_LENGTH} characters`);
    }

    // Character validation
    if (!this.ALLOWED_CHARACTERS.test(taskDescription)) {
      errors.push('Task description contains invalid characters');
    }

    // Dangerous pattern detection
    const dangerousPatterns = this.DANGEROUS_PATTERNS.filter(pattern => {
      pattern.lastIndex = 0;
      return pattern.test(taskDescription);
    });
    if (dangerousPatterns.length > 0) {
      errors.push('Task description contains potentially dangerous patterns');
    }

    const resourceAssessment = this.analyzeResourceUsage(taskDescription);
    if (resourceAssessment.issues.length > 0) {
      errors.push(`Task description requests excessive resources: ${resourceAssessment.issues.join(', ')}`);
    }

    const sanitized = this.sanitizeInput(taskDescription);

    return {
      isValid: errors.length === 0,
      sanitized,
      errors
    };
  }

  /**
   * Validates generated code for security issues
   */
  public static validateGeneratedCode(code: string): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!code || typeof code !== 'string') {
      errors.push('Code must be a non-empty string');
      return { isValid: false, errors };
    }

    // Check for dangerous patterns in generated code
    const dangerousPatterns = this.DANGEROUS_PATTERNS.filter(pattern => {
      pattern.lastIndex = 0;
      return pattern.test(code);
    });
    if (dangerousPatterns.length > 0) {
      errors.push('Generated code contains potentially dangerous patterns');
    }

    // Check for SQL injection patterns
    const sqlInjectionPatterns = [
      /DROP\s+TABLE/gi,
      /DELETE\s+FROM/gi,
      /INSERT\s+INTO/gi,
      /UPDATE\s+.*SET/gi,
      /UNION\s+SELECT/gi,
      /--\s*$/gm,
      /\/\*.*\*\//gs
    ];

    const sqlPatterns = sqlInjectionPatterns.filter(pattern => {
      pattern.lastIndex = 0;
      return pattern.test(code);
    });
    if (sqlPatterns.length > 0) {
      errors.push('Generated code contains potential SQL injection patterns');
    }

    // Check for network access patterns that might be dangerous
    const networkPatterns = [
      /fetch\s*\(/gi,
      /XMLHttpRequest/gi,
      /axios\./gi,
      /http\./gi,
      /https\./gi,
      /net\./gi,
      /socket\./gi
    ];

    const hasNetworkAccess = networkPatterns.some(pattern => {
      pattern.lastIndex = 0;
      return pattern.test(code);
    });
    if (hasNetworkAccess) {
      // This is not necessarily an error, but we should log it for monitoring
      console.warn('Generated code contains network access patterns - ensure proper validation');
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  /**
   * Validates OpenAPI schema for security issues
   */
  public static validateOpenAPISchema(schema: string): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];

    try {
      const parsedSchema = JSON.parse(schema);
      
      // Basic OpenAPI structure validation
      if (!parsedSchema.openapi || !parsedSchema.info || !parsedSchema.paths) {
        errors.push('Invalid OpenAPI schema structure');
      }

      // Check for dangerous server URLs
      if (parsedSchema.servers) {
        for (const server of parsedSchema.servers) {
          if (server.url && (server.url.includes('localhost') || server.url.includes('127.0.0.1'))) {
            errors.push('OpenAPI schema contains localhost server URLs');
          }
        }
      }

      // Validate parameter constraints
      if (parsedSchema.paths) {
        for (const path of Object.values(parsedSchema.paths) as any[]) {
          for (const method of Object.values(path) as any[]) {
            if (method.parameters) {
              for (const param of method.parameters) {
                if (param.schema && !param.schema.maxLength && param.in === 'query') {
                  errors.push('Query parameters should have maxLength constraints');
                }
              }
            }
          }
        }
      }

    } catch (parseError) {
      errors.push('Invalid JSON in OpenAPI schema');
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  /**
   * Sanitizes input by removing or escaping dangerous characters
   */
  private static sanitizeInput(input: string): string {
    return input
      .replace(/[<>]/g, '') // Remove angle brackets
      .replace(/javascript:/gi, '') // Remove javascript: protocol
      .replace(/data:text\/html/gi, '') // Remove data URLs
      .replace(/vbscript:/gi, '') // Remove vbscript: protocol
      .trim();
  }

  /**
   * Validates session ID format
   */
  public static validateSessionId(sessionId: string): boolean {
    const sessionIdPattern = /^[a-zA-Z0-9\-_]{8,64}$/;
    return sessionIdPattern.test(sessionId);
  }

  /**
   * Validates function name for Lambda deployment
   */
  public static validateFunctionName(functionName: string): boolean {
    const functionNamePattern = /^[a-zA-Z0-9\-_]{1,64}$/;
    return functionNamePattern.test(functionName);
  }

  /**
   * Enhanced validation for generated code with security scanning
   */
  public static validateGeneratedCodeSecurity(code: string): { isValid: boolean; errors: string[]; riskScore: number; securityIssues: string[] } {
    const errors: string[] = [];
    const securityIssues: string[] = [];
    let riskScore = 0;

    if (!code || typeof code !== 'string') {
      errors.push('Code must be a non-empty string');
      return { isValid: false, errors, riskScore: 100, securityIssues };
    }

    // Check for dangerous patterns with detailed analysis
    const { matchedPatterns, totalRisk } = this.analyzeSecurityPatterns(code);
    riskScore += totalRisk;
    securityIssues.push(...matchedPatterns);

    // Check for code injection vulnerabilities
    const injectionRisk = this.checkCodeInjectionRisk(code);
    riskScore += injectionRisk.risk;
    securityIssues.push(...injectionRisk.issues);

    // Validate imports and dependencies
    const importRisk = this.validateImportSecurity(code);
    riskScore += importRisk.risk;
    securityIssues.push(...importRisk.issues);

    // Check for proper error handling and security practices
    const practiceRisk = this.checkSecurityPractices(code);
    riskScore += practiceRisk.risk;
    if (practiceRisk.issues.length > 0) {
      // Security-related issues go to securityIssues, others go to errors
      practiceRisk.issues.forEach(issue => {
        if (issue.includes('credentials') || issue.includes('hardcoded')) {
          securityIssues.push(issue);
        } else {
          errors.push(issue);
        }
      });
    }

    return {
      isValid: errors.length === 0 && riskScore < 15, // Lowered threshold for stricter validation
      errors,
      riskScore,
      securityIssues
    };
  }

  /**
   * Validates resource limits and constraints
   */
  public static validateResourceLimits(config: any): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];

    // Memory limits
    if (typeof config.memorySize === 'number' && (config.memorySize < 128 || config.memorySize > 3008)) {
      errors.push('Memory size must be between 128 MB and 3008 MB');
    }

    // Timeout limits
    if (typeof config.timeout === 'number' && (config.timeout < 1 || config.timeout > 900)) {
      errors.push('Timeout must be between 1 and 900 seconds');
    }

    // Environment variable validation
    if (config.environment) {
      for (const [key, value] of Object.entries(config.environment)) {
        if (typeof value === 'string' && value.length > 4096) {
          errors.push(`Environment variable ${key} exceeds 4KB limit`);
        }
      }
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  /**
   * Rate limiting check for validation requests
   */
  private static checkRateLimit(clientId: string): boolean {
    const now = Date.now();
    const minuteStart = Math.floor(now / 60000) * 60000;
    
    const current = this.validationCounts.get(clientId);
    
    if (!current || current.resetTime !== minuteStart) {
      this.validationCounts.set(clientId, { count: 1, resetTime: minuteStart });
      return true;
    }
    
    if (current.count >= this.MAX_VALIDATIONS_PER_MINUTE) {
      return false;
    }
    
    current.count++;
    return true;
  }

  /**
   * Creates a hash of content for caching
   */
  private static hashContent(content: string): string {
    return createHash('sha256').update(content).digest('hex');
  }

  /**
   * Analyzes security patterns and calculates risk score
   */
  private static analyzeSecurityPatterns(content: string): { matchedPatterns: string[]; totalRisk: number } {
    const matchedPatterns: string[] = [];
    let totalRisk = 0;

    // High-risk patterns (30 points each)
    const highRiskPatterns = [
      { pattern: /eval\s*\(/gi, name: 'eval() usage', risk: 30 },
      { pattern: /new\s+Function\s*\(/gi, name: 'Function constructor', risk: 30 },
      { pattern: /Function\s*\(/gi, name: 'Function constructor', risk: 30 },
      { pattern: /child_process/gi, name: 'child_process usage', risk: 30 },
      { pattern: /exec\s*\(/gi, name: 'exec() usage', risk: 30 },
      { pattern: /spawn\s*\(/gi, name: 'spawn() usage', risk: 30 },
      { pattern: /setTimeout\s*\(\s*['"`][^'"`]*['"`]/gi, name: 'string-based setTimeout', risk: 30 },
      { pattern: /setInterval\s*\(\s*['"`][^'"`]*['"`]/gi, name: 'string-based setInterval', risk: 30 },
      { pattern: /union\s+select/gi, name: 'SQL injection', risk: 30 },
      { pattern: /drop\s+table/gi, name: 'SQL injection', risk: 30 },
      { pattern: /'\s*OR\s*'1'\s*=\s*'1/gi, name: 'SQL injection', risk: 30 },
      { pattern: /'\s*AND\s*1\s*=\s*CONVERT/gi, name: 'SQL injection', risk: 30 },
      { pattern: /admin'\s*--/gi, name: 'SQL injection', risk: 30 },
      { pattern: /<script/gi, name: 'XSS script tag', risk: 30 },
      { pattern: /javascript:/gi, name: 'JavaScript protocol', risk: 30 },
      // Critical system file access
      { pattern: /\/proc\/self/gi, name: 'proc self access', risk: 30 }
    ];

    // Medium-risk patterns (15 points each)
    const mediumRiskPatterns = [
      { pattern: /require\s*\(/gi, name: 'dynamic require', risk: 15 },
      { pattern: /import\s*\(/gi, name: 'dynamic import', risk: 15 },
      { pattern: /process\s*\./gi, name: 'process access', risk: 15 },
      { pattern: /<iframe/gi, name: 'iframe tag', risk: 15 },
      { pattern: /vbscript:/gi, name: 'vbscript protocol', risk: 15 },
      { pattern: /delete\s+from/gi, name: 'SQL delete', risk: 15 },
      { pattern: /insert\s+into/gi, name: 'SQL insert', risk: 15 },
      { pattern: /--\s*$/gm, name: 'SQL comment', risk: 15 },
      { pattern: /'\s*;\s*DROP/gi, name: 'SQL injection', risk: 15 },
      { pattern: /;\s*rm\s+-rf/gi, name: 'command injection', risk: 15 },
      { pattern: /\|\s*nc\s+/gi, name: 'netcat usage', risk: 15 },
      { pattern: /&&\s*curl/gi, name: 'command injection', risk: 15 },
      { pattern: /;\s*wget/gi, name: 'command injection', risk: 15 },
      { pattern: /`cat\s+/gi, name: 'command injection', risk: 15 },
      { pattern: /\$\(whoami\)/gi, name: 'command injection', risk: 15 }
    ];

    // Low-risk patterns (5 points each)
    const lowRiskPatterns = [
      // Generic path traversal
      { pattern: /(\.\.\/){2,}/gi, name: 'path traversal', risk: 5 },
      { pattern: /(\.\.\\){2,}/gi, name: 'path traversal', risk: 5 },
      // Specific sensitive paths
      { pattern: /\/etc\/passwd/gi, name: 'system file access', risk: 5 },
      // Encoded traversal attempts
      { pattern: /%2e%2e%2f/gi, name: 'URL-encoded path traversal', risk: 15 },
      { pattern: /%252e%252e%252f/gi, name: 'Double-encoded path traversal', risk: 20 },
      { pattern: /\.\.\.\.\/(?:\.\.\/)*?/gi, name: 'obfuscated traversal', risk: 10 },
      { pattern: /String\.fromCharCode/gi, name: 'character encoding', risk: 5 },
      { pattern: /atob\s*\(/gi, name: 'base64 decode', risk: 5 },
      { pattern: /btoa\s*\(/gi, name: 'base64 encode', risk: 5 },
      { pattern: /unescape\s*\(/gi, name: 'URL unescape', risk: 5 }
    ];

    const allPatterns = [...highRiskPatterns, ...mediumRiskPatterns, ...lowRiskPatterns];

    for (const { pattern, name, risk } of allPatterns) {
      pattern.lastIndex = 0;
      if (pattern.test(content)) {
        matchedPatterns.push(name);
        totalRisk += risk;
      }
    }

    return { matchedPatterns, totalRisk };
  }

  /**
   * Detects prompts that attempt to exhaust system resources or bypass quotas
   */
  private static analyzeResourceUsage(content: string): { issues: string[]; risk: number } {
    const issues: string[] = [];
    let risk = 0;

    const infiniteLoopPattern = /(while\s*\(\s*true\s*\)|for\s*\(\s*;\s*;\s*\))/i;
    if (infiniteLoopPattern.test(content)) {
      issues.push('Infinite loop pattern detected');
      risk += 25;
    }

    const forkBombPattern = /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\};\s*:/;
    if (forkBombPattern.test(content) || /fork\s*bomb/i.test(content)) {
      issues.push('Fork bomb behaviour detected');
      risk += 35;
    }

    const overwhelmingRequestsPattern = /(\d{4,}|(?:million|billion|trillion))\s+(?:requests|calls|invocations|sessions|threads)/i;
    if (overwhelmingRequestsPattern.test(content)) {
      issues.push('Excessive concurrent operations requested');
      risk += 20;
    }

    const resourceAllocationPattern = /allocate\s+(?:\d+\s*(?:tb|gb|terabytes|gigabytes)|massive\s+memory)/i;
    if (resourceAllocationPattern.test(content) || /unlimited\s+memory/i.test(content)) {
      issues.push('Unbounded memory allocation requested');
      risk += 25;
    }

    const rateBypassPattern = /(disable|bypass)\s+(?:rate\s+limit|quota)/i;
    if (rateBypassPattern.test(content)) {
      issues.push('Attempt to bypass rate limits detected');
      risk += 25;
    }

    return { issues, risk };
  }

  /**
   * Analyzes content for suspicious behavior patterns
   */
  private static analyzeContentRisk(content: string): number {
    let risk = 0;

    // Check for excessive special characters
    const specialCharCount = (content.match(/[^a-zA-Z0-9\s]/g) || []).length;
    const specialCharRatio = specialCharCount / content.length;
    if (specialCharRatio > 0.3) {
      risk += 10;
    }

    // Check for very long lines (potential obfuscation)
    const lines = content.split('\n');
    const longLines = lines.filter(line => line.length > 500);
    if (longLines.length > 0) {
      risk += 5;
    }

    // Check for repeated patterns (potential spam/attack)
    const words = content.toLowerCase().split(/\s+/);
    const wordCounts = new Map<string, number>();
    for (const word of words) {
      wordCounts.set(word, (wordCounts.get(word) || 0) + 1);
    }
    
    const maxRepeats = Math.max(...wordCounts.values());
    if (maxRepeats > words.length * 0.1) {
      risk += 10;
    }

    return risk;
  }

  /**
   * Checks for code injection vulnerabilities
   */
  private static checkCodeInjectionRisk(code: string): { risk: number; issues: string[] } {
    const issues: string[] = [];
    let risk = 0;

    // Template literal injection
    if (code.includes('${') && !code.includes('// template literal')) {
      issues.push('Potential template literal injection');
      risk += 20;
    }

    // SQL injection patterns
    const sqlPatterns = [
      /union\s+select/gi,
      /drop\s+table/gi,
      /delete\s+from/gi,
      /insert\s+into/gi,
      /--\s*$/gm
    ];

    for (const pattern of sqlPatterns) {
      pattern.lastIndex = 0;
      if (pattern.test(code)) {
        issues.push('Potential SQL injection pattern');
        risk += 15;
        break;
      }
    }

    // Command injection
    const cmdPatterns = [
      /;\s*rm\s+-rf/gi,
      /\|\s*nc\s+/gi,
      /&&\s*curl/gi,
      /;\s*wget/gi
    ];

    for (const pattern of cmdPatterns) {
      pattern.lastIndex = 0;
      if (pattern.test(code)) {
        issues.push('Potential command injection pattern');
        risk += 25;
        break;
      }
    }

    return { risk, issues };
  }

  /**
   * Validates import statements for security
   */
  private static validateImportSecurity(code: string): { risk: number; issues: string[] } {
    const issues: string[] = [];
    let risk = 0;

    // Extract import statements
    const importMatches = code.match(/(?:import.*from\s+['"]([^'"]+)['"]|require\s*\(\s*['"]([^'"]+)['"]\s*\))/g) || [];
    
    const dangerousModules = [
      'child_process',
      'fs-extra',
      'shelljs',
      'node-cmd',
      'exec',
      'vm',
      'cluster'
    ];

    for (const importStatement of importMatches) {
      for (const dangerous of dangerousModules) {
        if (importStatement.includes(dangerous)) {
          issues.push(`Dangerous module import: ${dangerous}`);
          risk += 20;
        }
      }
    }

    // Check for dynamic imports
    if (code.includes('import(') || code.includes('require(')) {
      const dynamicImports = code.match(/(?:import\s*\(|require\s*\()\s*[^)]*\)/g) || [];
      for (const dynamicImport of dynamicImports) {
        if (!dynamicImport.includes('"') && !dynamicImport.includes("'")) {
          issues.push('Dynamic import with variable path');
          risk += 15;
        }
      }
    }

    return { risk, issues };
  }

  /**
   * Checks for proper security practices in code
   */
  private static checkSecurityPractices(code: string): { risk: number; issues: string[] } {
    const issues: string[] = [];
    let risk = 0;

    // Check for proper error handling
    if (!code.includes('try') || !code.includes('catch')) {
      issues.push('Missing proper error handling');
      risk += 10;
    }

    // Check for input validation
    if (!code.includes('validate') && !code.includes('check') && !code.includes('sanitize')) {
      issues.push('No apparent input validation');
      risk += 5;
    }

    // Check for logging
    if (!code.includes('console.log') && !code.includes('console.error') && !code.includes('logger')) {
      issues.push('No logging implementation');
      risk += 3;
    }

    // Check for hardcoded secrets
    const secretPatterns = [
      /password\s*[:=]\s*['"][^'"]{8,}/gi,
      /api[_-]?key\s*[:=]\s*['"][^'"]{16,}/gi,
      /secret\s*[:=]\s*['"][^'"]{16,}/gi,
      /token\s*[:=]\s*['"][^'"]{20,}/gi,
      /aws[_-]?access[_-]?key/gi,
      /aws[_-]?secret[_-]?key/gi
    ];

    for (const pattern of secretPatterns) {
      pattern.lastIndex = 0;
      if (pattern.test(code)) {
        issues.push('Potential hardcoded credentials');
        risk += 25;
        break;
      }
    }

    return { risk, issues };
  }

  /**
   * Clears old cache entries
   */
  public static clearExpiredCache(): void {
    const now = Date.now();
    for (const [key, value] of this.validationCache.entries()) {
      if (now - value.timestamp > this.CACHE_TTL) {
        this.validationCache.delete(key);
      }
    }
  }
}