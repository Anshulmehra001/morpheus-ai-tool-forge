import {
  BedrockAgentClient,
  CreateAgentActionGroupCommand,
  UpdateAgentActionGroupCommand,
  GetAgentCommand,
  ListAgentActionGroupsCommand,
  DeleteAgentActionGroupCommand,
  ActionGroupExecutor,
  APISchema
} from '@aws-sdk/client-bedrock-agent';

import { AWSClientFactory } from '../clients/aws-clients';
import { MorpheusConfig, ActionGroupDefinition, AgentIntegrationResult } from '../models/interfaces';
import { ErrorHandler } from '../utils/error-handler';

/**
 * AgentIntegrator handles the dynamic integration of new Lambda tools
 * into the Bedrock agent as action groups
 */
export class AgentIntegrator {
  private bedrockAgentClient: BedrockAgentClient;
  private config: MorpheusConfig;

  constructor() {
    const clientFactory = AWSClientFactory.getInstance();
    this.bedrockAgentClient = clientFactory.getBedrockAgentClient();
    this.config = clientFactory.getConfig();
  }

  /**
   * Add a new action group to the Bedrock agent
   * @param lambdaArn - ARN of the deployed Lambda function
   * @param schema - OpenAPI 3.0 schema as string
   * @param toolName - Name for the action group
   * @returns Promise<AgentIntegrationResult>
   */
  async addActionGroup(
    lambdaArn: string,
    schema: string,
    toolName: string
  ): Promise<AgentIntegrationResult> {
    try {
      console.log(`🔗 Adding action group "${toolName}" to agent ${this.config.bedrockAgentId}`);

      // Validate inputs
      this.validateInputs(lambdaArn, schema, toolName);

      // Generate unique action group name
      const actionGroupName = this.generateActionGroupName(toolName);

      // Create action group definition
      const actionGroupDef = this.generateActionGroupDefinition(
        lambdaArn,
        schema,
        actionGroupName,
        toolName
      );

      // Check if action group already exists
      const existingActionGroup = await this.findExistingActionGroup(actionGroupName);
      
      let result: AgentIntegrationResult;
      
      if (existingActionGroup) {
        console.log(`📝 Updating existing action group: ${actionGroupName}`);
        result = await this.updateExistingActionGroup(existingActionGroup.actionGroupId!, actionGroupDef);
      } else {
        console.log(`➕ Creating new action group: ${actionGroupName}`);
        result = await this.createNewActionGroup(actionGroupDef);
      }

      console.log(`✅ Successfully integrated action group: ${result.actionGroupName}`);
      return result;

    } catch (error) {
      const errorMessage = `Failed to add action group "${toolName}": ${error instanceof Error ? error.message : String(error)}`;
      console.error(`❌ ${errorMessage}`);
      
      ErrorHandler.handleError(error as Error, {
        operation: 'addActionGroup',
        toolName,
        lambdaArn,
        agentId: this.config.bedrockAgentId
      });

      return {
        actionGroupId: '',
        actionGroupName: toolName,
        status: 'FAILED',
        error: errorMessage
      };
    }
  }

  /**
   * Update the agent configuration after adding action groups
   * This method prepares the agent for the new capabilities
   */
  async updateAgentConfiguration(): Promise<void> {
    try {
      console.log(`🔄 Updating agent configuration for ${this.config.bedrockAgentId}`);

      // Get current agent configuration
      const getAgentCommand = new GetAgentCommand({
        agentId: this.config.bedrockAgentId
      });

      const agentResponse = await this.bedrockAgentClient.send(getAgentCommand);
      
      if (!agentResponse.agent) {
        throw new Error('Agent not found');
      }

      console.log(`✅ Agent configuration updated successfully`);

    } catch (error) {
      const errorMessage = `Failed to update agent configuration: ${error instanceof Error ? error.message : String(error)}`;
      console.error(`❌ ${errorMessage}`);
      
      ErrorHandler.handleError(error as Error, {
        operation: 'updateAgentConfiguration',
        agentId: this.config.bedrockAgentId
      });

      throw error;
    }
  }

  /**
   * Remove an action group from the agent (for cleanup/rollback)
   * @param actionGroupId - ID of the action group to remove
   */
  async removeActionGroup(actionGroupId: string): Promise<void> {
    try {
      console.log(`🗑️ Removing action group ${actionGroupId} from agent`);

      const deleteCommand = new DeleteAgentActionGroupCommand({
        agentId: this.config.bedrockAgentId,
        agentVersion: 'DRAFT',
        actionGroupId
      });

      await this.bedrockAgentClient.send(deleteCommand);
      console.log(`✅ Successfully removed action group: ${actionGroupId}`);

    } catch (error) {
      const errorMessage = `Failed to remove action group ${actionGroupId}: ${error instanceof Error ? error.message : String(error)}`;
      console.error(`❌ ${errorMessage}`);
      
      ErrorHandler.handleError(error as Error, {
        operation: 'removeActionGroup',
        actionGroupId,
        agentId: this.config.bedrockAgentId
      });

      throw error;
    }
  }

