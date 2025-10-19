import { 
  LambdaClient, 
  CreateFunctionCommand, 
  GetFunctionCommand,
  UpdateFunctionCodeCommand,
  Runtime
} from '@aws-sdk/client-lambda';
import { 
  IAMClient, 
  CreateRoleCommand, 
  AttachRolePolicyCommand, 
  GetRoleCommand
} from '@aws-sdk/client-iam';
import { mockClient } from 'aws-sdk-client-mock';
import { InfrastructureManager } from '../../services/infrastructure-manager';
import { ErrorHandler } from '../../utils/error-handler';
import { MorpheusError } from '../../models/interfaces';

// Create mocks
const mockLambdaClient = mockClient(LambdaClient);
const mockIAMClient = mockClient(IAMClient);

// Mock the ErrorHandler class
jest.mock('../../utils/error-handler', () => ({
  ErrorHandler: {
    handleError: jest.fn().mockReturnValue({
      name: 'MockedError',
      message: 'Mocked error',
      code: 'MOCKED_ERROR',
      statusCode: 500
    })
  }
}));
const MockedErrorHandler = ErrorHandler as jest.Mocked<typeof ErrorHandler>;

describe('InfrastructureManager', () => {
  let infrastructureManager: InfrastructureManager;
  let lambdaClient: LambdaClient;
  let iamClient: IAMClient;

  beforeEach(() => {
    // Reset all mocks
    mockLambdaClient.reset();
    mockIAMClient.reset();
    jest.clearAllMocks();
    
    // Set NODE_ENV to test for faster timeouts
    process.env.NODE_ENV = 'test';

    // Create real clients (will be mocked by aws-sdk-client-mock)
    lambdaClient = new LambdaClient({ region: 'us-east-1' });
    iamClient = new IAMClient({ region: 'us-east-1' });
    
    infrastructureManager = new InfrastructureManager(
      lambdaClient,
      iamClient
    );
  });

  describe('createExecutionRole', () => {
    const functionName = 'test-function';
    const expectedRoleName = 'morpheus-test-function-execution-role';
    const expectedRoleArn = 'arn:aws:iam::123456789012:role/morpheus-test-function-execution-role';

    it('should create a new IAM role when role does not exist', async () => {
      // Mock role doesn't exist
      mockIAMClient.on(GetRoleCommand).rejects({
        name: 'NoSuchEntityException',
        message: 'Role does not exist'
      });

      // Mock successful role creation
      mockIAMClient.on(CreateRoleCommand).resolves({
        Role: {
          Path: '/',
          RoleName: expectedRoleName,
          RoleId: 'AROABC123DEFGHIJKLMN',
          Arn: expectedRoleArn,
          CreateDate: new Date()
        }
      });

      // Mock successful policy attachment
      mockIAMClient.on(AttachRolePolicyCommand).resolves({});

      const result = await infrastructureManager.createExecutionRole(functionName);

      expect(result).toBe(expectedRoleArn);
      expect(mockIAMClient.commandCalls(CreateRoleCommand)).toHaveLength(1);
      expect(mockIAMClient.commandCalls(AttachRolePolicyCommand)).toHaveLength(1);

      // Verify role creation parameters
      const createRoleCall = mockIAMClient.commandCalls(CreateRoleCommand)[0];
      expect(createRoleCall.args[0].input.RoleName).toBe(expectedRoleName);
      expect(createRoleCall.args[0].input.Tags).toEqual([
        { Key: 'MorpheusGenerated', Value: 'true' },
        { Key: 'FunctionName', Value: functionName }
      ]);
    });

    it('should return existing role ARN when role already exists', async () => {
      // Mock existing role
      mockIAMClient.on(GetRoleCommand).resolves({
        Role: {
          Path: '/',
          RoleName: expectedRoleName,
          RoleId: 'AROABC123DEFGHIJKLMN',
          Arn: expectedRoleArn,
          CreateDate: new Date()
        }
      });

      const result = await infrastructureManager.createExecutionRole(functionName);

      expect(result).toBe(expectedRoleArn);
      expect(mockIAMClient.commandCalls(CreateRoleCommand)).toHaveLength(0);
      expect(mockIAMClient.commandCalls(AttachRolePolicyCommand)).toHaveLength(0);
    });

    it('should handle role name generation correctly', async () => {
      const specialFunctionName = 'test-function-with-special-chars!@#';
      const expectedRoleName = 'morpheus-test-function-with-special-chars!@#-execution-role';
      
      mockIAMClient.on(GetRoleCommand).rejects({
        name: 'NoSuchEntityException'
      });
      mockIAMClient.on(CreateRoleCommand).resolves({
        Role: {
          Path: '/',
          RoleName: expectedRoleName,
          RoleId: 'AROABC123DEFGHIJKLMN',
          Arn: 'arn:aws:iam::123456789012:role/' + expectedRoleName,
          CreateDate: new Date()
        }
      });
      mockIAMClient.on(AttachRolePolicyCommand).resolves({});

      const result = await infrastructureManager.createExecutionRole(specialFunctionName);
      
      expect(result).toBe('arn:aws:iam::123456789012:role/' + expectedRoleName);
    });
  });

  describe('packageLambdaCode', () => {
    const sampleCode = `
      exports.handler = async (event) => {
        return { statusCode: 200, body: 'Hello World' };
      };
    `;
    const dependencies = ['axios', 'lodash'];

    it('should create a valid zip package with code and dependencies', async () => {
      const result = await infrastructureManager.packageLambdaCode(sampleCode, dependencies);

      expect(result).toBeInstanceOf(Buffer);
      expect(result.length).toBeGreaterThan(0);
      
      // Verify it's a valid zip file (starts with PK signature)
      expect(result.subarray(0, 2)).toEqual(Buffer.from([0x50, 0x4B]));
    });

    it('should handle empty dependencies array', async () => {
      const result = await infrastructureManager.packageLambdaCode(sampleCode, []);

      expect(result).toBeInstanceOf(Buffer);
      expect(result.length).toBeGreaterThan(0);
    });

    it('should handle large dependency lists', async () => {
      const largeDependencies = ['axios', 'lodash', 'moment', 'uuid', 'express', 'cors', 'helmet'];
      
      const result = await infrastructureManager.packageLambdaCode(sampleCode, largeDependencies);

      expect(result).toBeInstanceOf(Buffer);
      expect(result.length).toBeGreaterThan(0);
    });
  });

  describe('deployLambda', () => {
    const functionName = 'test-function';
    const roleArn = 'arn:aws:iam::123456789012:role/test-role';
    const codeBuffer = Buffer.from('test code');
    const expectedFunctionArn = 'arn:aws:lambda:us-east-1:123456789012:function:test-function';

    it('should create a new Lambda function when function does not exist', async () => {
      // Mock function doesn't exist
      mockLambdaClient.on(GetFunctionCommand).rejects({
        name: 'ResourceNotFoundException'
      });

      // Mock successful function creation
      mockLambdaClient.on(CreateFunctionCommand).resolves({
        FunctionArn: expectedFunctionArn
      });

      const result = await infrastructureManager.deployLambda(codeBuffer, roleArn, functionName);

      expect(result).toBe(expectedFunctionArn);
      expect(mockLambdaClient.commandCalls(CreateFunctionCommand)).toHaveLength(1);

      // Verify function creation parameters
      const createCall = mockLambdaClient.commandCalls(CreateFunctionCommand)[0];
      expect(createCall.args[0].input.FunctionName).toBe(functionName);
      expect(createCall.args[0].input.Runtime).toBe(Runtime.nodejs20x);
      expect(createCall.args[0].input.Role).toBe(roleArn);
      expect(createCall.args[0].input.Handler).toBe('index.handler');
    });

    it('should update existing Lambda function when function exists', async () => {
      // Mock existing function
      mockLambdaClient.on(GetFunctionCommand).resolves({
        Configuration: {
          FunctionName: functionName,
          FunctionArn: expectedFunctionArn
        }
      });

      // Mock successful function update
      mockLambdaClient.on(UpdateFunctionCodeCommand).resolves({
        FunctionArn: expectedFunctionArn
      });

      const result = await infrastructureManager.deployLambda(codeBuffer, roleArn, functionName);

      expect(result).toBe(expectedFunctionArn);
      expect(mockLambdaClient.commandCalls(UpdateFunctionCodeCommand)).toHaveLength(1);
      expect(mockLambdaClient.commandCalls(CreateFunctionCommand)).toHaveLength(0);
    });

    it('should set correct Lambda configuration parameters', async () => {
      mockLambdaClient.on(GetFunctionCommand).rejects({
        name: 'ResourceNotFoundException'
      });
      mockLambdaClient.on(CreateFunctionCommand).resolves({
        FunctionArn: expectedFunctionArn
      });

      await infrastructureManager.deployLambda(codeBuffer, roleArn, functionName, 'Test description');

      const createCall = mockLambdaClient.commandCalls(CreateFunctionCommand)[0];
      const input = createCall.args[0].input;
      
      expect(input.Timeout).toBe(30);
      expect(input.MemorySize).toBe(256);
      expect(input.Environment?.Variables?.MORPHEUS_GENERATED).toBe('true');
      expect(input.Tags?.MorpheusGenerated).toBe('true');
    });
  });

  describe('deployNewTool', () => {
    const code = 'exports.handler = async () => ({ statusCode: 200 });';
    const dependencies = ['axios'];
    const toolName = 'weather-tool';
    const description = 'Gets weather information';

    it('should complete full deployment workflow successfully', async () => {
      const expectedRoleArn = 'arn:aws:iam::123456789012:role/morpheus-morpheus-tool-weather-tool-execution-role';
      const expectedFunctionArn = 'arn:aws:lambda:us-east-1:123456789012:function:morpheus-tool-weather-tool';
      const expectedFunctionName = 'morpheus-tool-weather-tool';

      // Mock IAM role creation
      mockIAMClient.on(GetRoleCommand).rejects({ name: 'NoSuchEntityException' });
      mockIAMClient.on(CreateRoleCommand).resolves({
        Role: {
          Path: '/',
          RoleName: 'test-role',
          RoleId: 'AROABC123DEFGHIJKLMN',
          Arn: expectedRoleArn,
          CreateDate: new Date()
        }
      });
      mockIAMClient.on(AttachRolePolicyCommand).resolves({});

      // Mock Lambda deployment
      mockLambdaClient.on(GetFunctionCommand).rejects({ name: 'ResourceNotFoundException' });
      mockLambdaClient.on(CreateFunctionCommand).resolves({
        FunctionArn: expectedFunctionArn
      });

      const result = await infrastructureManager.deployNewTool(code, dependencies, toolName, description);

      expect(result).toEqual({
        lambdaArn: expectedFunctionArn,
        roleArn: expectedRoleArn,
        functionName: expectedFunctionName
      });
    });

    it('should handle tool name sanitization', async () => {
      const toolNameWithSpecialChars = 'Weather Tool #1!';
      const expectedFunctionName = 'morpheus-tool-weather-tool--1-';

      // Mock successful deployment
      mockIAMClient.on(GetRoleCommand).rejects({ name: 'NoSuchEntityException' });
      mockIAMClient.on(CreateRoleCommand).resolves({
        Role: {
          Path: '/',
          RoleName: 'test-role',
          RoleId: 'AROABC123DEFGHIJKLMN',
          Arn: 'arn:aws:iam::123456789012:role/test',
          CreateDate: new Date()
        }
      });
      mockIAMClient.on(AttachRolePolicyCommand).resolves({});
      mockLambdaClient.on(GetFunctionCommand).rejects({ name: 'ResourceNotFoundException' });
      mockLambdaClient.on(CreateFunctionCommand).resolves({
        FunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:test'
      });

      const result = await infrastructureManager.deployNewTool(code, dependencies, toolNameWithSpecialChars);

      expect(result.functionName).toBe(expectedFunctionName);
    });

    it('should return correct deployment result structure', async () => {
      const expectedRoleArn = 'arn:aws:iam::123456789012:role/morpheus-morpheus-tool-weather-tool-execution-role';
      const expectedFunctionArn = 'arn:aws:lambda:us-east-1:123456789012:function:morpheus-tool-weather-tool';
      const expectedFunctionName = 'morpheus-tool-weather-tool';

      // Mock successful deployment
      mockIAMClient.on(GetRoleCommand).rejects({ name: 'NoSuchEntityException' });
      mockIAMClient.on(CreateRoleCommand).resolves({
        Role: {
          Path: '/',
          RoleName: 'test-role',
          RoleId: 'AROABC123DEFGHIJKLMN',
          Arn: expectedRoleArn,
          CreateDate: new Date()
        }
      });
      mockIAMClient.on(AttachRolePolicyCommand).resolves({});
      mockLambdaClient.on(GetFunctionCommand).rejects({ name: 'ResourceNotFoundException' });
      mockLambdaClient.on(CreateFunctionCommand).resolves({
        FunctionArn: expectedFunctionArn
      });

      const result = await infrastructureManager.deployNewTool(code, dependencies, toolName);

      expect(result).toEqual({
        lambdaArn: expectedFunctionArn,
        roleArn: expectedRoleArn,
        functionName: expectedFunctionName
      });
      expect(typeof result.lambdaArn).toBe('string');
      expect(typeof result.roleArn).toBe('string');
      expect(typeof result.functionName).toBe('string');
    });
  });
});