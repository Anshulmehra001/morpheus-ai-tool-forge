#!/bin/bash

# Morpheus Meta-Agent Configuration Validation Script
# This script validates the deployment configuration before deployment

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Function to print colored output
print_status() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

print_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Function to validate samconfig.toml
validate_samconfig() {
    local env=$1
    
    print_status "Validating samconfig.toml for $env environment..."
    
    if [[ ! -f "samconfig.toml" ]]; then
        print_error "samconfig.toml not found"
        return 1
    fi
    
    # Check if environment section exists
    local section_name="default"
    if [[ "$env" != "dev" ]]; then
        section_name="$env"
    fi
    
    if ! grep -q "^\[$section_name\]" samconfig.toml; then
        print_error "Environment section [$section_name] not found in samconfig.toml"
        return 1
    fi
    
    # Extract parameter overrides for the environment
    local param_section="${section_name}.deploy.parameters"
    local agent_id=""
    local alias_id=""
    
    # Parse parameter_overrides
    if grep -A 20 "^\[$param_section\]" samconfig.toml | grep -q "parameter_overrides"; then
        agent_id=$(grep -A 20 "^\[$param_section\]" samconfig.toml | grep "BedrockAgentId" | sed 's/.*BedrockAgentId=\([^"]*\).*/\1/' | tr -d '",' || echo "")
        alias_id=$(grep -A 20 "^\[$param_section\]" samconfig.toml | grep "BedrockAgentAliasId" | sed 's/.*BedrockAgentAliasId=\([^"]*\).*/\1/' | tr -d '",' || echo "")
    fi
    
    # Validate agent configuration
    if [[ -z "$agent_id" || "$agent_id" == "YOUR_AGENT_ID" || "$agent_id" == "YOUR_"*"_AGENT_ID" ]]; then
        print_error "BedrockAgentId not configured or using placeholder value"
        print_warning "Please update BedrockAgentId in samconfig.toml for $env environment"
        return 1
    fi
    
    if [[ -z "$alias_id" || "$alias_id" == "YOUR_AGENT_ALIAS_ID" || "$alias_id" == "YOUR_"*"_AGENT_ALIAS_ID" ]]; then
        print_error "BedrockAgentAliasId not configured or using placeholder value"
        print_warning "Please update BedrockAgentAliasId in samconfig.toml for $env environment"
        return 1
    fi
    
    print_success "samconfig.toml configuration is valid"
    print_status "Agent ID: $agent_id"
    print_status "Alias ID: $alias_id"
    
    return 0
}

# Function to validate AWS credentials
validate_aws_credentials() {
    print_status "Validating AWS credentials..."
    
    if ! command -v aws &> /dev/null; then
        print_error "AWS CLI not found"
        return 1
    fi
    
    if ! aws sts get-caller-identity &> /dev/null; then
        print_error "AWS credentials not configured or invalid"
        print_warning "Run 'aws configure' to set up credentials"
        return 1
    fi
    
    local account_id=$(aws sts get-caller-identity --query Account --output text)
    local region=$(aws configure get region || echo "not-set")
    
    print_success "AWS credentials are valid"
    print_status "Account ID: $account_id"
    print_status "Region: $region"
    
    if [[ "$region" == "not-set" ]]; then
        print_warning "AWS region not set. Consider running 'aws configure set region us-east-1'"
    fi
    
    return 0
}

# Function to validate Bedrock access
validate_bedrock_access() {
    print_status "Validating Bedrock model access..."
    
    local model_id="anthropic.claude-3-opus-20240229-v1:0"
    
    # Try to list foundation models to check Bedrock access
    if aws bedrock list-foundation-models &> /dev/null; then
        print_success "Bedrock access is available"
        
        # Check if Claude 3 Opus is available
        if aws bedrock list-foundation-models --query "modelSummaries[?modelId=='$model_id']" --output text | grep -q "$model_id"; then
            print_success "Claude 3 Opus model is available"
        else
            print_warning "Claude 3 Opus model may not be available in this region"
            print_warning "Check model access in AWS Bedrock console"
        fi
    else
        print_warning "Cannot validate Bedrock access (may be region-specific)"
        print_warning "Ensure Bedrock is available in your deployment region"
    fi
    
    return 0
}

# Function to validate template.yaml
validate_template() {
    print_status "Validating SAM template..."
    
    if [[ ! -f "template.yaml" ]]; then
        print_error "template.yaml not found"
        return 1
    fi
    
    # Validate SAM template syntax
    if command -v sam &> /dev/null; then
        if sam validate &> /dev/null; then
            print_success "SAM template is valid"
        else
            print_error "SAM template validation failed"
            sam validate
            return 1
        fi
    else
        print_warning "SAM CLI not found, skipping template validation"
    fi
    
    return 0
}

