#!/bin/bash

# Morpheus Meta-Agent Deployment Script
# This script provides guided deployment for different environments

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

# Function to check prerequisites
check_prerequisites() {
    print_status "Checking prerequisites..."
    
    # Check if SAM CLI is installed
    if ! command -v sam &> /dev/null; then
        print_error "SAM CLI is not installed. Please install it first:"
        echo "https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html"
        exit 1
    fi
    
    # Check if AWS CLI is installed and configured
    if ! command -v aws &> /dev/null; then
        print_error "AWS CLI is not installed. Please install it first:"
        echo "https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html"
        exit 1
    fi
    
    # Check AWS credentials
    if ! aws sts get-caller-identity &> /dev/null; then
        print_error "AWS credentials not configured. Please run 'aws configure' first."
        exit 1
    fi
    
    # Check if Node.js is installed
    if ! command -v node &> /dev/null; then
        print_error "Node.js is not installed. Please install Node.js 20.x or later."
        exit 1
    fi
    
    print_success "All prerequisites met!"
}

# Function to validate Bedrock agent configuration
validate_bedrock_config() {
    local agent_id=$1
    local alias_id=$2
    
    print_status "Validating Bedrock agent configuration..."
    
    if [[ "$agent_id" == "YOUR_AGENT_ID" || "$agent_id" == "YOUR_"*"_AGENT_ID" ]]; then
        print_error "Please configure your Bedrock Agent ID in the deployment parameters."
        print_warning "You need to create a Bedrock agent first. See BEDROCK_SETUP.md for instructions."
        return 1
    fi
    
    if [[ "$alias_id" == "YOUR_AGENT_ALIAS_ID" || "$alias_id" == "YOUR_"*"_AGENT_ALIAS_ID" ]]; then
        print_error "Please configure your Bedrock Agent Alias ID in the deployment parameters."
        return 1
    fi
    
    # Try to validate the agent exists
    if aws bedrock-agent get-agent --agent-id "$agent_id" &> /dev/null; then
        print_success "Bedrock agent validated successfully!"
    else
        print_warning "Could not validate Bedrock agent. Please ensure it exists and you have permissions."
    fi
}

# Function to build the application
build_application() {
    print_status "Building Morpheus application..."
    
    # Install dependencies
    print_status "Installing dependencies..."
    cd src/orchestrator
    npm install
    cd ../..
    
    # Build with SAM
    print_status "Building SAM application..."
    sam build
    
    print_success "Build completed successfully!"
}

# Function to deploy to specific environment
deploy_environment() {
    local env=$1
    
    print_status "Deploying to $env environment..."
    
    # Deploy with SAM
    if [[ "$env" == "dev" ]]; then
        sam deploy --config-env default --guided
    else
        sam deploy --config-env "$env"
    fi
    
    if [[ $? -eq 0 ]]; then
        print_success "Deployment to $env completed successfully!"
        
        # Get stack outputs
        print_status "Retrieving deployment information..."
        local stack_name
        if [[ "$env" == "dev" ]]; then
            stack_name="morpheus-meta-agent"
        else
            stack_name="morpheus-meta-agent-$env"
        fi
        
        local api_url=$(aws cloudformation describe-stacks --stack-name "$stack_name" --query 'Stacks[0].Outputs[?OutputKey==`MorpheusApi`].OutputValue' --output text 2>/dev/null || echo "Not available")
        
        echo ""
        print_success "=== DEPLOYMENT COMPLETE ==="
        echo "Environment: $env"
        echo "API Endpoint: $api_url"
        echo ""
        print_warning "IMPORTANT: Don't forget to configure your Bedrock agent with the deployed Lambda functions!"
        print_warning "See BEDROCK_SETUP.md for post-deployment configuration steps."
    else
        print_error "Deployment failed!"
        exit 1
    fi
}

# Main script logic
main() {
    echo "🤖 Morpheus Meta-Agent Deployment Script"
    echo "========================================"
    echo ""
    
    # Parse command line arguments
    ENVIRONMENT=${1:-""}
    
    if [[ -z "$ENVIRONMENT" ]]; then
        echo "Available environments:"
        echo "  dev      - Development environment (guided deployment)"
        echo "  staging  - Staging environment"
        echo "  prod     - Production environment"
        echo ""
        read -p "Select environment (dev/staging/prod): " ENVIRONMENT
    fi
    
    case "$ENVIRONMENT" in
        dev|staging|prod)
            ;;
        *)
            print_error "Invalid environment. Choose from: dev, staging, prod"
            exit 1
            ;;
    esac
    
    echo ""
    print_status "Starting deployment to $ENVIRONMENT environment..."
    
    # Run deployment steps
    check_prerequisites
    build_application
    deploy_environment "$ENVIRONMENT"
    
    echo ""
    print_success "🎉 Morpheus is ready to forge new tools!"
}

# Run main function
main "$@"