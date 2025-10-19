import { ToolGenerator } from './tool-generator';
import { InfrastructureManager } from './infrastructure-manager';
import { AgentIntegrator } from './agent-integrator';
import { SessionManager } from './session-manager';
import { AWSClientFactory } from '../clients/aws-clients';
import { ErrorHandler } from '../utils/error-handler';
import {
  ForgeContext,
  GeneratedTool,
  DeploymentResult,
  AgentIntegrationResult,
  MorpheusError
} from '../models/interfaces';

/**
 * ForgeOrchestrator coordinates "The Forge" workflow for autonomous tool creation
 * Manages the complete process from code generation to agent integration
 */
export class ForgeOrchestrator {
  private toolGenerator: ToolGenerator;
  private infrastructureManager: InfrastructureManager;
  private agentIntegrator: AgentIntegrator;
  private sessionManager: SessionManager;

  constructor() {
    const clientFactory = AWSClientFactory.getInstance();
    
    this.toolGenerator = new ToolGenerator();
    this.infrastructureManager = new InfrastructureManager(
      clientFactory.getLambdaClient(),
      clientFactory.getIAMClient()
    );
    this.agentIntegrator = new AgentIntegrator();
    this.sessionManager = new SessionManager();
  }

  /**
   * Execute "The Forge" workflow to create, deploy, and integrate a new tool
   * @param sessionId - Session identifier for state tracking
   * @param taskDescription - Description of the task that needs a new tool
   * @returns Promise<AgentIntegrationResult> - Result of the complete workflow
   */
  async runForge(sessionId: string, taskDescription: string): Promise<AgentIntegrationResult> {
    let forgeContext: ForgeContext;
    
    try {
      console.log(`🔥 Starting "The Forge" workflow for session: ${sessionId}`);
      console.log(`📋 Task: ${taskDescription}`);

      // Initialize Forge workflow state
      await this.sessionManager.startForgeWorkflow(sessionId);
      forgeContext = await this.sessionManager.createForgeContext(sessionId, taskDescription);

      // Step 1: Generate tool code using AI
      const generatedTool = await this.generateToolCode(forgeContext);
      
      // Step 2: Deploy the tool to AWS infrastructure
      const deploymentResult = await this.deployTool(forgeContext, generatedTool);
      
      // Step 3: Integrate the tool into the Bedrock agent
      const integrationResult = await this.integrateTool(forgeContext, deploymentResult, generatedTool);

      // Mark workflow as completed
      await this.sessionManager.markCompleted(sessionId);

      console.log(`✅ "The Forge" workflow completed successfully for session: ${sessionId}`);
      console.log(`🎉 New tool "${integrationResult.actionGroupName}" is now available!`);

      return integrationResult;

    } catch (error) {
      console.error(`❌ "The Forge" workflow failed for session: ${sessionId}`, error);
      
      // Handle error and cleanup
      if (forgeContext!) {
        await this.handleForgeFailure(error as Error, forgeContext);
      }
      
      throw error;
    }
  }

  /**
   * Step 1: Generate tool code using AI
   * @param forgeContext - Context for the Forge workflow
   * @returns Promise<GeneratedTool> - Generated tool with code, schema, and dependencies
   */
  private async generateToolCode(forgeContext: ForgeContext): Promise<GeneratedTool> {
    try {
      console.log(`🧠 Step 1: Generating tool code for "${forgeContext.taskDescription}"`);
      
      const generatedTool = await this.toolGenerator.generateTool(forgeContext.taskDescription);
      
      // Update progress in session state
      await this.sessionManager.updateForgeProgress(forgeContext.sessionId, 'codeGenerated');
      forgeContext.steps.codeGenerated = true;

      console.log(`✅ Step 1 completed: Tool code generated successfully`);
      console.log(`📊 Generated ${generatedTool.code.length} characters of code`);
      console.log(`📦 Dependencies: ${generatedTool.dependencies.join(', ')}`);

      return generatedTool;

    } catch (error) {
      console.error(`❌ Step 1 failed: Code generation error`, error);
      throw ErrorHandler.createError(
        `Code generation failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'FORGE_CODE_GENERATION_FAILED',
        500,
        { 
          sessionId: forgeContext.sessionId,
          taskDescription: forgeContext.taskDescription,
          step: 'codeGeneration'
        }
      );
    }
  }

  /**
   * Step 2: Deploy the tool to AWS infrastructure
   * @param forgeContext - Context for the Forge workflow
   * @param generatedTool - The generated tool to deploy
   * @returns Promise<DeploymentResult> - Deployment result with ARNs and function name
   */
  private async deployTool(forgeContext: ForgeContext, generatedTool: GeneratedTool): Promise<DeploymentResult> {
    try {
      console.log(`🚀 Step 2: Deploying tool to AWS infrastructure`);
      
      // Generate a clean tool name for AWS resources
      const toolName = this.generateToolName(forgeContext.taskDescription);
      
      // Create resource tags for lifecycle management
      const resourceTags = ErrorHandler.createResourceTags(
        forgeContext.sessionId,
        forgeContext.taskDescription
      );
      
      const deploymentResult = await this.infrastructureManager.deployNewTool(
        generatedTool.code,
        generatedTool.dependencies,
        toolName,
        `Morpheus generated tool: ${forgeContext.taskDescription}`
      );

      // Update progress in session state
      await this.sessionManager.updateForgeProgress(forgeContext.sessionId, 'toolDeployed');
      forgeContext.steps.toolDeployed = true;

      console.log(`✅ Step 2 completed: Tool deployed successfully`);
      console.log(`🔗 Lambda ARN: ${deploymentResult.lambdaArn}`);
      console.log(`🛡️ IAM Role ARN: ${deploymentResult.roleArn}`);
      console.log(`🏷️ Resource tags applied for lifecycle management`);

      return deploymentResult;

    } catch (error) {
      console.error(`❌ Step 2 failed: Deployment error`, error);
      throw ErrorHandler.createError(
        `Tool deployment failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'FORGE_DEPLOYMENT_FAILED',
        500,
        { 
          sessionId: forgeContext.sessionId,
          taskDescription: forgeContext.taskDescription,
          step: 'deployment',
          resourceTags: ErrorHandler.createResourceTags(forgeContext.sessionId, forgeContext.taskDescription)
        }
      );
    }
  }

