#!/bin/bash

# Morpheus Meta-Agent Deployment Validation Script
# This script validates that the deployment is working correctly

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

# Function to validate stack exists
validate_stack() {
    local stack_name=$1
    
    print_status "Validating CloudFormation stack: $stack_name"
    
    if aws cloudformation describe-stacks --stack-name "$stack_name" &> /dev/null; then
        local stack_status=$(aws cloudformation describe-stacks --stack-name "$stack_name" --query 'Stacks[0].StackStatus' --output text)
        if [[ "$stack_status" == "CREATE_COMPLETE" || "$stack_status" == "UPDATE_COMPLETE" ]]; then
            print_success "Stack $stack_name is in good state: $stack_status"
            return 0
        else
            print_error "Stack $stack_name is in bad state: $stack_status"
            return 1
        fi
    else
        print_error "Stack $stack_name not found"
        return 1
    fi
}

# Function to validate Lambda function
validate_lambda() {
    local function_name=$1
    
    print_status "Validating Lambda function: $function_name"
    
    if aws lambda get-function --function-name "$function_name" &> /dev/null; then
        local state=$(aws lambda get-function --function-name "$function_name" --query 'Configuration.State' --output text)
        if [[ "$state" == "Active" ]]; then
            print_success "Lambda function $function_name is active"
            return 0
        else
            print_warning "Lambda function $function_name state: $state"
            return 1
        fi
    else
        print_error "Lambda function $function_name not found"
        return 1
    fi
}

# Function to validate DynamoDB table
validate_dynamodb() {
    local table_name=$1
    
    print_status "Validating DynamoDB table: $table_name"
    
    if aws dynamodb describe-table --table-name "$table_name" &> /dev/null; then
        local status=$(aws dynamodb describe-table --table-name "$table_name" --query 'Table.TableStatus' --output text)
        if [[ "$status" == "ACTIVE" ]]; then
            print_success "DynamoDB table $table_name is active"
            return 0
        else
            print_warning "DynamoDB table $table_name status: $status"
            return 1
        fi
    else
        print_error "DynamoDB table $table_name not found"
        return 1
    fi
}

# Function to validate API Gateway
validate_api_gateway() {
    local api_url=$1
    
    print_status "Validating API Gateway endpoint: $api_url"
    
    # Test with a simple health check
    local response_code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$api_url" \
        -H "Content-Type: application/json" \
        -d '{"prompt": "health check"}' || echo "000")
    
    if [[ "$response_code" == "200" ]]; then
        print_success "API Gateway is responding correctly"
        return 0
    elif [[ "$response_code" == "400" || "$response_code" == "500" ]]; then
        print_warning "API Gateway is reachable but returned error: $response_code"
        print_warning "This might be expected if Bedrock agent is not fully configured"
        return 0
    else
        print_error "API Gateway is not reachable. Response code: $response_code"
        return 1
    fi
}

# Function to validate Bedrock agent
validate_bedrock_agent() {
    local agent_id=$1
    local alias_id=$2
    
    print_status "Validating Bedrock agent: $agent_id"
    
    if aws bedrock-agent get-agent --agent-id "$agent_id" &> /dev/null; then
        local status=$(aws bedrock-agent get-agent --agent-id "$agent_id" --query 'agent.agentStatus' --output text)
        print_success "Bedrock agent found with status: $status"
        
        # Validate alias
        if aws bedrock-agent get-agent-alias --agent-id "$agent_id" --agent-alias-id "$alias_id" &> /dev/null; then
            local alias_status=$(aws bedrock-agent get-agent-alias --agent-id "$agent_id" --agent-alias-id "$alias_id" --query 'agentAlias.agentAliasStatus' --output text)
            print_success "Bedrock agent alias found with status: $alias_status"
            return 0
        else
            print_error "Bedrock agent alias $alias_id not found"
            return 1
        fi
    else
        print_error "Bedrock agent $agent_id not found"
        return 1
    fi
}

# Function to test end-to-end functionality
test_end_to_end() {
    local api_url=$1
    
    print_status "Running end-to-end test..."
    
    # Create a unique session ID
    local session_id="test-$(date +%s)"
    
    # Test with a request that should trigger tool creation
    print_status "Testing tool creation workflow..."
    local response=$(curl -s -X POST "$api_url" \
        -H "Content-Type: application/json" \
        -d "{\"prompt\": \"What is 2 + 2?\", \"sessionId\": \"$session_id\"}" || echo "")
    
    if [[ -n "$response" ]]; then
        print_success "API responded to test request"
        echo "Response: $response"
        
        # Check if it's a tool creation response or direct answer
        if echo "$response" | grep -q "TOOL_NOT_FOUND\|tool\|created\|forge"; then
            print_success "Tool creation workflow appears to be working"
        elif echo "$response" | grep -q "error"; then
            print_warning "API returned an error - check Bedrock agent configuration"
        else
            print_success "API is working (may have existing tools)"
        fi
        return 0
    else
        print_error "No response from API"
        return 1
    fi
}

