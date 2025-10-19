#!/usr/bin/env node

/**
 * Integration Test Runner for Morpheus Meta-Agent
 * 
 * This script runs all integration tests and provides comprehensive
 * reporting on the system's end-to-end functionality.
 */

const { execSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

class IntegrationTestRunner {
  constructor() {
    this.testResults = {
      passed: 0,
      failed: 0,
      skipped: 0,
      total: 0,
      details: []
    };
    this.startTime = Date.now();
  }

  log(message, level = 'info') {
    const timestamp = new Date().toISOString();
    const prefix = {
      info: '📋',
      success: '✅',
      error: '❌',
      warning: '⚠️',
      debug: '🔍'
    }[level] || '📋';
    
    console.log(`${prefix} [${timestamp}] ${message}`);
  }

  async runCommand(command, options = {}) {
    return new Promise((resolve, reject) => {
      const child = spawn('sh', ['-c', command], {
        stdio: 'pipe',
        ...options
      });

      let stdout = '';
      let stderr = '';

      child.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      child.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      child.on('close', (code) => {
        resolve({
          code,
          stdout,
          stderr,
          success: code === 0
        });
      });

      child.on('error', (error) => {
        reject(error);
      });
    });
  }

  async checkPrerequisites() {
    this.log('Checking prerequisites...', 'info');

    const checks = [
      {
        name: 'Node.js version',
        command: 'node --version',
        validator: (output) => {
          const version = output.stdout.trim();
          const majorVersion = parseInt(version.replace('v', '').split('.')[0]);
          return majorVersion >= 18;
        }
      },
      {
        name: 'npm availability',
        command: 'npm --version',
        validator: (output) => output.success
      },
      {
        name: 'AWS CLI',
        command: 'aws --version',
        validator: (output) => output.success
      },
      {
        name: 'SAM CLI',
        command: 'sam --version',
        validator: (output) => output.success
      },
      {
        name: 'TypeScript compiler',
        command: 'npx tsc --version',
        validator: (output) => output.success
      }
    ];

    for (const check of checks) {
      try {
        const result = await this.runCommand(check.command);
        if (check.validator(result)) {
          this.log(`${check.name}: OK`, 'success');
        } else {
          this.log(`${check.name}: FAILED`, 'error');
          return false;
        }
      } catch (error) {
        this.log(`${check.name}: ERROR - ${error.message}`, 'error');
        return false;
      }
    }

    return true;
  }

  async setupTestEnvironment() {
    this.log('Setting up test environment...', 'info');

    // Set test environment variables
    process.env.NODE_ENV = 'test';
    process.env.AWS_REGION = process.env.AWS_REGION || 'us-east-1';
    process.env.BEDROCK_AGENT_ID = 'test-agent-id';
    process.env.BEDROCK_AGENT_ALIAS_ID = 'test-alias-id';
    process.env.CLAUDE_MODEL_ID = 'anthropic.claude-3-opus-20240229-v1:0';
    process.env.SESSION_TABLE_NAME = 'test-session-table';

    // Install dependencies if needed
    const orchestratorPath = path.join(process.cwd(), 'src/orchestrator');
    
    if (!fs.existsSync(path.join(orchestratorPath, 'node_modules'))) {
      this.log('Installing dependencies...', 'info');
      const installResult = await this.runCommand('npm install', { cwd: orchestratorPath });
      
      if (!installResult.success) {
        this.log('Failed to install dependencies', 'error');
        return false;
      }
    }

    this.log('Test environment ready', 'success');
    return true;
  }

  async runUnitTests() {
    this.log('Running unit tests...', 'info');
    
    const orchestratorPath = path.join(process.cwd(), 'src/orchestrator');
    const result = await this.runCommand('npm test -- --passWithNoTests --verbose', { 
      cwd: orchestratorPath 
    });

    if (result.success) {
      this.log('Unit tests passed', 'success');
      return true;
    } else {
      this.log('Unit tests failed', 'error');
      this.log(result.stderr, 'debug');
      return false;
    }
  }

  async runIntegrationTest(testFile, testName) {
    this.log(`Running ${testName}...`, 'info');
    
    const orchestratorPath = path.join(process.cwd(), 'src/orchestrator');
    const result = await this.runCommand(
      `npx jest ${testFile} --verbose --testTimeout=60000`, 
      { cwd: orchestratorPath }
    );

    const testResult = {
      name: testName,
      file: testFile,
      success: result.success,
      output: result.stdout,
      error: result.stderr,
      duration: 0 // Will be calculated
    };

    this.testResults.details.push(testResult);
    this.testResults.total++;

    if (result.success) {
      this.testResults.passed++;
      this.log(`${testName}: PASSED`, 'success');
    } else {
      this.testResults.failed++;
      this.log(`${testName}: FAILED`, 'error');
      this.log(result.stderr, 'debug');
    }

    return result.success;
  }

  async runAllIntegrationTests() {
    this.log('Running integration tests...', 'info');

    const integrationTests = [
      {
        file: '__tests__/integration/bitcoin-price-demo.test.ts',
        name: 'Bitcoin Price Demo Integration Test'
      },
      {
        file: '__tests__/integration/multiple-tool-generation.test.ts',
        name: 'Multiple Tool Generation Test'
      },
      {
        file: '__tests__/integration/deployment-validation.test.ts',
        name: 'Deployment Validation Test'
      }
    ];

    let allPassed = true;

    for (const test of integrationTests) {
      const passed = await this.runIntegrationTest(test.file, test.name);
      if (!passed) {
        allPassed = false;
      }
    }

    return allPassed;
  }

  async validateDeployment() {
    this.log('Validating deployment configuration...', 'info');

    const validations = [
      {
        name: 'SAM template validation',
        test: () => {
          const templatePath = path.join(process.cwd(), 'template.yaml');
          return fs.existsSync(templatePath);
        }
      },
      {
        name: 'Package.json validation',
        test: () => {
          const packagePath = path.join(process.cwd(), 'src/orchestrator/package.json');
          if (!fs.existsSync(packagePath)) return false;
          
          const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
          return packageJson.dependencies && packageJson.devDependencies;
        }
      },
      {
        name: 'TypeScript configuration',
        test: () => {
          const tsconfigPath = path.join(process.cwd(), 'src/orchestrator/tsconfig.json');
          return fs.existsSync(tsconfigPath);
        }
      },
      {
        name: 'Jest configuration',
        test: () => {
          const jestConfigPath = path.join(process.cwd(), 'src/orchestrator/jest.config.js');
          return fs.existsSync(jestConfigPath);
        }
      }
    ];

    let allValid = true;

    for (const validation of validations) {
      try {
        if (validation.test()) {
          this.log(`${validation.name}: OK`, 'success');
        } else {
          this.log(`${validation.name}: FAILED`, 'error');
          allValid = false;
        }
      } catch (error) {
        this.log(`${validation.name}: ERROR - ${error.message}`, 'error');
        allValid = false;
      }
    }

    return allValid;
  }

  async runBuildTest() {
    this.log('Testing build process...', 'info');
    
    const orchestratorPath = path.join(process.cwd(), 'src/orchestrator');
    
    // Clean previous build
    await this.runCommand('rm -rf dist', { cwd: orchestratorPath });
    
    // Run build
    const buildResult = await this.runCommand('npm run build', { cwd: orchestratorPath });
    
    if (buildResult.success) {
      // Check if dist directory was created
      const distPath = path.join(orchestratorPath, 'dist');
      if (fs.existsSync(distPath)) {
        this.log('Build test: PASSED', 'success');
        return true;
      } else {
        this.log('Build test: FAILED - No dist directory created', 'error');
        return false;
      }
    } else {
      this.log('Build test: FAILED', 'error');
      this.log(buildResult.stderr, 'debug');
      return false;
    }
  }

  async runSamValidation() {
    this.log('Validating SAM template...', 'info');
    
    const result = await this.runCommand('sam validate --template template.yaml');
    
    if (result.success) {
      this.log('SAM validation: PASSED', 'success');
      return true;
    } else {
      this.log('SAM validation: FAILED', 'error');
      this.log(result.stderr, 'debug');
      return false;
    }
  }

  generateReport() {
    const endTime = Date.now();
    const duration = (endTime - this.startTime) / 1000;

    console.log('\n' + '='.repeat(60));
    console.log('🎯 INTEGRATION TEST REPORT');
    console.log('='.repeat(60));
    console.log(`📊 Total Tests: ${this.testResults.total}`);
    console.log(`✅ Passed: ${this.testResults.passed}`);
    console.log(`❌ Failed: ${this.testResults.failed}`);
    console.log(`⏱️  Duration: ${duration.toFixed(2)}s`);
    console.log(`📈 Success Rate: ${((this.testResults.passed / this.testResults.total) * 100).toFixed(1)}%`);
    console.log('='.repeat(60));

    if (this.testResults.details.length > 0) {
      console.log('\n📋 Test Details:');
      this.testResults.details.forEach((test, index) => {
        const status = test.success ? '✅' : '❌';
        console.log(`${index + 1}. ${status} ${test.name}`);
        if (!test.success && test.error) {
          console.log(`   Error: ${test.error.split('\n')[0]}`);
        }
      });
    }

    console.log('\n' + '='.repeat(60));
    
    return this.testResults.failed === 0;
  }

  async run() {
    this.log('Starting Morpheus Integration Test Suite', 'info');
    
    try {
      // Check prerequisites
      if (!(await this.checkPrerequisites())) {
        this.log('Prerequisites check failed', 'error');
        return false;
      }

      // Setup test environment
      if (!(await this.setupTestEnvironment())) {
        this.log('Test environment setup failed', 'error');
        return false;
      }

      // Validate deployment configuration
      if (!(await this.validateDeployment())) {
        this.log('Deployment validation failed', 'error');
        return false;
      }

      // Test build process
      if (!(await this.runBuildTest())) {
        this.log('Build test failed', 'error');
        return false;
      }

      // Validate SAM template
      if (!(await this.runSamValidation())) {
        this.log('SAM validation failed', 'error');
        return false;
      }

      // Run unit tests first
      if (!(await this.runUnitTests())) {
        this.log('Unit tests failed', 'warning');
        // Continue with integration tests even if unit tests fail
      }

      // Run integration tests
      const integrationSuccess = await this.runAllIntegrationTests();

      // Generate and display report
      const overallSuccess = this.generateReport();

      if (overallSuccess) {
        this.log('All integration tests completed successfully! 🎉', 'success');
      } else {
        this.log('Some integration tests failed. Please review the report above.', 'error');
      }

      return overallSuccess;

    } catch (error) {
      this.log(`Integration test suite failed: ${error.message}`, 'error');
      return false;
    }
  }
}

// Main execution
async function main() {
  const runner = new IntegrationTestRunner();
  const success = await runner.run();
  process.exit(success ? 0 : 1);
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { IntegrationTestRunner };