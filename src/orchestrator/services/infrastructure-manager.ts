import { 
  LambdaClient, 
  CreateFunctionCommand, 
  CreateFunctionCommandInput,
  GetFunctionCommand,
  UpdateFunctionCodeCommand,
  Runtime
} from '@aws-sdk/client-lambda';
import { 
  IAMClient, 
  CreateRoleCommand, 
  AttachRolePolicyCommand, 
  GetRoleCommand,
  CreateRoleCommandInput
} from '@aws-sdk/client-iam';
import archiver from 'archiver';
import { Readable } from 'stream';
import { DeploymentResult, MorpheusError } from '../models/interfaces';
import { ErrorHandler } from '../utils/error-handler';
import { LambdaLayerManager } from './lambda-layer-manager';

export class InfrastructureManager {
  private lambdaClient: LambdaClient;
  private iamClient: IAMClient;
  private layerManager: LambdaLayerManager;

  constructor(
    lambdaClient: LambdaClient,
    iamClient: IAMClient
  ) {
    this.lambdaClient = lambdaClient;
    this.iamClient = iamClient;
    this.layerManager = new LambdaLayerManager();
  }

  /**
   * Creates an IAM execution role for Lambda functions with necessary permissions
   */
  async createExecutionRole(functionName: string): Promise<string> {
    const roleName = `morpheus-${functionName}-execution-role`;
    
    try {
      // Check if role already exists
      try {
        const existingRole = await this.iamClient.send(
          new GetRoleCommand({ RoleName: roleName })
        );
        return existingRole.Role!.Arn!;
      } catch (error: any) {
        if (error.name !== 'NoSuchEntityException') {
          throw error;
        }
        // Role doesn't exist, continue to create it
      }

      // Trust policy for Lambda service
      const trustPolicy = {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: {
              Service: 'lambda.amazonaws.com'
            },
            Action: 'sts:AssumeRole'
          }
        ]
      };

      const createRoleParams: CreateRoleCommandInput = {
        RoleName: roleName,
        AssumeRolePolicyDocument: JSON.stringify(trustPolicy),
        Description: `Execution role for Morpheus generated Lambda function: ${functionName}`,
        Tags: [
          {
            Key: 'MorpheusGenerated',
            Value: 'true'
          },
          {
            Key: 'FunctionName',
            Value: functionName
          }
        ]
      };

      const createRoleResult = await this.iamClient.send(
        new CreateRoleCommand(createRoleParams)
      );

      const roleArn = createRoleResult.Role!.Arn!;

      // Attach basic Lambda execution policy
      await this.iamClient.send(
        new AttachRolePolicyCommand({
          RoleName: roleName,
          PolicyArn: 'arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole'
        })
      );

      // Wait a moment for role propagation
      await this.waitForRoleAvailability(roleArn);

