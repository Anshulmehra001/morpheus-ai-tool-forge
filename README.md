# Morpheus Meta-Agent

> The AI agent that builds its own tools

Morpheus is a revolutionary meta-agent system built on AWS Serverless Application Model (SAM) that can autonomously create its own tools when faced with tasks it cannot complete with existing capabilities. The system operates through two distinct workflows: a standard workflow for using existing tools, and "The Forge" workflow for dynamically creating, deploying, and integrating new Lambda-based tools when needed.

## 🚀 Core Innovation: "The Forge"

When Morpheus encounters a task it cannot handle, instead of failing, it:

1. **Recognizes** its limitation and triggers "The Forge" workflow
2. **Generates** TypeScript Lambda function code using Claude 3 Opus
3. **Deploys** the new tool to AWS Lambda with proper IAM roles
4. **Integrates** the tool into its Bedrock agent as a new Action Group
5. **Retries** the original task with its newly acquired capability

## 🏗️ Architecture

- **AWS Bedrock Agent**: Conversational AI interface with dynamic action groups
- **Morpheus Orchestrator Lambda**: Central state machine managing dual workflows
- **DynamoDB State Table**: Session and state management during tool creation
- **Generated Lambda Tools**: Dynamically created serverless functions
- **"The Forge" Workflow**: Autonomous tool creation and deployment pipeline

## 📋 Prerequisites

- **AWS CLI v2** - [Installation Guide](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html)
- **SAM CLI** - [Installation Guide](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html)
- **Node.js 20.x** or later - [Download](https://nodejs.org/)
- **AWS Account** with appropriate permissions
- **Bedrock Model Access** - Enable Claude 3 Opus in AWS Bedrock console

## 🚀 Quick Start

### Option 1: Automated Deployment (Recommended)

```bash
# Clone the repository
git clone <repository-url>
cd morpheus-meta-agent

# Validate configuration
chmod +x scripts/validate-config.sh
./scripts/validate-config.sh dev

# Deploy to development environment
chmod +x scripts/deploy.sh
./scripts/deploy.sh dev
```

### Option 2: Manual Setup

See [DEPLOYMENT.md](DEPLOYMENT.md) for comprehensive deployment instructions.

## 🛠️ Setup Instructions

### 1. Bedrock Agent Setup

**IMPORTANT**: You must create a Bedrock agent before deployment.

See [BEDROCK_SETUP.md](BEDROCK_SETUP.md) for detailed instructions, or follow these quick steps:

1. **Enable Model Access**
   - Go to AWS Bedrock Console
   - Enable Claude 3 Opus model access

2. **Create Bedrock Agent**
   ```bash
   # Create IAM role for the agent
   aws iam create-role --role-name MorpheusBedrockAgentRole \
       --assume-role-policy-document file://bedrock-agent-trust-policy.json
   
   # Create the agent
   aws bedrock-agent create-agent \
       --agent-name "Morpheus" \
       --foundation-model "anthropic.claude-3-opus-20240229-v1:0" \
       --instruction "You are Morpheus, a meta-agent capable of creating new tools..."
   ```

3. **Update Configuration**
   - Edit `samconfig.toml` with your agent ID and alias ID
   - Or use environment variables during deployment

### 2. Deploy Morpheus

#### Development Environment
```bash
# Validate configuration first
./scripts/validate-config.sh dev

# Deploy with guided setup
./scripts/deploy.sh dev
```

#### Production Environment
```bash
# Deploy to production
./scripts/deploy.sh prod
```

### 3. Validate Deployment

```bash
# Run post-deployment validation
chmod +x scripts/validate-deployment.sh
./scripts/validate-deployment.sh dev
```

### 4. Test the System

```bash
# Get API endpoint from deployment output, then test
curl -X POST "https://your-api-gateway-url/morpheus" \
  -H "Content-Type: application/json" \
  -d '{"prompt": "What is the current price of bitcoin?"}'
```

## 🎯 Demo: The "Wow Factor"

1. **Initial Request**: Ask Morpheus "What is the current price of bitcoin?"
2. **Tool Recognition**: Watch logs show TOOL_NOT_FOUND response
3. **The Forge Activation**: Observe real-time Lambda function creation in AWS Console
4. **Integration**: See the new action group appear in Bedrock Agent
5. **Success**: Receive the actual Bitcoin price in the response

## 📁 Project Structure

```
morpheus-meta-agent/
├── template.yaml              # SAM infrastructure template
├── src/orchestrator/          # Main orchestrator Lambda
│   ├── app.ts                # Main handler and workflow logic
│   ├── clients/              # AWS client configurations
│   ├── services/             # Business logic services
│   ├── models/               # Data models and interfaces
│   └── __tests__/            # Unit and integration tests
├── package.json              # Root project configuration
└── README.md                 # This file
```

## 🔧 Development

```bash
# Install dependencies
cd src/orchestrator
npm install

# Run tests
npm test

# Build TypeScript
npm run build

# Run linting
npm run lint
```

## 📚 Documentation

- **[DEPLOYMENT.md](DEPLOYMENT.md)** - Comprehensive deployment guide
- **[BEDROCK_SETUP.md](BEDROCK_SETUP.md)** - Bedrock agent configuration
- **[Architecture Documentation](.kiro/specs/morpheus-meta-agent/design.md)** - System design details
- **[Requirements](.kiro/specs/morpheus-meta-agent/requirements.md)** - Functional requirements

## 🛠️ Available Scripts

| Script | Description |
|--------|-------------|
| `./scripts/deploy.sh` | Automated deployment script |
| `./scripts/validate-config.sh` | Pre-deployment configuration validation |
| `./scripts/validate-deployment.sh` | Post-deployment validation |
| `sam build` | Build SAM application |
| `sam deploy` | Deploy to AWS |
| `sam local start-api` | Run API locally |

## 🔒 Security Considerations

- Generated Lambda functions receive minimal required permissions
- Input sanitization for all user prompts and generated code
- Resource tagging for lifecycle management
- Automatic cleanup of failed deployments

## 📊 Monitoring

Monitor Morpheus through:
- CloudWatch Logs for orchestrator and generated tools
- DynamoDB metrics for state management
- Lambda metrics for performance monitoring
- Bedrock usage metrics for AI interactions

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Add tests for new functionality
4. Ensure all tests pass
5. Submit a pull request

## 📄 License

MIT License - see LICENSE file for details

---

**Morpheus**: Where AI meets autonomous evolution. 🧬🤖