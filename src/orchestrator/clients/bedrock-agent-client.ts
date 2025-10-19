import {
  BedrockAgentRuntimeClient,
  InvokeAgentCommand,
  InvokeAgentCommandInput,
  InvokeAgentCommandOutput,
  ResponseStream
} from '@aws-sdk/client-bedrock-agent-runtime';

import { AWSClientFactory } from './aws-clients';
import { BedrockAgentResponse } from '../models/interfaces';
import { ErrorHandler } from '../utils/error-handler';

/**
 * Wrapper client for AWS Bedrock Agent Runtime operations
 * Handles agent invocation, streaming responses, and response parsing
 */
export class BedrockAgentClient {
  private client: BedrockAgentRuntimeClient;
  private agentId: string;
  private agentAliasId: string;

  constructor(
    agentId: string,
    agentAliasId: string,
    client?: BedrockAgentRuntimeClient
  ) {
    this.agentId = agentId;
    this.agentAliasId = agentAliasId;
    this.client = client || AWSClientFactory.getInstance().getBedrockAgentRuntimeClient();
  }

  /**
   * Invoke the Bedrock agent with a user prompt and session ID
   * Handles streaming responses and parses for TOOL_NOT_FOUND errors
   */
  async invokeAgent(
    prompt: string,
    sessionId: string,
    enableTrace: boolean = false
  ): Promise<BedrockAgentResponse> {
    try {
      console.log(`🤖 Invoking Bedrock agent for session: ${sessionId}`);
      console.log(`📝 Prompt: ${prompt.substring(0, 100)}${prompt.length > 100 ? '...' : ''}`);

      const input: InvokeAgentCommandInput = {
        agentId: this.agentId,
        agentAliasId: this.agentAliasId,
        sessionId: sessionId,
        inputText: prompt,
        enableTrace: enableTrace
      };

      const command = new InvokeAgentCommand(input);
      const response: InvokeAgentCommandOutput = await this.client.send(command);

      if (!response.completion) {
        throw new Error('No completion stream received from Bedrock agent');
      }

      // Process the streaming response
      const completion = await this.processStreamingResponse(response.completion as AsyncIterable<any>);
      
      // Parse the response to detect TOOL_NOT_FOUND errors
      const parsedResponse = this.parseAgentResponse(completion);
      
      console.log(`✅ Agent invocation completed for session: ${sessionId}`);
      return parsedResponse;

    } catch (error) {
      console.error(`❌ Error invoking Bedrock agent for session ${sessionId}:`, error);
      
      const morpheusError = ErrorHandler.createError(
        `Failed to invoke Bedrock agent: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'BEDROCK_AGENT_INVOCATION_FAILED',
        500,
        { sessionId, agentId: this.agentId, prompt: prompt.substring(0, 100) }
      );
      
      throw morpheusError;
    }
  }

  /**
   * Process the streaming response from Bedrock agent
   * Concatenates all chunks into a complete response
   */
  private async processStreamingResponse(stream: AsyncIterable<any>): Promise<string> {
    let completionText = '';
    
    try {
      for await (const event of stream) {
        if (event.chunk?.bytes) {
          // Decode the bytes to text
          const chunkText = new TextDecoder().decode(event.chunk.bytes);
          completionText += chunkText;
        }
        
        if (event.trace) {
          // Log trace information if available (useful for debugging)
          console.log('🔍 Trace event:', JSON.stringify(event.trace, null, 2));
        }
      }
      
      console.log(`📦 Received ${completionText.length} characters from agent`);
      return completionText;
      
    } catch (error) {
      console.error('❌ Error processing streaming response:', error);
      throw new Error(`Failed to process streaming response: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Parse agent response to detect TOOL_NOT_FOUND JSON responses
   * Returns structured response indicating success or tool creation needed
   */
  private parseAgentResponse(completion: string): BedrockAgentResponse {
    try {
      // First, try to parse as JSON to detect TOOL_NOT_FOUND responses
      const trimmedCompletion = completion.trim();
      
      // Check if the response looks like JSON
      if (trimmedCompletion.startsWith('{') && trimmedCompletion.endsWith('}')) {
        try {
          const jsonResponse = JSON.parse(trimmedCompletion);
          
          // Check for TOOL_NOT_FOUND error pattern
          if (jsonResponse.error === 'TOOL_NOT_FOUND' && jsonResponse.task_description) {
            console.log('🔧 TOOL_NOT_FOUND detected, triggering Forge workflow');
            return {
              error: {
                type: 'TOOL_NOT_FOUND',
                task_description: jsonResponse.task_description
              }
            };
          }
        } catch (parseError) {
          // If JSON parsing fails, treat as normal completion
          console.log('📝 Response is not valid JSON, treating as normal completion');
        }
      }
      
      // If not a TOOL_NOT_FOUND JSON response, return as normal completion
      return {
        completion: completion
      };
      
    } catch (error) {
      console.error('❌ Error parsing agent response:', error);
      
      // If parsing fails completely, return the raw completion
      return {
        completion: completion
      };
    }
  }

  /**
   * Validate that the agent configuration is correct
   * Useful for testing and debugging
   */
  async validateAgentConfiguration(): Promise<boolean> {
    try {
      // Try a simple test invocation
      const testSessionId = `test-${Date.now()}`;
      const testPrompt = 'Hello, can you help me?';
      
      await this.invokeAgent(testPrompt, testSessionId);
      return true;
      
    } catch (error) {
      console.error('❌ Agent configuration validation failed:', error);
      return false;
    }
  }

  /**
   * Get agent configuration details
   */
  getAgentInfo(): { agentId: string; agentAliasId: string } {
    return {
      agentId: this.agentId,
      agentAliasId: this.agentAliasId
    };
  }
}