      return roleArn;
    } catch (error) {
      const morpheusError: MorpheusError = {
        name: 'IAMRoleCreationError',
        message: `Failed to create IAM role for function ${functionName}: ${error}`,
        code: 'IAM_ROLE_CREATION_FAILED',
        statusCode: 500,
        context: { functionName, roleName }
      };
      
      ErrorHandler.handleError(morpheusError);
      throw morpheusError;
    }
  }

  /**
   * Packages Lambda code and dependencies into a deployment-ready zip file
   * Optimized to exclude dependencies covered by Lambda layers
   */
  async packageLambdaCode(code: string, dependencies: string[]): Promise<Buffer> {
    try {
      // Get optimal layers and remaining dependencies
      const optimalLayers = await this.layerManager.getOptimalLayers(dependencies);
      const layerArns = this.layerManager.getLayerArns(optimalLayers.layers);
      const remainingDependencies = optimalLayers.remainingDependencies;
      
      console.log(`📦 Packaging Lambda with ${remainingDependencies.length} dependencies (${dependencies.length - remainingDependencies.length} covered by ${layerArns.length} layers)`);
      
      return new Promise((resolve, reject) => {
        const archive = archiver('zip', {
          zlib: { level: 9 } // Maximum compression
        });

        const chunks: Buffer[] = [];
        
        archive.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });

        archive.on('end', () => {
          const buffer = Buffer.concat(chunks);
          console.log(`📦 Lambda package created: ${buffer.length} bytes`);
          resolve(buffer);
        });

        archive.on('error', (error: Error) => {
          reject(error);
        });

        // Add the main Lambda function code
        archive.append(code, { name: 'index.js' });

        // Create package.json with only remaining dependencies (not covered by layers)
        const packageJson = {
          name: 'morpheus-generated-tool',
          version: '1.0.0',
          main: 'index.js',
          dependencies: this.createDependencyObject(remainingDependencies),
          morpheus: {
            originalDependencies: dependencies,
            layerDependencies: dependencies.filter(dep => !remainingDependencies.includes(dep)),
            layers: layerArns
          }
        };

        archive.append(JSON.stringify(packageJson, null, 2), { name: 'package.json' });

        // Add a README for the generated tool
        const readme = `# Morpheus Generated Lambda Tool

This Lambda function was automatically generated by the Morpheus Meta-Agent system.

## Dependencies
- Total dependencies: ${dependencies.length}
- Packaged dependencies: ${remainingDependencies.length}
- Layer dependencies: ${dependencies.length - remainingDependencies.length}

## Lambda Layers Used
${layerArns.map(arn => `- ${arn}`).join('\n')}

## Generated at
${new Date().toISOString()}
`;

        archive.append(readme, { name: 'README.md' });

        // Finalize the archive
        archive.finalize();
      });
    } catch (error) {
      const morpheusError: MorpheusError = {
        name: 'LambdaPackagingError',
        message: `Failed to package Lambda code: ${error}`,
        code: 'LAMBDA_PACKAGING_FAILED',
        statusCode: 500,
        context: { dependencies }
      };
      
      ErrorHandler.handleError(morpheusError);
      throw morpheusError;
    }
  }

  /**
   * Deploys a Lambda function with the provided code and configuration
   */
  async deployLambda(
    code: Buffer, 
    roleArn: string, 
    functionName: string,
    description?: string,
    dependencies: string[] = []
  ): Promise<string> {
    try {
      // Check if function already exists
      let functionExists = false;
      try {
        await this.lambdaClient.send(
          new GetFunctionCommand({ FunctionName: functionName })
        );
        functionExists = true;
      } catch (error: any) {
        if (error.name !== 'ResourceNotFoundException') {
          throw error;
        }
      }

      if (functionExists) {
        // Update existing function
        const updateResult = await this.lambdaClient.send(
          new UpdateFunctionCodeCommand({
            FunctionName: functionName,
            ZipFile: code
          })
        );
        return updateResult.FunctionArn!;
      } else {
        // Get appropriate layers for dependencies
        const layerArns = await this.layerManager.getLayersForDependencies(dependencies);
        
        // Create new function
        const createFunctionParams: CreateFunctionCommandInput = {
          FunctionName: functionName,
          Runtime: Runtime.nodejs20x,
          Role: roleArn,
          Handler: 'index.handler',
          Code: {
            ZipFile: code
          },
          Description: description || `Morpheus generated Lambda function: ${functionName}`,
          Timeout: 30,
          MemorySize: 256,
          Layers: layerArns.length > 0 ? layerArns : undefined,
          Environment: {
            Variables: {
              MORPHEUS_GENERATED: 'true',
              MORPHEUS_LAYERS: layerArns.join(',')
            }
          },
          Tags: {
            MorpheusGenerated: 'true',
            CreatedBy: 'morpheus-meta-agent',
            LayerCount: layerArns.length.toString()
          }
        };

        const createResult = await this.lambdaClient.send(
          new CreateFunctionCommand(createFunctionParams)
        );

        return createResult.FunctionArn!;
      }
    } catch (error) {
      const morpheusError: MorpheusError = {
        name: 'LambdaDeploymentError',
        message: `Failed to deploy Lambda function ${functionName}: ${error}`,
        code: 'LAMBDA_DEPLOYMENT_FAILED',
        statusCode: 500,
        context: { functionName, roleArn }
      };
      
      ErrorHandler.handleError(morpheusError);
      throw morpheusError;
    }
  }

  /**
   * Complete deployment workflow: create role, package code, and deploy Lambda
   */
  async deployNewTool(
    code: string,
    dependencies: string[],
    toolName: string,
    description?: string
  ): Promise<DeploymentResult> {
    const functionName = `morpheus-tool-${toolName.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
    
    try {
      // Step 1: Create IAM execution role
      const roleArn = await this.createExecutionRole(functionName);

      // Step 2: Package the Lambda code
      const packagedCode = await this.packageLambdaCode(code, dependencies);

      // Step 3: Deploy the Lambda function with layer support
      const lambdaArn = await this.deployLambda(packagedCode, roleArn, functionName, description, dependencies);

      return {
        lambdaArn,
        roleArn,
        functionName
      };
    } catch (error) {
      // Cleanup any partially created resources
      await this.cleanupPartialDeployment(functionName);
      throw error;
    }
  }

  /**
   * Waits for IAM role to be available for use
   */
  private async waitForRoleAvailability(roleArn: string): Promise<void> {
    // AWS IAM role propagation can take a few seconds
    // In tests, we'll mock this to be faster
    const waitTime = process.env.NODE_ENV === 'test' ? 100 : 10000;
    await new Promise(resolve => setTimeout(resolve, waitTime));
  }

  /**
   * Creates a dependency object from an array of package names
   */
  private createDependencyObject(dependencies: string[]): Record<string, string> {
    const depObject: Record<string, string> = {};
    
    dependencies.forEach(dep => {
      // Use latest version for simplicity - in production, you might want to specify versions
      depObject[dep] = 'latest';
    });

    return depObject;
  }

  /**
   * Cleans up partially created resources in case of deployment failure
   */
  private async cleanupPartialDeployment(functionName: string): Promise<void> {
    try {
      // Note: In a production system, you might want to implement more sophisticated cleanup
      // For now, we'll log the cleanup requirement
      console.warn(`Cleanup required for partial deployment: ${functionName}`);
      
      // TODO: Implement cleanup logic for:
      // - Partially created Lambda functions
      // - Orphaned IAM roles
      // - Unused resources
    } catch (error) {
      console.error('Error during cleanup:', error);
    }
  }
}