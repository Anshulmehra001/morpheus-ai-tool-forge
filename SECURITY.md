# Morpheus Security Implementation

This document outlines the comprehensive security hardening and production readiness features implemented in the Morpheus Meta-Agent system.

## Security Features Overview

### 1. Input Validation and Sanitization

**Location**: `src/orchestrator/services/input-validator.ts`

**Features**:
- **Comprehensive Pattern Detection**: Detects 50+ dangerous patterns including:
  - Code injection (eval, Function constructor, etc.)
  - SQL injection patterns
  - XSS and script injection
  - Command injection
  - Path traversal attacks
  - Credential leakage patterns
  - Obfuscation attempts

- **Risk Scoring System**: Each input receives a risk score based on detected patterns
  - High-risk patterns: 30 points (eval, child_process, etc.)
  - Medium-risk patterns: 15 points (dynamic imports, etc.)
  - Low-risk patterns: 5 points (path traversal, etc.)

- **Input Sanitization**: Automatically removes or escapes dangerous characters
- **Rate Limited Validation**: Prevents abuse with per-client validation limits
- **Content Caching**: Caches validation results to improve performance

**Security Thresholds**:
- User prompts: Risk score < 20 to pass validation
- Generated code: Risk score < 15 to pass validation
- Automatic rejection for risk scores ≥ 30

### 2. Rate Limiting and DoS Protection

**Location**: `src/orchestrator/services/rate-limiter.ts`

**Features**:
- **Multi-tier Rate Limiting**:
  - Per-minute limits (default: 10 requests)
  - Per-hour limits (default: 100 requests)
  - Per-day limits (default: 500 requests)
  - Tool generation limits (default: 20 per day)
  - Concurrent forge operations (default: 3 max)

- **DynamoDB-backed Storage**: Persistent rate limiting across Lambda invocations
- **Automatic Reset**: Time-based counter resets
- **Graceful Degradation**: Fails open if DynamoDB is unavailable
- **Client Identification**: Uses IP + User-Agent for fingerprinting

**Configuration** (Environment Variables):
```bash
MAX_REQUESTS_PER_MINUTE=10
MAX_REQUESTS_PER_HOUR=100
MAX_REQUESTS_PER_DAY=500
MAX_TOOL_GENERATIONS_PER_DAY=20
MAX_CONCURRENT_FORGE_OPERATIONS=3
```

### 3. Security Monitoring and Alerting

**Location**: `src/orchestrator/services/security-monitor.ts`

**Features**:
- **Real-time Security Event Recording**:
  - Suspicious input detection
  - Rate limit violations
  - Dangerous code generation
  - System errors and anomalies

- **CloudWatch Integration**: Automatic metrics publishing
- **SNS Alerting**: Immediate alerts for critical security events
- **Threshold-based Alerting**: Configurable alert thresholds
- **Performance Monitoring**: Tracks operation duration and success rates

**Alert Thresholds** (Configurable):
```bash
SUSPICIOUS_INPUTS_THRESHOLD=10    # per hour
RATE_LIMIT_THRESHOLD=20          # per hour
DANGEROUS_CODE_THRESHOLD=5       # per day
SYSTEM_ERRORS_THRESHOLD=5        # per minute
```

### 4. Generated Code Security Validation

**Location**: `src/orchestrator/services/code-validator.ts`

**Features**:
- **Static Code Analysis**: Scans generated Lambda code for vulnerabilities
- **Dependency Validation**: Checks npm dependencies for dangerous packages
- **Security Pattern Detection**: Identifies potential security issues
- **Code Metrics**: Calculates complexity and quality metrics
- **Best Practices Enforcement**: Ensures proper error handling and logging

**Validation Checks**:
- Code execution vulnerabilities (eval, Function constructor)
- File system access patterns
- Network security issues
- Hardcoded credentials detection
- SQL injection patterns
- Dynamic import vulnerabilities

### 5. Resource Limits and Constraints

**Features**:
- **Lambda Resource Validation**: Memory (128MB-3008MB), Timeout (1-900s)
- **Environment Variable Limits**: 4KB per variable
- **Schema Size Limits**: 50KB for OpenAPI schemas
- **Input Length Limits**: 10KB for prompts, 5KB for task descriptions

### 6. Infrastructure Security

**SAM Template Security Enhancements**:
- **Least Privilege IAM**: Minimal required permissions
- **Resource Isolation**: Generated tools are isolated from each other
- **Security Monitoring**: CloudWatch and SNS integration
- **Configurable Security Parameters**: Environment-based security settings

## Security Architecture

```mermaid
graph TB
    User[User Request] --> Validator[Input Validator]
    Validator --> RateLimit[Rate Limiter]
    RateLimit --> Orchestrator[Main Orchestrator]
    
    Orchestrator --> Monitor[Security Monitor]
    Monitor --> CloudWatch[CloudWatch Metrics]
    Monitor --> SNS[SNS Alerts]
    
    Orchestrator --> Forge[Forge Workflow]
    Forge --> CodeValidator[Code Validator]
    CodeValidator --> SecurityScan[Security Scan]
    
    SecurityScan --> Deploy[Secure Deployment]
    Deploy --> IsolatedLambda[Isolated Lambda Tool]
```

