# Morpheus Meta-Agent Integration Tests

This directory contains comprehensive end-to-end integration tests for the Morpheus Meta-Agent system. These tests validate the complete "Forge" workflow and demonstrate the system's autonomous tool creation capabilities.

## Test Structure

### 1. Bitcoin Price Demo Test (`bitcoin-price-demo.test.ts`)
**Purpose**: Validates the complete end-to-end workflow using the Bitcoin price scenario as described in the requirements.

**Test Coverage**:
- Initial Bedrock agent interaction detecting missing tool
- Session state management during tool creation
- Claude 3 Opus code generation for Bitcoin price API
- IAM role creation and policy attachment
- Lambda function deployment and activation
- Bedrock agent integration with new action group
- Successful retry of original request with new tool
- Error handling and graceful failure scenarios

**Key Validations**:
- Requirements 1.2, 2.1, 2.2, 2.3 compliance
- Complete workflow execution within timeout limits
- Proper AWS service interaction patterns
- State persistence throughout the process

### 2. Multiple Tool Generation Test (`multiple-tool-generation.test.ts`)
**Purpose**: Tests complex scenarios involving multiple tool creation and concurrent operations.

**Test Scenarios**:
- **Sequential Tool Creation**: Weather tool followed by stock price tool
- **Concurrent Tool Creation**: Multiple users requesting different tools simultaneously
- **Failure Recovery**: Tool creation failure with automatic retry and recovery
- **Resource Management**: Proper cleanup and resource lifecycle management

**Performance Validations**:
- Concurrent execution efficiency
- Resource isolation between tools
- Error propagation and recovery mechanisms
- System stability under load

### 3. Deployment Validation Test (`deployment-validation.test.ts`)
**Purpose**: Validates the complete system deployment and configuration setup.

**Validation Categories**:
- **SAM Template Validation**: Syntax, resources, and IAM permissions
- **Build Process**: TypeScript compilation and packaging
- **Environment Configuration**: Required variables and validation
- **Dependency Management**: AWS SDK and development dependencies
- **Security Configuration**: IAM roles and resource naming
- **Documentation**: README, deployment, and setup guides
- **Performance Configuration**: Lambda settings and DynamoDB setup

### 4. Performance Benchmark Test (`performance-benchmark.test.ts`)
**Purpose**: Measures system performance under various conditions and validates against baselines.

**Benchmark Categories**:
- **Baseline Performance**: Single tool creation within thresholds
- **Concurrent Load**: Multiple simultaneous requests
- **Memory Pressure**: Performance under memory constraints
- **Scalability**: Multiple tool types and complexity
- **Degradation Recovery**: Performance under simulated AWS service delays
- **Baseline Comparison**: Metrics against established performance targets

**Performance Metrics**:
- Total workflow duration
- Memory usage patterns
- AWS service call efficiency
- Concurrent execution optimization
- Error recovery time

## Running the Tests

### Prerequisites
- Node.js 20.x or higher
- npm or yarn package manager
- AWS CLI configured (for deployment validation)
- SAM CLI installed (for template validation)

### Environment Setup
```bash
# Set required environment variables
export AWS_REGION=us-east-1
export BEDROCK_AGENT_ID=your-agent-id
export BEDROCK_AGENT_ALIAS_ID=your-alias-id
export CLAUDE_MODEL_ID=anthropic.claude-3-opus-20240229-v1:0
export SESSION_TABLE_NAME=your-session-table
```

### Running Individual Test Suites

```bash
# Run Bitcoin price demo test
npm test -- __tests__/integration/bitcoin-price-demo.test.ts

# Run multiple tool generation test
npm test -- __tests__/integration/multiple-tool-generation.test.ts

# Run deployment validation test
npm test -- __tests__/integration/deployment-validation.test.ts

# Run performance benchmark test
npm test -- __tests__/integration/performance-benchmark.test.ts
```

### Running All Integration Tests

```bash
# Run all integration tests
npm test -- __tests__/integration/

# Run with verbose output
npm test -- __tests__/integration/ --verbose

# Run with coverage
npm test -- __tests__/integration/ --coverage
```

### Using the Test Runner Script

```bash
# Run comprehensive integration test suite
node ../../scripts/run-integration-tests.js

# This script includes:
# - Prerequisites checking
# - Environment setup
# - Build validation
# - All integration tests
# - Performance reporting
```

## Test Configuration

