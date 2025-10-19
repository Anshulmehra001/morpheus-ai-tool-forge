# Morpheus Meta-Agent Deployment Guide

This guide provides comprehensive instructions for deploying Morpheus Meta-Agent across different environments.

## Quick Start

For a quick deployment to development environment:

```bash
# Clone and navigate to the project
cd morpheus-meta-agent

# Run the deployment script
chmod +x scripts/deploy.sh
./scripts/deploy.sh dev
```

## Prerequisites

### Required Software

1. **AWS CLI v2** - [Installation Guide](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html)
2. **SAM CLI** - [Installation Guide](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html)
3. **Node.js 20.x** - [Download](https://nodejs.org/)
4. **npm** (comes with Node.js)

### AWS Account Setup

1. **AWS Account** with appropriate permissions
2. **AWS CLI configured** with credentials (`aws configure`)
3. **Bedrock Model Access** - Enable Claude 3 Opus in AWS Bedrock console
4. **IAM Permissions** - See [Required Permissions](#required-permissions)

### Required Permissions

Your AWS user/role needs these permissions:

```json
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Effect": "Allow",
            "Action": [
                "cloudformation:*",
                "s3:*",
                "lambda:*",
                "iam:*",
                "apigateway:*",
                "dynamodb:*",
                "bedrock:*",
                "logs:*"
            ],
            "Resource": "*"
        }
    ]
}
```

## Environment Configuration

Morpheus supports three deployment environments:

### Development Environment
- **Purpose**: Local development and testing
- **Features**: Debug logging, guided deployment, relaxed security
- **Stack Name**: `morpheus-meta-agent`

### Staging Environment
- **Purpose**: Pre-production testing
- **Features**: Production-like setup with monitoring
- **Stack Name**: `morpheus-meta-agent-staging`

### Production Environment
- **Purpose**: Live production deployment
- **Features**: Optimized performance, enhanced security, monitoring
- **Stack Name**: `morpheus-meta-agent-prod`

## Deployment Methods

### Method 1: Automated Deployment Script (Recommended)

#### Linux/macOS
```bash
# Make script executable
chmod +x scripts/deploy.sh

# Deploy to development
./scripts/deploy.sh dev

# Deploy to staging
./scripts/deploy.sh staging

# Deploy to production
./scripts/deploy.sh prod
```

#### Windows PowerShell
```powershell
# Deploy to development
.\scripts\deploy.ps1 -Environment dev

# Deploy to staging
.\scripts\deploy.ps1 -Environment staging

# Deploy to production
.\scripts\deploy.ps1 -Environment prod
```

### Method 2: Manual SAM Deployment

#### Step 1: Install Dependencies
```bash
cd src/orchestrator
npm install
cd ../..
```

#### Step 2: Build Application
```bash
sam build
```

#### Step 3: Deploy
```bash
# Development (guided)
sam deploy --config-env default --guided

# Staging
sam deploy --config-env staging

# Production
sam deploy --config-env production
```

## Configuration Parameters

### Required Parameters

Before deployment, configure these parameters in `samconfig.toml`:

```toml
parameter_overrides = [
    "Environment=dev",
    "BedrockAgentId=YOUR_ACTUAL_AGENT_ID",
    "BedrockAgentAliasId=YOUR_ACTUAL_ALIAS_ID"
]
```

### All Available Parameters

| Parameter | Description | Default | Required |
|-----------|-------------|---------|----------|
| `Environment` | Deployment environment | `dev` | Yes |
| `BedrockAgentId` | AWS Bedrock Agent ID | `YOUR_AGENT_ID` | Yes |
| `BedrockAgentAliasId` | Bedrock Agent Alias ID | `YOUR_AGENT_ALIAS_ID` | Yes |
| `BedrockModelId` | Model for code generation | `anthropic.claude-3-opus-20240229-v1:0` | No |
| `LogLevel` | Application log level | `INFO` | No |
| `GeneratedToolsPrefix` | Prefix for generated functions | `morpheus-tool` | No |
| `MaxConcurrentForgeOperations` | Max concurrent tool creation | `5` | No |

### Environment-Specific Configurations

#### Development
```toml
[default.deploy.parameters]
parameter_overrides = [
    "Environment=dev",
    "LogLevel=DEBUG",
    "BedrockAgentId=YOUR_DEV_AGENT_ID",
    "BedrockAgentAliasId=YOUR_DEV_AGENT_ALIAS_ID"
]
```

#### Staging
```toml
[staging.deploy.parameters]
parameter_overrides = [
    "Environment=staging",
    "LogLevel=INFO",
    "BedrockAgentId=YOUR_STAGING_AGENT_ID",
    "BedrockAgentAliasId=YOUR_STAGING_AGENT_ALIAS_ID",
    "MaxConcurrentForgeOperations=3"
]
```

#### Production
```toml
[production.deploy.parameters]
parameter_overrides = [
    "Environment=prod",
    "LogLevel=WARN",
    "BedrockAgentId=YOUR_PROD_AGENT_ID",
    "BedrockAgentAliasId=YOUR_PROD_AGENT_ALIAS_ID",
    "MaxConcurrentForgeOperations=10"
]
```

## Bedrock Agent Setup

**IMPORTANT**: You must create and configure a Bedrock agent before deployment.

See [BEDROCK_SETUP.md](BEDROCK_SETUP.md) for detailed instructions.

### Quick Bedrock Setup

1. **Enable Model Access**
   - Go to AWS Bedrock Console
   - Enable Claude 3 Opus model access

2. **Create IAM Role**
   ```bash
   aws iam create-role --role-name MorpheusBedrockAgentRole \
       --assume-role-policy-document file://bedrock-agent-trust-policy.json
   ```

3. **Create Agent**
   ```bash
   aws bedrock-agent create-agent \
       --agent-name "Morpheus" \
       --foundation-model "anthropic.claude-3-opus-20240229-v1:0" \
       --instruction "You are Morpheus, a meta-agent..."
   ```

4. **Create Alias**
   ```bash
   aws bedrock-agent create-agent-alias \
       --agent-id $AGENT_ID \
       --agent-alias-name "DRAFT"
   ```

## Post-Deployment Validation

After deployment, validate your setup:

```bash
# Make validation script executable
chmod +x scripts/validate-deployment.sh

# Validate deployment
./scripts/validate-deployment.sh dev
```

### Manual Validation

1. **Check Stack Status**
   ```bash
   aws cloudformation describe-stacks --stack-name morpheus-meta-agent
   ```

2. **Test API Endpoint**
   ```bash
   curl -X POST "https://your-api-url/morpheus" \
        -H "Content-Type: application/json" \
        -d '{"prompt": "What is 2 + 2?"}'
   ```

3. **Check CloudWatch Logs**
   ```bash
   aws logs describe-log-groups --log-group-name-prefix "/aws/lambda/morpheus"
   ```

## Monitoring and Observability

### CloudWatch Dashboards

The deployment creates CloudWatch log groups for monitoring:

- `/aws/lambda/morpheus-orchestrator-*` - Main orchestrator logs
- `/aws/lambda/morpheus-tool-*` - Generated tool logs

### Key Metrics to Monitor

1. **Lambda Invocations** - Monitor orchestrator and generated tool usage
2. **DynamoDB Operations** - Track state management performance
3. **Bedrock API Calls** - Monitor agent interactions and code generation
4. **Error Rates** - Track failures in tool creation and deployment

### Setting Up Alarms

```bash
# Create alarm for Lambda errors
aws cloudwatch put-metric-alarm \
    --alarm-name "Morpheus-Lambda-Errors" \
    --alarm-description "Monitor Lambda function errors" \
    --metric-name Errors \
    --namespace AWS/Lambda \
    --statistic Sum \
    --period 300 \
    --threshold 5 \
    --comparison-operator GreaterThanThreshold
```

## Troubleshooting

### Common Issues

#### 1. Deployment Fails with IAM Permissions Error
```
Error: User is not authorized to perform: iam:CreateRole
```
**Solution**: Ensure your AWS user has the required IAM permissions listed above.

#### 2. Bedrock Agent Not Found
```
Error: Agent not found: YOUR_AGENT_ID
```
**Solution**: 
- Create the Bedrock agent first (see BEDROCK_SETUP.md)
- Update the agent ID in samconfig.toml

#### 3. Lambda Function Timeout
```
Error: Task timed out after 300.00 seconds
```
**Solution**: 
- Check CloudWatch logs for specific errors
- Verify Bedrock model access
- Ensure network connectivity

#### 4. DynamoDB Access Denied
```
Error: User is not authorized to perform: dynamodb:PutItem
```
**Solution**: The Lambda execution role should have DynamoDB permissions (automatically configured).

### Debug Steps

1. **Check CloudWatch Logs**
   ```bash
   aws logs tail /aws/lambda/morpheus-orchestrator-* --follow
   ```

2. **Validate Stack Resources**
   ```bash
   aws cloudformation list-stack-resources --stack-name morpheus-meta-agent
   ```

3. **Test Individual Components**
   ```bash
   # Test Lambda function directly
   aws lambda invoke --function-name morpheus-orchestrator-* \
       --payload '{"httpMethod":"POST","body":"{\"prompt\":\"test\"}"}' \
       response.json
   ```

### Getting Help

1. **Check CloudWatch Logs** for detailed error messages
2. **Review AWS CloudFormation Events** for deployment issues
3. **Validate Prerequisites** using the validation script
4. **Consult AWS Documentation** for service-specific issues

## Security Considerations

### Production Security Checklist

- [ ] **IAM Roles**: Use least-privilege principles
- [ ] **VPC**: Deploy Lambda functions in private subnets
- [ ] **Encryption**: Enable encryption at rest for DynamoDB
- [ ] **API Gateway**: Implement authentication and rate limiting
- [ ] **CloudTrail**: Enable logging for audit trails
- [ ] **Secrets**: Use AWS Secrets Manager for sensitive data
- [ ] **Network**: Implement proper security groups and NACLs

### Security Best Practices

1. **Resource Tagging**: Tag all resources for cost tracking and governance
2. **Monitoring**: Set up CloudWatch alarms for security events
3. **Access Control**: Implement proper API authentication
4. **Code Scanning**: Scan generated Lambda code for vulnerabilities
5. **Regular Updates**: Keep dependencies and runtime versions current

## Cost Optimization

### Cost Factors

1. **Lambda Invocations**: Pay per request and execution time
2. **DynamoDB**: Pay per read/write operations
3. **Bedrock API Calls**: Pay per model invocation
4. **CloudWatch Logs**: Pay for log storage and ingestion
5. **API Gateway**: Pay per API call

### Optimization Tips

1. **Right-size Lambda Memory**: Monitor and adjust based on usage
2. **DynamoDB On-Demand**: Use on-demand billing for variable workloads
3. **Log Retention**: Set appropriate CloudWatch log retention periods
4. **Resource Cleanup**: Implement lifecycle policies for generated tools
5. **Reserved Capacity**: Consider reserved capacity for predictable workloads

## Backup and Disaster Recovery

### Backup Strategy

1. **DynamoDB**: Enable point-in-time recovery
2. **Lambda Code**: Store in version control (Git)
3. **Configuration**: Backup SAM templates and parameters
4. **Generated Tools**: Implement automated backup of created functions

### Recovery Procedures

1. **Stack Recovery**: Redeploy from SAM templates
2. **Data Recovery**: Restore DynamoDB from backups
3. **Tool Recovery**: Regenerate tools from session history
4. **Configuration Recovery**: Restore from version control

## Scaling Considerations

### Horizontal Scaling

- **Lambda Concurrency**: Configure reserved concurrency for predictable performance
- **DynamoDB**: Use auto-scaling for read/write capacity
- **API Gateway**: Implement throttling and caching

### Vertical Scaling

- **Lambda Memory**: Increase for CPU-intensive operations
- **Timeout Values**: Adjust based on tool complexity
- **Batch Processing**: Implement for bulk operations

## Next Steps

After successful deployment:

1. **Test Tool Creation**: Try various prompts to trigger tool generation
2. **Monitor Performance**: Set up dashboards and alarms
3. **Scale Configuration**: Adjust parameters based on usage patterns
4. **Security Hardening**: Implement additional security measures
5. **Integration**: Connect with existing systems and workflows

For advanced configurations and customizations, see the individual service documentation and AWS best practices guides.