## Security Event Types

### 1. SUSPICIOUS_INPUT
- **Trigger**: Dangerous patterns detected in user input
- **Severity**: LOW, MEDIUM, HIGH based on risk score
- **Action**: Input rejected, event logged, potential alert

### 2. RATE_LIMIT_EXCEEDED
- **Trigger**: Client exceeds configured rate limits
- **Severity**: MEDIUM, HIGH based on violation type
- **Action**: Request blocked, retry-after header sent

### 3. DANGEROUS_CODE_GENERATED
- **Trigger**: Generated code contains security vulnerabilities
- **Severity**: HIGH, CRITICAL based on vulnerability type
- **Action**: Code generation blocked, immediate alert

### 4. UNAUTHORIZED_ACCESS
- **Trigger**: Invalid authentication or authorization
- **Severity**: HIGH, CRITICAL
- **Action**: Access denied, security team notified

### 5. SYSTEM_ERROR
- **Trigger**: System anomalies, resource exhaustion
- **Severity**: LOW to CRITICAL based on impact
- **Action**: Error logged, potential system remediation

## Penetration Testing Coverage

The security implementation includes comprehensive penetration tests covering:

### Input Injection Attacks
- Code injection (eval, Function constructor)
- SQL injection (UNION SELECT, DROP TABLE)
- XSS and script injection
- Command injection (rm -rf, netcat)
- Path traversal (../../../etc/passwd)

### Generated Code Security
- Dangerous code pattern detection
- Credential leakage identification
- Network security validation
- Dependency security scanning

### Rate Limiting and DoS Protection
- Rapid-fire attack simulation
- Distributed attack scenarios
- Resource exhaustion prevention
- Concurrent operation limits

### Edge Cases and Validation
- Unicode and encoding attacks
- Obfuscation attempt detection
- Large input handling
- Cache poisoning prevention

## Production Deployment Security

### Environment Variables
```bash
# Security Configuration
ENABLE_SECURITY_MONITORING=true
SECURITY_ALERTS_SNS_TOPIC=arn:aws:sns:region:account:security-alerts
MAX_REQUESTS_PER_MINUTE=10
MAX_REQUESTS_PER_HOUR=100
MAX_REQUESTS_PER_DAY=500
MAX_TOOL_GENERATIONS_PER_DAY=20
MAX_CONCURRENT_FORGE_OPERATIONS=3

# Alert Thresholds
SUSPICIOUS_INPUTS_THRESHOLD=10
RATE_LIMIT_THRESHOLD=20
DANGEROUS_CODE_THRESHOLD=5
SYSTEM_ERRORS_THRESHOLD=5
```

### IAM Permissions
The system follows the principle of least privilege with specific permissions for:
- Bedrock agent invocation
- Lambda function management
- DynamoDB state management
- CloudWatch metrics publishing
- SNS alert publishing

### Monitoring and Alerting
- **CloudWatch Dashboards**: Real-time security metrics
- **SNS Notifications**: Immediate critical alerts
- **Log Aggregation**: Centralized security event logging
- **Automated Response**: Configurable incident response

## Security Best Practices

### For Administrators
1. **Regular Security Reviews**: Monitor CloudWatch dashboards
2. **Alert Configuration**: Set up SNS subscriptions for security alerts
3. **Rate Limit Tuning**: Adjust limits based on usage patterns
4. **Credential Management**: Use IAM roles, never hardcode credentials
5. **Network Security**: Deploy in private subnets when possible

### For Developers
1. **Input Validation**: Always validate user inputs
2. **Error Handling**: Implement comprehensive error handling
3. **Logging**: Log security-relevant events
4. **Testing**: Include security tests in CI/CD pipeline
5. **Code Review**: Review generated code for security issues

## Compliance and Standards

The security implementation follows industry standards:
- **OWASP Top 10**: Protection against common web vulnerabilities
- **AWS Security Best Practices**: Follows AWS security guidelines
- **Zero Trust Architecture**: Assumes no implicit trust
- **Defense in Depth**: Multiple layers of security controls

## Security Incident Response

### Automated Response
1. **Input Validation Failures**: Automatic request rejection
2. **Rate Limit Violations**: Temporary client blocking
3. **Code Security Issues**: Generation process termination
4. **System Anomalies**: Automatic alerting and logging

### Manual Response
1. **Critical Alerts**: Immediate investigation required
2. **Threshold Violations**: Review and adjust limits
3. **Security Events**: Analyze patterns and trends
4. **Incident Documentation**: Maintain security incident logs

## Testing and Validation

### Security Test Suite
- **Unit Tests**: Individual component security validation
- **Integration Tests**: End-to-end security workflow testing
- **Penetration Tests**: Simulated attack scenarios
- **Performance Tests**: Security overhead measurement

### Continuous Security
- **Automated Testing**: Security tests in CI/CD pipeline
- **Regular Audits**: Periodic security assessments
- **Vulnerability Scanning**: Dependency and code scanning
- **Security Metrics**: Continuous monitoring and improvement

This comprehensive security implementation ensures that Morpheus operates safely in production environments while maintaining its innovative autonomous tool creation capabilities.