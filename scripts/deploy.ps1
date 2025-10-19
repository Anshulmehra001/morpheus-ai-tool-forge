# Morpheus Meta-Agent Deployment Script (PowerShell)
# This script provides guided deployment for different environments on Windows

param(
    [Parameter(Position=0)]
    [ValidateSet("dev", "staging", "prod")]
    [string]$Environment
)

# Function to print colored output
function Write-Status {
    param([string]$Message)
    Write-Host "[INFO] $Message" -ForegroundColor Blue
}

function Write-Success {
    param([string]$Message)
    Write-Host "[SUCCESS] $Message" -ForegroundColor Green
}

function Write-Warning {
    param([string]$Message)
    Write-Host "[WARNING] $Message" -ForegroundColor Yellow
}

function Write-Error {
    param([string]$Message)
    Write-Host "[ERROR] $Message" -ForegroundColor Red
}

# Function to check prerequisites
function Test-Prerequisites {
    Write-Status "Checking prerequisites..."
    
    # Check if SAM CLI is installed
    try {
        $null = Get-Command sam -ErrorAction Stop
    }
    catch {
        Write-Error "SAM CLI is not installed. Please install it first:"
        Write-Host "https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html"
        exit 1
    }
    
    # Check if AWS CLI is installed
    try {
        $null = Get-Command aws -ErrorAction Stop
    }
    catch {
        Write-Error "AWS CLI is not installed. Please install it first:"
        Write-Host "https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html"
        exit 1
    }
    
    # Check AWS credentials
    try {
        $null = aws sts get-caller-identity 2>$null
        if ($LASTEXITCODE -ne 0) {
            throw "AWS credentials not configured"
        }
    }
    catch {
        Write-Error "AWS credentials not configured. Please run 'aws configure' first."
        exit 1
    }
    
    # Check if Node.js is installed
    try {
        $null = Get-Command node -ErrorAction Stop
    }
    catch {
        Write-Error "Node.js is not installed. Please install Node.js 20.x or later."
        exit 1
    }
    
    Write-Success "All prerequisites met!"
}

# Function to validate Bedrock agent configuration
function Test-BedrockConfig {
    param(
        [string]$AgentId,
        [string]$AliasId
    )
    
    Write-Status "Validating Bedrock agent configuration..."
    
    if ($AgentId -eq "YOUR_AGENT_ID" -or $AgentId -like "YOUR_*_AGENT_ID") {
        Write-Error "Please configure your Bedrock Agent ID in the deployment parameters."
        Write-Warning "You need to create a Bedrock agent first. See BEDROCK_SETUP.md for instructions."
        return $false
    }
    
    if ($AliasId -eq "YOUR_AGENT_ALIAS_ID" -or $AliasId -like "YOUR_*_AGENT_ALIAS_ID") {
        Write-Error "Please configure your Bedrock Agent Alias ID in the deployment parameters."
        return $false
    }
    
    # Try to validate the agent exists
    try {
        $null = aws bedrock-agent get-agent --agent-id $AgentId 2>$null
        if ($LASTEXITCODE -eq 0) {
            Write-Success "Bedrock agent validated successfully!"
        }
        else {
            Write-Warning "Could not validate Bedrock agent. Please ensure it exists and you have permissions."
        }
    }
    catch {
        Write-Warning "Could not validate Bedrock agent. Please ensure it exists and you have permissions."
    }
    
    return $true
}

# Function to build the application
function Build-Application {
    Write-Status "Building Morpheus application..."
    
    # Install dependencies
    Write-Status "Installing dependencies..."
    Push-Location "src/orchestrator"
    try {
        npm install
        if ($LASTEXITCODE -ne 0) {
            throw "npm install failed"
        }
    }
    finally {
        Pop-Location
    }
    
    # Build with SAM
    Write-Status "Building SAM application..."
    sam build
    if ($LASTEXITCODE -ne 0) {
        Write-Error "SAM build failed!"
        exit 1
    }
    
    Write-Success "Build completed successfully!"
}

# Function to deploy to specific environment
function Deploy-Environment {
    param([string]$Env)
    
    Write-Status "Deploying to $Env environment..."
    
    # Deploy with SAM
    if ($Env -eq "dev") {
        sam deploy --config-env default --guided
    }
    else {
        sam deploy --config-env $Env
    }
    
    if ($LASTEXITCODE -eq 0) {
        Write-Success "Deployment to $Env completed successfully!"
        
        # Get stack outputs
        Write-Status "Retrieving deployment information..."
        $stackName = if ($Env -eq "dev") { "morpheus-meta-agent" } else { "morpheus-meta-agent-$Env" }
        
        try {
            $apiUrl = aws cloudformation describe-stacks --stack-name $stackName --query 'Stacks[0].Outputs[?OutputKey==`MorpheusApi`].OutputValue' --output text 2>$null
            if ($LASTEXITCODE -ne 0) {
                $apiUrl = "Not available"
            }
        }
        catch {
            $apiUrl = "Not available"
        }
        
        Write-Host ""
        Write-Success "=== DEPLOYMENT COMPLETE ==="
        Write-Host "Environment: $Env"
        Write-Host "API Endpoint: $apiUrl"
        Write-Host ""
        Write-Warning "IMPORTANT: Don't forget to configure your Bedrock agent with the deployed Lambda functions!"
        Write-Warning "See BEDROCK_SETUP.md for post-deployment configuration steps."
    }
    else {
        Write-Error "Deployment failed!"
        exit 1
    }
}

# Main script logic
function Main {
    Write-Host "🤖 Morpheus Meta-Agent Deployment Script" -ForegroundColor Cyan
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host ""
    
    if (-not $Environment) {
        Write-Host "Available environments:"
        Write-Host "  dev      - Development environment (guided deployment)"
        Write-Host "  staging  - Staging environment"
        Write-Host "  prod     - Production environment"
        Write-Host ""
        $Environment = Read-Host "Select environment (dev/staging/prod)"
    }
    
    if ($Environment -notin @("dev", "staging", "prod")) {
        Write-Error "Invalid environment. Choose from: dev, staging, prod"
        exit 1
    }
    
    Write-Host ""
    Write-Status "Starting deployment to $Environment environment..."
    
    # Run deployment steps
    Test-Prerequisites
    Build-Application
    Deploy-Environment $Environment
    
    Write-Host ""
    Write-Success "🎉 Morpheus is ready to forge new tools!"
}

# Run main function
Main