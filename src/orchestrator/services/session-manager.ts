import {
  PutCommand,
  GetCommand,
  UpdateCommand,
  DeleteCommand,
  PutCommandInput,
  GetCommandInput,
  UpdateCommandInput,
  DeleteCommandInput
} from '@aws-sdk/lib-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

import { AWSClientFactory } from '../clients/aws-clients';
import { SessionState, ForgeContext, MorpheusError } from '../models/interfaces';
import { EnvironmentConfig } from '../config/environment';

/**
 * SessionManager handles all DynamoDB operations for session state management
 * Provides methods for tracking Forge workflow progress and session completion
 */
export class SessionManager {
  private dynamoClient: DynamoDBDocumentClient;
  private tableName: string;
  private ttlHours: number = 24; // Sessions expire after 24 hours

  constructor() {
    const clientFactory = AWSClientFactory.getInstance();
    this.dynamoClient = clientFactory.getDynamoDBDocumentClient();
    this.tableName = EnvironmentConfig.getInstance().getConfig().stateTableName;
  }

  /**
   * Save a new session with the original user prompt
   * @param sessionId Unique session identifier
   * @param originalPrompt The user's original request
   * @returns Promise<void>
   */
  async saveSession(sessionId: string, originalPrompt: string): Promise<void> {
    try {
      const now = Date.now();
      const ttl = Math.floor(now / 1000) + (this.ttlHours * 3600); // TTL in seconds

      const sessionState: SessionState = {
        SessionId: sessionId,
        OriginalPrompt: originalPrompt,
        Status: 'PENDING',
        CreatedAt: now,
        TTL: ttl
      };

      const params: PutCommandInput = {
        TableName: this.tableName,
        Item: sessionState,
        ConditionExpression: 'attribute_not_exists(SessionId)', // Prevent overwriting existing sessions
      };

      await this.dynamoClient.send(new PutCommand(params));
      
      console.log(`💾 Session saved: ${sessionId}`);
    } catch (error) {
      const morpheusError: MorpheusError = {
        name: 'SessionSaveError',
        message: `Failed to save session ${sessionId}: ${error instanceof Error ? error.message : 'Unknown error'}`,
        code: 'SESSION_SAVE_FAILED',
        statusCode: 500,
        context: { sessionId, originalPrompt }
      };
      
      console.error('❌ Session save failed:', morpheusError);
      throw morpheusError;
    }
  }

  /**
   * Retrieve session state by session ID
   * @param sessionId Unique session identifier
   * @returns Promise<SessionState | null>
   */
  async getSession(sessionId: string): Promise<SessionState | null> {
    try {
      const params: GetCommandInput = {
        TableName: this.tableName,
        Key: {
          SessionId: sessionId
        }
      };

      const result = await this.dynamoClient.send(new GetCommand(params));
      
      if (!result.Item) {
        console.log(`🔍 Session not found: ${sessionId}`);
        return null;
      }

      const session = result.Item as SessionState;
      console.log(`📖 Session retrieved: ${sessionId}, Status: ${session.Status}`);
      
      return session;
    } catch (error) {
      const morpheusError: MorpheusError = {
        name: 'SessionRetrievalError',
        message: `Failed to retrieve session ${sessionId}: ${error instanceof Error ? error.message : 'Unknown error'}`,
        code: 'SESSION_RETRIEVAL_FAILED',
        statusCode: 500,
        context: { sessionId }
      };
      
      console.error('❌ Session retrieval failed:', morpheusError);
      throw morpheusError;
    }
  }

  /**
   * Update session status to indicate Forge workflow has started
   * @param sessionId Unique session identifier
   * @returns Promise<void>
   */
  async startForgeWorkflow(sessionId: string): Promise<void> {
    try {
      const params: UpdateCommandInput = {
        TableName: this.tableName,
        Key: {
          SessionId: sessionId
        },
        UpdateExpression: 'SET #status = :status, ForgeSteps = :forgeSteps',
        ExpressionAttributeNames: {
          '#status': 'Status'
        },
        ExpressionAttributeValues: {
          ':status': 'FORGE_IN_PROGRESS',
          ':forgeSteps': {
            codeGenerated: false,
            toolDeployed: false,
            agentIntegrated: false
          }
        },
        ConditionExpression: 'attribute_exists(SessionId)' // Ensure session exists
      };

      await this.dynamoClient.send(new UpdateCommand(params));
      
      console.log(`🔥 Forge workflow started for session: ${sessionId}`);
    } catch (error) {
      const morpheusError: MorpheusError = {
        name: 'ForgeStartError',
        message: `Failed to start Forge workflow for session ${sessionId}: ${error instanceof Error ? error.message : 'Unknown error'}`,
        code: 'FORGE_START_FAILED',
        statusCode: 500,
        context: { sessionId }
      };
      
      console.error('❌ Forge workflow start failed:', morpheusError);
      throw morpheusError;
    }
  }