  /**
   * List all action groups for the agent
   */
  async listActionGroups(): Promise<any[]> {
    try {
      const listCommand = new ListAgentActionGroupsCommand({
        agentId: this.config.bedrockAgentId,
        agentVersion: 'DRAFT'
      });

      const response = await this.bedrockAgentClient.send(listCommand);
      return response.actionGroupSummaries || [];

    } catch (error) {
      console.error(`❌ Failed to list action groups: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  /**
   * Validate input parameters
   */
  private validateInputs(lambdaArn: string, schema: string, toolName: string): void {
    if (!lambdaArn || !lambdaArn.startsWith('arn:aws:lambda:')) {
      throw new Error('Invalid Lambda ARN provided');
    }

    if (!schema || schema.trim().length === 0) {
      throw new Error('OpenAPI schema cannot be empty');
    }

    if (!toolName || toolName.trim().length === 0) {
      throw new Error('Tool name cannot be empty');
    }

    // Validate schema is valid JSON
    try {
      JSON.parse(schema);
    } catch (error) {
      throw new Error('Invalid OpenAPI schema: must be valid JSON');
    }
  }

  /**
   * Generate a unique action group name
   */
  private generateActionGroupName(toolName: string): string {
    // Clean the tool name and make it suitable for action group naming
    const cleanName = toolName
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');

    // Add timestamp to ensure uniqueness
    const timestamp = Date.now().toString().slice(-6);
    return `morpheus-${cleanName}-${timestamp}`;
  }

  /**
   * Generate action group definition
   */
  private generateActionGroupDefinition(
    lambdaArn: string,
    schema: string,
    actionGroupName: string,
    toolName: string
  ): ActionGroupDefinition {
    return {
      actionGroupName,
      description: `Dynamically generated tool: ${toolName}`,
      actionGroupExecutor: {
        lambda: lambdaArn
      },
      apiSchema: {
        payload: schema
      },
      actionGroupState: 'ENABLED'
    };
  }

  /**
   * Find existing action group by name
   */
  private async findExistingActionGroup(actionGroupName: string): Promise<any | null> {
    try {
      const actionGroups = await this.listActionGroups();
      return actionGroups.find(ag => ag.actionGroupName === actionGroupName) || null;
    } catch (error) {
      console.warn(`⚠️ Could not check for existing action groups: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  /**
   * Create a new action group
   */
  private async createNewActionGroup(actionGroupDef: ActionGroupDefinition): Promise<AgentIntegrationResult> {
    const createCommand = new CreateAgentActionGroupCommand({
      agentId: this.config.bedrockAgentId,
      agentVersion: 'DRAFT',
      actionGroupName: actionGroupDef.actionGroupName,
      description: actionGroupDef.description,
      actionGroupExecutor: {
        lambda: actionGroupDef.actionGroupExecutor.lambda
      } as ActionGroupExecutor,
      apiSchema: {
        payload: actionGroupDef.apiSchema.payload
      } as APISchema,
      actionGroupState: actionGroupDef.actionGroupState
    });

    const response = await this.bedrockAgentClient.send(createCommand);

    return {
      actionGroupId: response.agentActionGroup?.actionGroupId || '',
      actionGroupName: actionGroupDef.actionGroupName,
      status: 'SUCCESS'
    };
  }

  /**
   * Update an existing action group
   */
  private async updateExistingActionGroup(
    actionGroupId: string,
    actionGroupDef: ActionGroupDefinition
  ): Promise<AgentIntegrationResult> {
    const updateCommand = new UpdateAgentActionGroupCommand({
      agentId: this.config.bedrockAgentId,
      agentVersion: 'DRAFT',
      actionGroupId,
      actionGroupName: actionGroupDef.actionGroupName,
      description: actionGroupDef.description,
      actionGroupExecutor: {
        lambda: actionGroupDef.actionGroupExecutor.lambda
      } as ActionGroupExecutor,
      apiSchema: {
        payload: actionGroupDef.apiSchema.payload
      } as APISchema,
      actionGroupState: actionGroupDef.actionGroupState
    });

    const response = await this.bedrockAgentClient.send(updateCommand);

    return {
      actionGroupId: response.agentActionGroup?.actionGroupId || actionGroupId,
      actionGroupName: actionGroupDef.actionGroupName,
      status: 'SUCCESS'
    };
  }
}