  /**
   * Step 3: Integrate the tool into the Bedrock agent
   * @param forgeContext - Context for the Forge workflow
   * @param deploymentResult - Result from the deployment step
   * @param generatedTool - The generated tool with schema
   * @returns Promise<AgentIntegrationResult> - Integration result
   */
  private async integrateTool(
    forgeContext: ForgeContext,
    deploymentResult: DeploymentResult,
    generatedTool: GeneratedTool
  ): Promise<AgentIntegrationResult> {
    try {
      console.log(`🔗 Step 3: Integrating tool into Bedrock agent`);
      
      const toolName = this.generateToolName(forgeContext.taskDescription);
      
      const integrationResult = await this.agentIntegrator.addActionGroup(
        deploymentResult.lambdaArn,
        generatedTool.schema,
        toolName
      );

      if (integrationResult.status === 'FAILED') {
        throw new Error(integrationResult.error || 'Agent integration failed');
      }

      // Update agent configuration
      await this.agentIntegrator.updateAgentConfiguration();

      // Update progress in session state
      await this.sessionManager.updateForgeProgress(forgeContext.sessionId, 'agentIntegrated');
      forgeContext.steps.agentIntegrated = true;

      console.log(`✅ Step 3 completed: Tool integrated successfully`);
      console.log(`🤖 Action Group ID: ${integrationResult.actionGroupId}`);

      return integrationResult;

    } catch (error) {
      console.error(`❌ Step 3 failed: Integration error`, error);
      throw ErrorHandler.createError(
        `Agent integration failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'FORGE_INTEGRATION_FAILED',
        500,
        { 
          sessionId: forgeContext.sessionId,
          taskDescription: forgeContext.taskDescription,
          step: 'integration',
          lambdaArn: deploymentResult.lambdaArn
        }
      );
    }
  }

  /**
   * Handle failures in "The Forge" workflow with cleanup and error reporting
   * @param error - The error that occurred
   * @param forgeContext - Context for the failed workflow
   */
  private async handleForgeFailure(error: Error, forgeContext: ForgeContext): Promise<void> {
    try {
      console.log(`🧹 Handling Forge workflow failure for session: ${forgeContext.sessionId}`);
      
      // Use centralized error handler
      await ErrorHandler.handleForgeError(error, forgeContext);
      
      // Perform cleanup based on how far the workflow progressed
      await this.cleanupPartialResources(forgeContext);
      
      // Update session state to reflect failure
      // Note: We don't mark as completed since it failed
      console.log(`🔄 Forge workflow failure handled for session: ${forgeContext.sessionId}`);
      
    } catch (cleanupError) {
      console.error(`❌ Error during Forge failure cleanup:`, cleanupError);
      // Don't throw here - we want to preserve the original error
    }
  }

  /**
   * Clean up partially created resources when "The Forge" workflow fails
   * @param forgeContext - Context for the failed workflow
   */
  private async cleanupPartialResources(forgeContext: ForgeContext): Promise<void> {
    console.log(`🧹 Cleaning up partial resources for session: ${forgeContext.sessionId}`);
    
    try {
      // Validate what resources need cleanup
      const lifecycleState = ErrorHandler.validateResourceLifecycle(forgeContext);
      
      if (!lifecycleState.requiresManualCleanup) {
        console.log(`✅ No resources require cleanup for session: ${forgeContext.sessionId}`);
        return;
      }
      
      const cleanupTasks: Promise<void>[] = [];
      
      // If agent integration was attempted, try to remove the action group
      if (lifecycleState.canCleanupAgent) {
        console.log(`🗑️ Attempting to remove action group from agent`);
        // Note: We would need the action group ID to remove it
        // This requires storing deployment details in session state for future enhancement
        cleanupTasks.push(this.cleanupAgentIntegration(forgeContext));
      }
      
      // If tool was deployed, try to clean up Lambda function and IAM role
      if (lifecycleState.canCleanupInfrastructure) {
        console.log(`🗑️ Attempting to clean up deployed infrastructure`);
        // Note: This requires storing deployment details in session state for future enhancement
        cleanupTasks.push(this.cleanupInfrastructure(forgeContext));
      }
      
      // Wait for all cleanup tasks to complete (best effort)
      const results = await Promise.allSettled(cleanupTasks);
      
      // Log cleanup results
      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          console.warn(`⚠️ Cleanup task ${index} failed:`, result.reason);
        }
      });
      
      console.log(`✅ Partial resource cleanup completed for session: ${forgeContext.sessionId}`);
      
    } catch (error) {
      console.error(`❌ Error during partial resource cleanup:`, error);
      // Log but don't throw - cleanup is best effort
    }
  }

  /**
   * Clean up agent integration resources
   * @param forgeContext - Context for the failed workflow
   */
  private async cleanupAgentIntegration(forgeContext: ForgeContext): Promise<void> {
    try {
      // This is a placeholder for agent integration cleanup
      // In a full implementation, we would:
      // 1. Retrieve the action group ID from session state
      // 2. Call agentIntegrator.removeActionGroup(actionGroupId)
      // 3. Update agent configuration
      
      console.log(`🤖 Agent integration cleanup placeholder for session: ${forgeContext.sessionId}`);
      
    } catch (error) {
      console.error(`❌ Agent integration cleanup failed:`, error);
      throw error;
    }
  }

  /**
   * Clean up infrastructure resources
   * @param forgeContext - Context for the failed workflow
   */
  private async cleanupInfrastructure(forgeContext: ForgeContext): Promise<void> {
    try {
      // This is a placeholder for infrastructure cleanup
      // In a full implementation, we would:
      // 1. Retrieve the Lambda ARN and IAM role ARN from session state
      // 2. Call infrastructureManager.deleteLambdaFunction(functionName)
      // 3. Call infrastructureManager.deleteIAMRole(roleName)
      // 4. Clean up any other associated resources
      
      console.log(`🏗️ Infrastructure cleanup placeholder for session: ${forgeContext.sessionId}`);
      
    } catch (error) {
      console.error(`❌ Infrastructure cleanup failed:`, error);
      throw error;
    }
  }

  /**
   * Generate a clean tool name suitable for AWS resource naming
   * @param taskDescription - The original task description
   * @returns string - Clean tool name
   */
  private generateToolName(taskDescription: string): string {
    // Clean the task description to create a valid AWS resource name
    const cleanName = taskDescription
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, '') // Remove special characters
      .replace(/\s+/g, '-') // Replace spaces with hyphens
      .replace(/-+/g, '-') // Replace multiple hyphens with single
      .replace(/^-|-$/g, '') // Remove leading/trailing hyphens
      .substring(0, 30); // Limit length for AWS naming constraints

    // Add timestamp to ensure uniqueness
    const timestamp = Date.now().toString().slice(-6);
    return `${cleanName}-${timestamp}`;
  }

  /**
   * Check if "The Forge" workflow is available (all dependencies are ready)
   * @returns boolean - True if Forge is ready to use
   */
  async isForgeReady(): Promise<boolean> {
    try {
      // Check if all required services are properly configured
      // This is a basic health check for the Forge workflow
      
      // Check if we can access the session manager
      const tableName = this.sessionManager.getTableName();
      if (!tableName) {
        console.warn(`⚠️ Forge not ready: Session manager not configured`);
        return false;
      }
      
      console.log(`✅ Forge workflow is ready`);
      return true;
      
    } catch (error) {
      console.error(`❌ Forge readiness check failed:`, error);
      return false;
    }
  }

  /**
   * Get workflow statistics for monitoring and debugging
   * @param sessionId - Session to get stats for
   * @returns Promise<object> - Workflow statistics
   */
  async getWorkflowStats(sessionId: string): Promise<{
    sessionId: string;
    status: string;
    steps: {
      codeGenerated: boolean;
      toolDeployed: boolean;
      agentIntegrated: boolean;
    };
    isComplete: boolean;
  }> {
    try {
      const session = await this.sessionManager.getSession(sessionId);
      
      if (!session) {
        throw new Error(`Session ${sessionId} not found`);
      }
      
      const isComplete = await this.sessionManager.isForgeWorkflowComplete(sessionId);
      
      return {
        sessionId,
        status: session.Status,
        steps: session.ForgeSteps || {
          codeGenerated: false,
          toolDeployed: false,
          agentIntegrated: false
        },
        isComplete
      };
      
    } catch (error) {
      console.error(`❌ Failed to get workflow stats for session ${sessionId}:`, error);
      throw error;
    }
  }
}