  /**
   * Update Forge workflow progress for a specific step
   * @param sessionId Unique session identifier
   * @param step The step that was completed ('codeGenerated' | 'toolDeployed' | 'agentIntegrated')
   * @returns Promise<void>
   */
  async updateForgeProgress(sessionId: string, step: keyof NonNullable<SessionState['ForgeSteps']>): Promise<void> {
    try {
      const params: UpdateCommandInput = {
        TableName: this.tableName,
        Key: {
          SessionId: sessionId
        },
        UpdateExpression: `SET ForgeSteps.#step = :completed`,
        ExpressionAttributeNames: {
          '#step': step,
          '#status': 'Status'
        },
        ExpressionAttributeValues: {
          ':completed': true,
          ':forgeStatus': 'FORGE_IN_PROGRESS'
        },
        ConditionExpression: 'attribute_exists(SessionId) AND #status = :forgeStatus'
      };

      await this.dynamoClient.send(new UpdateCommand(params));
      
      console.log(`✅ Forge step completed for session ${sessionId}: ${step}`);
    } catch (error) {
      const morpheusError: MorpheusError = {
        name: 'ForgeProgressError',
        message: `Failed to update Forge progress for session ${sessionId}, step ${step}: ${error instanceof Error ? error.message : 'Unknown error'}`,
        code: 'FORGE_PROGRESS_FAILED',
        statusCode: 500,
        context: { sessionId, step }
      };
      
      console.error('❌ Forge progress update failed:', morpheusError);
      throw morpheusError;
    }
  }

  /**
   * Mark session as completed
   * @param sessionId Unique session identifier
   * @returns Promise<void>
   */
  async markCompleted(sessionId: string): Promise<void> {
    try {
      const params: UpdateCommandInput = {
        TableName: this.tableName,
        Key: {
          SessionId: sessionId
        },
        UpdateExpression: 'SET #status = :status',
        ExpressionAttributeNames: {
          '#status': 'Status'
        },
        ExpressionAttributeValues: {
          ':status': 'COMPLETED'
        },
        ConditionExpression: 'attribute_exists(SessionId)' // Ensure session exists
      };

      await this.dynamoClient.send(new UpdateCommand(params));
      
      console.log(`🎉 Session completed: ${sessionId}`);
    } catch (error) {
      const morpheusError: MorpheusError = {
        name: 'SessionCompletionError',
        message: `Failed to mark session ${sessionId} as completed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        code: 'SESSION_COMPLETION_FAILED',
        statusCode: 500,
        context: { sessionId }
      };
      
      console.error('❌ Session completion failed:', morpheusError);
      throw morpheusError;
    }
  }

  /**
   * Check if all Forge steps are completed for a session
   * @param sessionId Unique session identifier
   * @returns Promise<boolean>
   */
  async isForgeWorkflowComplete(sessionId: string): Promise<boolean> {
    try {
      const session = await this.getSession(sessionId);
      
      if (!session || !session.ForgeSteps) {
        return false;
      }

      const { codeGenerated, toolDeployed, agentIntegrated } = session.ForgeSteps;
      const isComplete = codeGenerated && toolDeployed && agentIntegrated;
      
      console.log(`🔍 Forge workflow complete check for ${sessionId}: ${isComplete}`);
      return isComplete;
    } catch (error) {
      console.error(`❌ Failed to check Forge workflow completion for ${sessionId}:`, error);
      return false;
    }
  }

  /**
   * Create ForgeContext from session state for workflow operations
   * @param sessionId Unique session identifier
   * @param taskDescription Description of the task that triggered the Forge workflow
   * @returns Promise<ForgeContext>
   */
  async createForgeContext(sessionId: string, taskDescription: string): Promise<ForgeContext> {
    try {
      const session = await this.getSession(sessionId);
      
      if (!session) {
        throw new Error(`Session ${sessionId} not found`);
      }

      const forgeContext: ForgeContext = {
        sessionId,
        taskDescription,
        originalPrompt: session.OriginalPrompt,
        steps: session.ForgeSteps || {
          codeGenerated: false,
          toolDeployed: false,
          agentIntegrated: false
        }
      };

      console.log(`🔧 Forge context created for session: ${sessionId}`);
      return forgeContext;
    } catch (error) {
      const morpheusError: MorpheusError = {
        name: 'ForgeContextError',
        message: `Failed to create Forge context for session ${sessionId}: ${error instanceof Error ? error.message : 'Unknown error'}`,
        code: 'FORGE_CONTEXT_FAILED',
        statusCode: 500,
        context: { sessionId, taskDescription }
      };
      
      console.error('❌ Forge context creation failed:', morpheusError);
      throw morpheusError;
    }
  }

  /**
   * Delete a session (useful for cleanup or testing)
   * @param sessionId Unique session identifier
   * @returns Promise<void>
   */
  async deleteSession(sessionId: string): Promise<void> {
    try {
      const params: DeleteCommandInput = {
        TableName: this.tableName,
        Key: {
          SessionId: sessionId
        }
      };

      await this.dynamoClient.send(new DeleteCommand(params));
      
      console.log(`🗑️ Session deleted: ${sessionId}`);
    } catch (error) {
      const morpheusError: MorpheusError = {
        name: 'SessionDeletionError',
        message: `Failed to delete session ${sessionId}: ${error instanceof Error ? error.message : 'Unknown error'}`,
        code: 'SESSION_DELETION_FAILED',
        statusCode: 500,
        context: { sessionId }
      };
      
      console.error('❌ Session deletion failed:', morpheusError);
      throw morpheusError;
    }
  }

  /**
   * Get the table name being used (useful for testing)
   * @returns string
   */
  getTableName(): string {
    return this.tableName;
  }
}