# Function to validate project structure
validate_project_structure() {
    print_status "Validating project structure..."
    
    local required_files=(
        "template.yaml"
        "samconfig.toml"
        "src/orchestrator/package.json"
        "src/orchestrator/index.ts"
        "BEDROCK_SETUP.md"
        "DEPLOYMENT.md"
    )
    
    local missing_files=()
    
    for file in "${required_files[@]}"; do
        if [[ ! -f "$file" ]]; then
            missing_files+=("$file")
        fi
    done
    
    if [[ ${#missing_files[@]} -eq 0 ]]; then
        print_success "All required files are present"
    else
        print_error "Missing required files:"
        for file in "${missing_files[@]}"; do
            echo "  - $file"
        done
        return 1
    fi
    
    return 0
}

# Function to validate dependencies
validate_dependencies() {
    print_status "Validating Node.js dependencies..."
    
    if [[ ! -f "src/orchestrator/package.json" ]]; then
        print_error "package.json not found in src/orchestrator/"
        return 1
    fi
    
    cd src/orchestrator
    
    # Check if node_modules exists
    if [[ ! -d "node_modules" ]]; then
        print_warning "node_modules not found. Run 'npm install' in src/orchestrator/"
        cd ../..
        return 1
    fi
    
    # Validate package.json has required dependencies
    local required_deps=(
        "@aws-sdk/client-bedrock"
        "@aws-sdk/client-bedrock-agent"
        "@aws-sdk/client-bedrock-runtime"
        "@aws-sdk/client-dynamodb"
        "@aws-sdk/client-lambda"
        "@aws-sdk/client-iam"
    )
    
    local missing_deps=()
    
    for dep in "${required_deps[@]}"; do
        if ! npm list "$dep" &> /dev/null; then
            missing_deps+=("$dep")
        fi
    done
    
    cd ../..
    
    if [[ ${#missing_deps[@]} -eq 0 ]]; then
        print_success "All required dependencies are installed"
    else
        print_error "Missing required dependencies:"
        for dep in "${missing_deps[@]}"; do
            echo "  - $dep"
        done
        print_warning "Run 'npm install' in src/orchestrator/ to install missing dependencies"
        return 1
    fi
    
    return 0
}

# Function to provide configuration recommendations
provide_recommendations() {
    local env=$1
    
    echo ""
    print_status "Configuration Recommendations for $env environment:"
    echo ""
    
    case "$env" in
        "dev")
            echo "Development Environment:"
            echo "  - Use DEBUG log level for detailed troubleshooting"
            echo "  - Enable guided deployment for first-time setup"
            echo "  - Consider using a dedicated development Bedrock agent"
            echo "  - Set MaxConcurrentForgeOperations to 2-3 for testing"
            ;;
        "staging")
            echo "Staging Environment:"
            echo "  - Use INFO log level for balanced logging"
            echo "  - Test with production-like data volumes"
            echo "  - Validate all security configurations"
            echo "  - Set MaxConcurrentForgeOperations to 3-5"
            ;;
        "prod")
            echo "Production Environment:"
            echo "  - Use WARN or ERROR log level to reduce noise"
            echo "  - Implement comprehensive monitoring and alerting"
            echo "  - Enable all security features (VPC, encryption, etc.)"
            echo "  - Set MaxConcurrentForgeOperations based on expected load"
            echo "  - Consider using reserved Lambda concurrency"
            ;;
    esac
    
    echo ""
    echo "General Recommendations:"
    echo "  - Review BEDROCK_SETUP.md for agent configuration"
    echo "  - Set up CloudWatch dashboards for monitoring"
    echo "  - Implement proper backup strategies for DynamoDB"
    echo "  - Consider using AWS Secrets Manager for sensitive data"
    echo "  - Test the deployment with validate-deployment.sh after deployment"
}

# Main validation function
main() {
    local environment=${1:-"dev"}
    
    echo "🔧 Morpheus Meta-Agent Configuration Validation"
    echo "==============================================="
    echo ""
    
    print_status "Validating configuration for $environment environment..."
    echo ""
    
    local validation_passed=true
    
    # Run all validations
    if ! validate_project_structure; then
        validation_passed=false
    fi
    
    echo ""
    if ! validate_template; then
        validation_passed=false
    fi
    
    echo ""
    if ! validate_samconfig "$environment"; then
        validation_passed=false
    fi
    
    echo ""
    if ! validate_aws_credentials; then
        validation_passed=false
    fi
    
    echo ""
    validate_bedrock_access  # This is informational, don't fail on it
    
    echo ""
    if ! validate_dependencies; then
        validation_passed=false
    fi
    
    # Summary and recommendations
    echo ""
    echo "==============================================="
    if [[ "$validation_passed" == "true" ]]; then
        print_success "✅ Configuration validation passed!"
        print_success "Ready to deploy to $environment environment"
        
        provide_recommendations "$environment"
        
        echo ""
        print_status "Next steps:"
        echo "1. Run deployment: ./scripts/deploy.sh $environment"
        echo "2. Validate deployment: ./scripts/validate-deployment.sh $environment"
        echo "3. Test the system with sample requests"
    else
        print_error "❌ Configuration validation failed!"
        echo ""
        print_warning "Please fix the issues above before deploying."
        echo ""
        echo "Common fixes:"
        echo "1. Update BedrockAgentId and BedrockAgentAliasId in samconfig.toml"
        echo "2. Run 'npm install' in src/orchestrator/ directory"
        echo "3. Configure AWS credentials with 'aws configure'"
        echo "4. Create Bedrock agent following BEDROCK_SETUP.md"
        exit 1
    fi
}

# Run main function
main "$@"