# Bedrock Agent Setup Guide

This guide walks you through setting up an AWS Bedrock Agent for use with Morpheus Meta-Agent system.

## Prerequisites

Before setting up the Bedrock agent, ensure you have:

1. **AWS Account** with appropriate permissions
2. **AWS CLI** configured with credentials
3. **Bedrock Model Access** - You need access to Claude 3 Opus model
4. **IAM Permissions** for Bedrock agent creation and management

## Required AWS Permissions

Your AWS user/role needs the following permissions:

```json
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Effect": "Allow",
            "Action": [
                "bedrock:*",
                "iam:CreateRole",
                "iam:AttachRolePolicy",
                "iam:PassRole",
                "iam:GetRole",
                "iam:CreateServiceLinkedRole"
            ],
            "Resource": "*"
        }
    ]
}
```

## Step 1: Enable Bedrock Model Access

1. **Navigate to AWS Bedrock Console**
   - Go to [AWS Bedrock Console](https://console.aws.amazon.com/bedrock/)
   - Select your preferred region (e.g., `us-east-1`)

2. **Request Model Access**
   - Click on "Model access" in the left sidebar
   - Find "Claude 3 Opus" by Anthropic
   - Click "Request model access" if not already enabled
   - Wait for approval (usually immediate for Claude models)

3. **Verify Access**
   - Ensure the status shows "Access granted" for Claude 3 Opus
   - Note the model ID: `anthropic.claude-3-opus-20240229-v1:0`

## Step 2: Create IAM Service Role for Bedrock Agent

Create an IAM role that the Bedrock agent will use:

```bash
# Create the trust policy file
cat > bedrock-agent-trust-policy.json << EOF
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Effect": "Allow",
            "Principal": {
                "Service": "bedrock.amazonaws.com"
            },
            "Action": "sts:AssumeRole"
        }
    ]
}
EOF

# Create the IAM role
aws iam create-role \
    --role-name MorpheusBedrockAgentRole \
    --assume-role-policy-document file://bedrock-agent-trust-policy.json

# Attach the required policy
aws iam attach-role-policy \
    --role-name MorpheusBedrockAgentRole \
    --policy-arn arn:aws:iam::aws:policy/AmazonBedrockFullAccess
```

## Step 3: Create the Bedrock Agent

### Option A: Using AWS CLI

```bash
# Get your account ID
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

# Create the agent
aws bedrock-agent create-agent \
    --agent-name "Morpheus" \
    --description "Meta-agent that creates its own tools" \
    --foundation-model "anthropic.claude-3-opus-20240229-v1:0" \
    --instruction "You are Morpheus, a meta-agent capable of creating new tools when needed. When you encounter a task you cannot complete with existing tools, respond with a JSON object: {\"error\": \"TOOL_NOT_FOUND\", \"task_description\": \"detailed description of what tool is needed\"}. Be specific about the functionality required." \
    --agent-resource-role-arn "arn:aws:iam::${ACCOUNT_ID}:role/MorpheusBedrockAgentRole" \
    --idle-session-ttl-in-seconds 3600
```

### Option B: Using AWS Console

1. **Navigate to Bedrock Agents**
   - Go to AWS Bedrock Console
   - Click "Agents" in the left sidebar
   - Click "Create Agent"

2. **Configure Agent Details**
   - **Agent name**: `Morpheus`
   - **Description**: `Meta-agent that creates its own tools`
   - **User input**: Enable
   - **Agent resource role**: Select `MorpheusBedrockAgentRole`

3. **Configure Foundation Model**
   - **Model**: Select `Claude 3 Opus`
   - **Instructions**: 
   ```
   You are Morpheus, a meta-agent capable of creating new tools when needed. 
   
   When you encounter a task you cannot complete with existing tools, respond with a JSON object:
   {"error": "TOOL_NOT_FOUND", "task_description": "detailed description of what tool is needed"}
   
   Be specific about the functionality required, including:
   - What the tool should do
   - What inputs it needs
   - What outputs it should provide
   - Any external APIs or services it might need to call
   
   For tasks you can complete, respond normally with helpful information.
   ```

4. **Advanced Settings**
   - **Session timeout**: 60 minutes
   - **Max turns**: 25
   - **Memory**: Enabled (recommended)

## Step 4: Create Agent Alias

After creating the agent, you need to create an alias:

### Using AWS CLI:
```bash
# Get the agent ID from the previous step
AGENT_ID="<your-agent-id>"

# Create an alias
aws bedrock-agent create-agent-alias \
    --agent-id $AGENT_ID \
    --agent-alias-name "DRAFT" \
    --description "Draft version of Morpheus agent"
```

### Using AWS Console:
1. Navigate to your created agent
2. Click "Create alias"
3. **Alias name**: `DRAFT`
4. **Description**: `Draft version of Morpheus agent`
5. Click "Create alias"

## Step 5: Test the Agent

Test your agent to ensure it's working:

```bash
# Test the agent
aws bedrock-agent-runtime invoke-agent \
    --agent-id "<your-agent-id>" \
    --agent-alias-id "<your-alias-id>" \
    --session-id "test-session-$(date +%s)" \
    --input-text "Hello, can you help me get the current Bitcoin price?" \
    --output-file response.json

# Check the response
cat response.json
```

Expected response should be a JSON object with `"error": "TOOL_NOT_FOUND"` since no tools are configured yet.

## Step 6: Configure Morpheus Deployment

Update your deployment configuration with the agent details:

1. **Edit samconfig.toml**:
   ```toml
   parameter_overrides = [
       "Environment=dev",
       "LogLevel=DEBUG",
       "BedrockAgentId=YOUR_ACTUAL_AGENT_ID",
       "BedrockAgentAliasId=YOUR_ACTUAL_ALIAS_ID"
   ]
   ```

2. **Or set environment variables**:
   ```bash
   export BEDROCK_AGENT_ID="your-agent-id"
   export BEDROCK_AGENT_ALIAS_ID="your-alias-id"
   ```

## Step 7: Deploy Morpheus

Now you can deploy Morpheus using the deployment script:

```bash
# Make the script executable (Linux/Mac)
chmod +x scripts/deploy.sh

# Run deployment
./scripts/deploy.sh dev
```

Or on Windows:
```powershell
.\scripts\deploy.ps1 -Environment dev
```

## Step 8: Verify Integration

After deployment, test the complete system:

1. **Get the API endpoint** from the deployment output
2. **Test with a simple request**:
   ```bash
   curl -X POST "https://your-api-gateway-url/morpheus" \
        -H "Content-Type: application/json" \
        -d '{"prompt": "What is the current Bitcoin price?"}'
   ```

3. **Expected behavior**:
   - First call should trigger "The Forge" workflow
   - Morpheus will create a Bitcoin price tool
   - Subsequent calls will use the created tool

## Troubleshooting

### Common Issues

1. **"Access Denied" errors**
   - Verify IAM permissions
   - Check that the service role has correct policies attached

2. **"Model not found" errors**
   - Ensure Claude 3 Opus access is granted in Bedrock console
   - Verify the model ID is correct

3. **Agent creation fails**
   - Check that the service role exists and is assumable by bedrock.amazonaws.com
   - Verify you're in a supported region

4. **Timeout issues**
   - Increase the session timeout in agent configuration
   - Check CloudWatch logs for detailed error messages

### Useful Commands

```bash
# List all agents
aws bedrock-agent list-agents

# Get agent details
aws bedrock-agent get-agent --agent-id <agent-id>

# List agent aliases
aws bedrock-agent list-agent-aliases --agent-id <agent-id>

# Check agent action groups (after tools are created)
aws bedrock-agent list-agent-action-groups --agent-id <agent-id>
```

### Monitoring and Logs

- **CloudWatch Logs**: Check `/aws/lambda/morpheus-orchestrator` log group
- **Bedrock Metrics**: Monitor in CloudWatch under Bedrock service
- **API Gateway Logs**: Enable logging for API Gateway to debug request issues

## Security Considerations

1. **Least Privilege**: The agent role should have minimal required permissions
2. **Network Security**: Consider VPC deployment for production
3. **Input Validation**: Morpheus validates all generated code before deployment
4. **Resource Limits**: Configure appropriate limits to prevent abuse
5. **Monitoring**: Set up CloudWatch alarms for unusual activity

## Next Steps

Once your Bedrock agent is set up and Morpheus is deployed:

1. **Test various scenarios** to see tool creation in action
2. **Monitor the generated tools** in Lambda console
3. **Review CloudWatch logs** for system behavior
4. **Scale up** by deploying to staging/production environments

For production deployments, consider:
- Using dedicated VPCs
- Implementing additional security controls
- Setting up comprehensive monitoring and alerting
- Configuring backup and disaster recovery procedures