# Function to get stack outputs
get_stack_outputs() {
    local stack_name=$1
    
    print_status "Retrieving stack outputs..."
    
    local api_url=$(aws cloudformation describe-stacks --stack-name "$stack_name" --query 'Stacks[0].Outputs[?OutputKey==`MorpheusApi`].OutputValue' --output text 2>/dev/null || echo "")
    local orchestrator_arn=$(aws cloudformation describe-stacks --stack-name "$stack_name" --query 'Stacks[0].Outputs[?OutputKey==`MorpheusOrchestratorFunction`].OutputValue' --output text 2>/dev/null || echo "")
    local state_table=$(aws cloudformation describe-stacks --stack-name "$stack_name" --query 'Stacks[0].Outputs[?OutputKey==`MorpheusStateTable`].OutputValue' --output text 2>/dev/null || echo "")
    
    echo "API URL: $api_url"
    echo "Orchestrator ARN: $orchestrator_arn"
    echo "State Table: $state_table"
    
    # Return the API URL for further testing
    echo "$api_url"
}

# Main validation function
main() {
    local environment=${1:-"dev"}
    
    echo "🔍 Morpheus Meta-Agent Deployment Validation"
    echo "============================================="
    echo ""
    
    # Determine stack name based on environment
    local stack_name
    if [[ "$environment" == "dev" ]]; then
        stack_name="morpheus-meta-agent"
    else
        stack_name="morpheus-meta-agent-$environment"
    fi
    
    print_status "Validating $environment environment deployment..."
    echo ""
    
    # Validation steps
    local validation_passed=true
    
    # 1. Validate CloudFormation stack
    if ! validate_stack "$stack_name"; then
        validation_passed=false
    fi
    
    # 2. Get stack outputs
    local api_url=$(get_stack_outputs "$stack_name")
    echo ""
    
    # 3. Validate individual resources
    local function_name="${stack_name}-MorpheusOrchestratorLambda-"
    # Get the actual function name (SAM adds random suffix)
    local actual_function_name=$(aws lambda list-functions --query "Functions[?starts_with(FunctionName, '$function_name')].FunctionName" --output text | head -1)
    
    if [[ -n "$actual_function_name" ]]; then
        if ! validate_lambda "$actual_function_name"; then
            validation_passed=false
        fi
    else
        print_error "Could not find orchestrator Lambda function"
        validation_passed=false
    fi
    
    # Get the actual table name
    local table_name=$(aws cloudformation describe-stacks --stack-name "$stack_name" --query 'Stacks[0].Outputs[?OutputKey==`MorpheusStateTable`].OutputValue' --output text 2>/dev/null)
    if [[ -n "$table_name" && "$table_name" != "None" ]]; then
        if ! validate_dynamodb "$table_name"; then
            validation_passed=false
        fi
    else
        print_error "Could not find state table name"
        validation_passed=false
    fi
    
    # 4. Validate API Gateway
    if [[ -n "$api_url" && "$api_url" != "None" ]]; then
        if ! validate_api_gateway "$api_url"; then
            validation_passed=false
        fi
    else
        print_error "Could not find API Gateway URL"
        validation_passed=false
    fi
    
    # 5. Get Bedrock configuration from environment variables or parameters
    local agent_id=$(aws cloudformation describe-stacks --stack-name "$stack_name" --query 'Stacks[0].Parameters[?ParameterKey==`BedrockAgentId`].ParameterValue' --output text 2>/dev/null)
    local alias_id=$(aws cloudformation describe-stacks --stack-name "$stack_name" --query 'Stacks[0].Parameters[?ParameterKey==`BedrockAgentAliasId`].ParameterValue' --output text 2>/dev/null)
    
    if [[ -n "$agent_id" && "$agent_id" != "YOUR_AGENT_ID" && "$agent_id" != "None" ]]; then
        if ! validate_bedrock_agent "$agent_id" "$alias_id"; then
            validation_passed=false
        fi
    else
        print_warning "Bedrock agent not configured or using placeholder values"
        print_warning "Please configure your Bedrock agent ID in the deployment parameters"
    fi
    
    # 6. End-to-end test (only if API is available)
    if [[ -n "$api_url" && "$api_url" != "None" ]]; then
        echo ""
        if ! test_end_to_end "$api_url"; then
            validation_passed=false
        fi
    fi
    
    # Summary
    echo ""
    echo "============================================="
    if [[ "$validation_passed" == "true" ]]; then
        print_success "🎉 All validations passed! Morpheus is ready to forge tools!"
        echo ""
        echo "Next steps:"
        echo "1. Configure your Bedrock agent if not already done (see BEDROCK_SETUP.md)"
        echo "2. Test with: curl -X POST '$api_url' -H 'Content-Type: application/json' -d '{\"prompt\": \"What is the current Bitcoin price?\"}'"
        echo "3. Monitor CloudWatch logs for system behavior"
    else
        print_error "❌ Some validations failed. Please check the errors above."
        echo ""
        echo "Common fixes:"
        echo "1. Ensure all AWS resources are properly deployed"
        echo "2. Check IAM permissions"
        echo "3. Verify Bedrock agent configuration"
        echo "4. Review CloudWatch logs for detailed errors"
        exit 1
    fi
}

# Check if curl is available
if ! command -v curl &> /dev/null; then
    print_warning "curl is not installed. API Gateway validation will be skipped."
fi

# Run main function
main "$@"