### Timeouts
- Unit tests: 30 seconds (default)
- Integration tests: 60 seconds
- Performance tests: 120 seconds (for complex scenarios)

### Mock Configuration
All tests use `aws-sdk-client-mock` to simulate AWS service interactions:
- **Bedrock Agent Runtime**: Tool not found responses and successful completions
- **Bedrock Runtime**: Claude 3 Opus code generation responses
- **Lambda**: Function creation and deployment simulation
- **IAM**: Role creation and policy attachment
- **DynamoDB**: Session state management operations
- **Bedrock Agent**: Action group integration

### Test Data
Tests use realistic but synthetic data:
- Generated Lambda function code with proper Bedrock Agent event handling
- Valid OpenAPI 3.0 schemas for tool integration
- Proper AWS resource ARNs and naming conventions
- Realistic response times and error scenarios

## Demo Scenarios

### Running the Demo Script
```bash
# Run interactive demo (requires deployed system)
node ../../scripts/demo-scenarios.js https://your-api-gateway-url

# The demo includes:
# - Bitcoin price tool creation
# - Weather lookup tool creation
# - Stock price tool creation
# - Complex calculation tool creation
# - Multi-tool orchestration
# - Interactive mode for custom requests
```

### Demo Features
- **Visual Progress**: Typing effects and progress indicators
- **Real-time Metrics**: Performance and timing information
- **Interactive Mode**: Custom tool creation requests
- **Error Demonstration**: Graceful failure handling
- **"Wow Factor"**: Showcases autonomous tool creation capabilities

## Performance Baselines

### Expected Performance Metrics
- **Tool Creation Duration**: < 25 seconds end-to-end
- **Memory Usage**: < 50MB additional heap usage
- **AWS Service Calls**: < 15 total service interactions
- **Concurrent Efficiency**: > 60% improvement over sequential execution
- **Error Recovery**: < 5 seconds for retry operations

### Monitoring and Alerting
Integration tests include performance monitoring:
- Duration tracking for each workflow step
- Memory usage profiling
- AWS service call optimization
- Concurrent execution efficiency
- Error rate and recovery metrics

## Troubleshooting

### Common Issues

1. **Timeout Errors**
   - Increase test timeout values in Jest configuration
   - Check AWS service mock response times
   - Verify system performance under load

2. **Mock Configuration Errors**
   - Ensure all AWS SDK clients are properly mocked
   - Verify mock response formats match expected schemas
   - Check environment variable configuration

3. **Environment Setup Issues**
   - Verify Node.js version compatibility (20.x+)
   - Ensure all dependencies are installed
   - Check AWS CLI and SAM CLI availability

4. **Performance Test Failures**
   - Review system resource availability
   - Check for memory leaks in test setup
   - Verify baseline performance expectations

### Debug Mode
Enable detailed logging for troubleshooting:
```bash
# Run tests with debug output
DEBUG=* npm test -- __tests__/integration/

# Run specific test with verbose Jest output
npm test -- __tests__/integration/bitcoin-price-demo.test.ts --verbose --no-cache
```

## Contributing

### Adding New Integration Tests
1. Create test file in `__tests__/integration/` directory
2. Follow existing naming convention: `feature-name.test.ts`
3. Include comprehensive mock setup and teardown
4. Add performance metrics and validation
5. Update this README with test description

### Test Guidelines
- **Comprehensive Coverage**: Test all workflow paths and error scenarios
- **Realistic Mocking**: Use realistic response times and data
- **Performance Validation**: Include timing and resource usage checks
- **Error Handling**: Test failure scenarios and recovery mechanisms
- **Documentation**: Include clear test descriptions and expected outcomes

### Performance Testing
- Establish baseline metrics for new features
- Include concurrent execution tests
- Validate memory usage patterns
- Test error recovery performance
- Monitor AWS service call efficiency

## Integration with CI/CD

### GitHub Actions Integration
```yaml
- name: Run Integration Tests
  run: |
    cd src/orchestrator
    npm install
    npm run build
    npm test -- __tests__/integration/ --coverage
```

### Test Reporting
Integration tests generate:
- Jest test results and coverage reports
- Performance benchmark data
- AWS service interaction metrics
- Error rate and recovery statistics

### Quality Gates
- All integration tests must pass
- Performance metrics within baseline thresholds
- Code coverage > 80% for integration scenarios
- No memory leaks or resource cleanup issues