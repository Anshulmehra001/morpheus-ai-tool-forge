import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

import { EnvironmentConfig } from "../../config/environment";

const getErrorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const isCommandAvailable = (command: string): boolean => {
  const lookup = process.platform === "win32" ? `where ${command}` : `which ${command}`;
  try {
    execSync(lookup, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

const repoRoot = path.resolve(__dirname, "../../../..");

describe("Deployment Validation - System Configuration Tests", () => {
  describe("SAM Template Validation", () => {
    it("should have valid SAM template syntax when SAM CLI is available", () => {
  const templatePath = path.join(repoRoot, "template.yaml");
      expect(fs.existsSync(templatePath)).toBe(true);

      if (!isCommandAvailable("sam")) {
        console.warn("Skipping SAM template validation because SAM CLI is not installed in the test environment.");
        return;
      }

      try {
        const result = execSync("sam validate --template template.yaml", {
          encoding: "utf8",
          cwd: repoRoot
        });

        expect(result).toContain("Valid");
      } catch (error) {
        throw new Error(`SAM template validation failed: ${getErrorMessage(error)}`);
      }
    });

    it("should contain all required resources", () => {
  const templatePath = path.join(repoRoot, "template.yaml");
      const templateContent = fs.readFileSync(templatePath, "utf8");

      expect(templateContent).toContain("MorpheusOrchestratorFunction");
      expect(templateContent).toContain("SessionStateTable");
      expect(templateContent).toContain("MorpheusApi");
      expect(templateContent).toContain("OrchestratorExecutionRole");
    });

    it("should have proper IAM permissions configured", () => {
  const templatePath = path.join(repoRoot, "template.yaml");
      const templateContent = fs.readFileSync(templatePath, "utf8");

      expect(templateContent).toContain("bedrock:InvokeAgent");
      expect(templateContent).toContain("bedrock:InvokeModel");
      expect(templateContent).toContain("lambda:CreateFunction");
      expect(templateContent).toContain("iam:CreateRole");
      expect(templateContent).toContain("dynamodb:GetItem");
    });
  });

  describe("Build and Package Validation", () => {
    it("should build TypeScript code successfully", () => {
      if (!isCommandAvailable("npm")) {
        console.warn("Skipping build validation because npm is not available in the test environment.");
        return;
      }

      try {
        const result = execSync("npm run build", {
          encoding: "utf8",
          cwd: path.join(repoRoot, "src/orchestrator")
        });

        expect(result).not.toContain("error");
        const distPath = path.join(repoRoot, "src/orchestrator/dist");
        expect(fs.existsSync(distPath)).toBe(true);
      } catch (error) {
        throw new Error(`Build failed: ${getErrorMessage(error)}`);
      }
    });

    it("should pass all unit tests", () => {
      if (!isCommandAvailable("npm")) {
        console.warn("Skipping unit test validation because npm is not available in the test environment.");
        return;
      }

      try {
        const result = execSync("npm test -- --passWithNoTests", {
          encoding: "utf8",
          cwd: path.join(repoRoot, "src/orchestrator")
        });

        expect(result).toContain("Test Suites:");
        expect(result).not.toContain("FAIL");
      } catch (error) {
        throw new Error(`Unit tests failed: ${getErrorMessage(error)}`);
      }
    });

    it("should create deployment package when SAM CLI is available", () => {
      if (!isCommandAvailable("sam")) {
        console.warn("Skipping SAM build because SAM CLI is not installed in the test environment.");
        return;
      }

      try {
        const result = execSync("sam build --template template.yaml", {
          encoding: "utf8",
          cwd: repoRoot
        });

        expect(result).toContain("Build Succeeded");
        const samBuildPath = path.join(repoRoot, ".aws-sam");
        expect(fs.existsSync(samBuildPath)).toBe(true);
      } catch (error) {
        throw new Error(`SAM build failed: ${getErrorMessage(error)}`);
      }
    });
  });

  describe("Environment Configuration Validation", () => {
    afterEach(() => {
      jest.resetModules();
    });

    it("should validate required environment variables", () => {
      const originalEnv = { ...process.env };
      process.env = {
        ...originalEnv,
        STATE_TABLE_NAME: "test-morpheus-state",
        BEDROCK_AGENT_ID: "AGENT12345A",
        BEDROCK_AGENT_ALIAS_ID: "ALIAS12345A",
        BEDROCK_MODEL_ID_FOR_CODEGEN: "anthropic.claude-3-opus-20240229-v1:0",
        AWS_REGION: "us-east-1"
      } as NodeJS.ProcessEnv;

      (EnvironmentConfig as unknown as { instance?: EnvironmentConfig }).instance = undefined;

      expect(() => EnvironmentConfig.getInstance().getConfig()).not.toThrow();

      process.env = originalEnv as NodeJS.ProcessEnv;
      (EnvironmentConfig as unknown as { instance?: EnvironmentConfig }).instance = undefined;
    });

    it("should handle missing environment variables gracefully", () => {
      const originalEnv = { ...process.env };
      const { BEDROCK_AGENT_ID, BEDROCK_AGENT_ALIAS_ID, STATE_TABLE_NAME, BEDROCK_MODEL_ID_FOR_CODEGEN, AWS_REGION, ...rest } = originalEnv;
      process.env = rest as NodeJS.ProcessEnv;

      (EnvironmentConfig as unknown as { instance?: EnvironmentConfig }).instance = undefined;
      expect(() => EnvironmentConfig.getInstance()).toThrow();

      process.env = originalEnv as NodeJS.ProcessEnv;
      (EnvironmentConfig as unknown as { instance?: EnvironmentConfig }).instance = undefined;
    });
  });

  describe("Deployment Script Validation", () => {
    it("should have executable deployment scripts", () => {
      const deployScriptPath = path.join(repoRoot, "scripts/deploy.sh");
      const deployPsScriptPath = path.join(repoRoot, "scripts/deploy.ps1");

      expect(fs.existsSync(deployScriptPath)).toBe(true);
      expect(fs.existsSync(deployPsScriptPath)).toBe(true);

      if (process.platform !== "win32" && fs.existsSync(deployScriptPath)) {
        const stats = fs.statSync(deployScriptPath);
        expect(stats.mode & parseInt("111", 8)).toBeGreaterThan(0);
      }
    });

    it("should validate deployment configuration", () => {
      const configPath = path.join(repoRoot, "samconfig.toml");
      expect(fs.existsSync(configPath)).toBe(true);

      const configContent = fs.readFileSync(configPath, "utf8");
      expect(configContent).toContain("[default.deploy.parameters]");
      expect(configContent).toContain("stack_name");
      expect(configContent).toContain("region");
    });

    it("should validate configuration validation script when bash is available", () => {
      const validateScriptPath = path.join(repoRoot, "scripts/validate-config.sh");
      expect(fs.existsSync(validateScriptPath)).toBe(true);

      if (process.platform === "win32" && !isCommandAvailable("bash")) {
        console.warn("Skipping configuration validation script execution because bash is not available on Windows.");
        return;
      }

        try {
          execSync(`bash ${validateScriptPath}`, {
            stdio: "inherit",
            cwd: repoRoot
          });
        } catch (error) {
          throw new Error(`Configuration validation script failed: ${getErrorMessage(error)}`);
        }
    });
  });

  describe("Infrastructure Dependency Validation", () => {
    it("should validate AWS SDK dependencies", () => {
  const packageJsonPath = path.join(repoRoot, "src/orchestrator/package.json");
      const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));

      const requiredDependencies = [
        "@aws-sdk/client-bedrock",
        "@aws-sdk/client-bedrock-agent",
        "@aws-sdk/client-bedrock-agent-runtime",
        "@aws-sdk/client-bedrock-runtime",
        "@aws-sdk/client-lambda",
        "@aws-sdk/client-iam",
        "@aws-sdk/client-dynamodb",
        "@aws-sdk/lib-dynamodb"
      ];

      requiredDependencies.forEach(dep => {
        expect(packageJson.dependencies).toHaveProperty(dep);
      });
    });

    it("should validate development dependencies", () => {
  const packageJsonPath = path.join(repoRoot, "src/orchestrator/package.json");
      const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));

      const requiredDevDependencies = [
        "@types/aws-lambda",
        "@types/jest",
        "jest",
        "ts-jest",
        "typescript",
        "aws-sdk-client-mock"
      ];

      requiredDevDependencies.forEach(dep => {
        expect(packageJson.devDependencies).toHaveProperty(dep);
      });
    });

    it("should validate Node.js version compatibility", () => {
  const packageJsonPath = path.join(repoRoot, "src/orchestrator/package.json");
      const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));

      expect(packageJson.engines).toHaveProperty("node");
      expect(packageJson.engines.node).toContain("20");
    });
  });

  describe("Security Configuration Validation", () => {
    it("should validate IAM role configuration", () => {
  const templatePath = path.join(repoRoot, "template.yaml");
      const templateContent = fs.readFileSync(templatePath, "utf8");

      expect(templateContent).toContain("AssumeRolePolicyDocument");
      expect(templateContent).toContain("lambda.amazonaws.com");
      expect(templateContent).not.toContain('"*"');
      expect(templateContent).not.toContain('Action: "*"');
    });

    it("should validate resource naming conventions", () => {
  const templatePath = path.join(repoRoot, "template.yaml");
      const templateContent = fs.readFileSync(templatePath, "utf8");

      expect(templateContent).toMatch(/MorpheusOrchestratorFunction/);
      expect(templateContent).toMatch(/SessionStateTable/);
      expect(templateContent).toMatch(/OrchestratorExecutionRole/);
    });

    it("should validate environment variable security", () => {
  const templatePath = path.join(repoRoot, "template.yaml");
      const templateContent = fs.readFileSync(templatePath, "utf8");

      // Check for hardcoded sensitive values (but allow YAML property names like KeyType, KeySchema)
      expect(templateContent).not.toMatch(/password\s*:\s*['"][^'"]+['"]/i);
      expect(templateContent).not.toMatch(/secret\s*:\s*['"][^'"]+['"]/i);
      expect(templateContent).not.toMatch(/api[_-]?key\s*:\s*['"][^'"]+['"]/i);
    });
  });

  describe("Documentation Validation", () => {
    it("should have comprehensive README", () => {
  const readmePath = path.join(repoRoot, "README.md");
      expect(fs.existsSync(readmePath)).toBe(true);

      const readmeContent = fs.readFileSync(readmePath, "utf8");
      expect(readmeContent).toContain("Morpheus");
      expect(readmeContent).toContain("deployment");
      // README uses "Prerequisites" and "Setup Instructions" instead of "installation"
      expect(readmeContent.toLowerCase()).toMatch(/prerequisite|setup|install/i);
    });

    it("should have deployment documentation", () => {
  const deploymentDocPath = path.join(repoRoot, "DEPLOYMENT.md");
      expect(fs.existsSync(deploymentDocPath)).toBe(true);

      const deploymentContent = fs.readFileSync(deploymentDocPath, "utf8");
      expect(deploymentContent).toContain("Prerequisites");
      expect(deploymentContent).toContain("sam deploy");
    });

    it("should have Bedrock setup documentation", () => {
  const bedrockDocPath = path.join(repoRoot, "BEDROCK_SETUP.md");
      expect(fs.existsSync(bedrockDocPath)).toBe(true);

      const bedrockContent = fs.readFileSync(bedrockDocPath, "utf8");
      expect(bedrockContent).toContain("Bedrock");
      expect(bedrockContent).toContain("agent");
    });
  });

  describe("Performance and Scalability Validation", () => {
    it("should validate Lambda function configuration", () => {
  const templatePath = path.join(repoRoot, "template.yaml");
      const templateContent = fs.readFileSync(templatePath, "utf8");

      expect(templateContent).toMatch(/MemorySize:\s*\d+/);
      expect(templateContent).toMatch(/Timeout:\s*\d+/);
      expect(templateContent).toContain("nodejs20.x");
    });

    it("should validate DynamoDB table configuration", () => {
  const templatePath = path.join(repoRoot, "template.yaml");
      const templateContent = fs.readFileSync(templatePath, "utf8");

      expect(templateContent).toContain("BillingMode");
      expect(templateContent).toContain("AttributeDefinitions");
      expect(templateContent).toContain("KeySchema");
    });

    it("should validate API Gateway configuration", () => {
  const templatePath = path.join(repoRoot, "template.yaml");
      const templateContent = fs.readFileSync(templatePath, "utf8");

      // SAM template uses implicit API through Events section, not explicit AWS::Serverless::Api
      expect(templateContent).toContain("Type: Api");
      expect(templateContent).toContain("Path:");
      expect(templateContent).toContain("Method:");
    });
  });
});
