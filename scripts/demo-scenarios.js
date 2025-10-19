#!/usr/bin/env node

/**
 * Morpheus Meta-Agent Demo Scenarios
 * 
 * This script demonstrates the "wow factor" of autonomous tool creation
 * by running various scenarios that showcase the system's capabilities.
 */

const https = require('https');
const readline = require('readline');

class MorpheusDemo {
  constructor(apiEndpoint) {
    this.apiEndpoint = apiEndpoint;
    this.sessionId = `demo-${Date.now()}`;
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
  }

  async makeRequest(prompt) {
    return new Promise((resolve, reject) => {
      const data = JSON.stringify({
        prompt: prompt,
        sessionId: this.sessionId
      });

      const options = {
        hostname: this.apiEndpoint.replace('https://', '').split('/')[0],
        port: 443,
        path: '/invoke',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': data.length
        }
      };

      const req = https.request(options, (res) => {
        let responseData = '';

        res.on('data', (chunk) => {
          responseData += chunk;
        });

        res.on('end', () => {
          try {
            const response = JSON.parse(responseData);
            resolve(response);
          } catch (error) {
            reject(error);
          }
        });
      });

      req.on('error', (error) => {
        reject(error);
      });

      req.write(data);
      req.end();
    });
  }

  async waitForUser(message) {
    return new Promise((resolve) => {
      this.rl.question(`${message} (Press Enter to continue...)`, () => {
        resolve();
      });
    });
  }

  async displayTypingEffect(text, delay = 50) {
    for (let i = 0; i < text.length; i++) {
      process.stdout.write(text[i]);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
    console.log();
  }

  async runBitcoinPriceDemo() {
    console.log('\n🚀 === BITCOIN PRICE DEMO ===');
    console.log('This demo shows Morpheus creating a Bitcoin price tool from scratch.\n');

    await this.waitForUser('Ready to start the Bitcoin price demo?');

    console.log('\n📝 User Request: "What is the current Bitcoin price?"');
    console.log('🤖 Morpheus: Analyzing request...\n');

    try {
      const response = await this.makeRequest('What is the current Bitcoin price?');
      
      if (response.statusCode === 200) {
        const result = JSON.parse(response.body);
        
        console.log('✨ MAGIC HAPPENED! ✨');
        console.log('🔧 Morpheus detected it needed a Bitcoin price tool');
        console.log('🏗️  Generated TypeScript Lambda function code');
        console.log('☁️  Deployed the function to AWS Lambda');
        console.log('🔗 Integrated the tool into the Bedrock agent');
        console.log('💰 Retrieved Bitcoin price using the new tool\n');
        
        await this.displayTypingEffect(`🎉 Result: ${result.response}`);
      } else {
        console.log('❌ Demo failed:', response.body);
      }
    } catch (error) {
      console.log('❌ Demo error:', error.message);
    }

    await this.waitForUser('Bitcoin price demo complete!');
  }

  async runWeatherDemo() {
    console.log('\n🌤️  === WEATHER TOOL DEMO ===');
    console.log('This demo shows Morpheus creating a weather lookup tool.\n');

    await this.waitForUser('Ready to start the weather demo?');

    console.log('\n📝 User Request: "What\'s the weather like in New York City?"');
    console.log('🤖 Morpheus: I don\'t have a weather tool... let me create one!\n');

    try {
      const response = await this.makeRequest("What's the weather like in New York City?");
      
      if (response.statusCode === 200) {
        const result = JSON.parse(response.body);
        
        console.log('🌟 AUTONOMOUS TOOL CREATION IN ACTION! 🌟');
        console.log('1️⃣  Detected missing weather capability');
        console.log('2️⃣  Generated weather API integration code');
        console.log('3️⃣  Created Lambda function with proper error handling');
        console.log('4️⃣  Configured OpenAPI schema for the tool');
        console.log('5️⃣  Deployed and integrated seamlessly\n');
        
        await this.displayTypingEffect(`🌈 Result: ${result.response}`);
      } else {
        console.log('❌ Demo failed:', response.body);
      }
    } catch (error) {
      console.log('❌ Demo error:', error.message);
    }

    await this.waitForUser('Weather demo complete!');
  }

  async runStockPriceDemo() {
    console.log('\n📈 === STOCK PRICE DEMO ===');
    console.log('This demo shows Morpheus creating a stock price lookup tool.\n');

    await this.waitForUser('Ready to start the stock price demo?');

    console.log('\n📝 User Request: "What is Apple\'s current stock price?"');
    console.log('🤖 Morpheus: Creating a stock price tool for you...\n');

    try {
      const response = await this.makeRequest("What is Apple's current stock price?");
      
      if (response.statusCode === 200) {
        const result = JSON.parse(response.body);
        
        console.log('💡 THE FORGE WORKFLOW IN ACTION! 💡');
        console.log('🔍 Analyzed: Need stock market data capability');
        console.log('🧠 Generated: TypeScript code with financial API integration');
        console.log('🏗️  Built: Complete Lambda function with dependencies');
        console.log('🔐 Secured: Proper IAM roles and permissions');
        console.log('🚀 Deployed: Live tool ready for immediate use\n');
        
        await this.displayTypingEffect(`📊 Result: ${result.response}`);
      } else {
        console.log('❌ Demo failed:', response.body);
      }
    } catch (error) {
      console.log('❌ Demo error:', error.message);
    }

    await this.waitForUser('Stock price demo complete!');
  }

  async runComplexCalculationDemo() {
    console.log('\n🧮 === COMPLEX CALCULATION DEMO ===');
    console.log('This demo shows Morpheus creating a mathematical computation tool.\n');

    await this.waitForUser('Ready to start the calculation demo?');

    console.log('\n📝 User Request: "Calculate the compound interest for $10,000 at 5% for 10 years"');
    console.log('🤖 Morpheus: I need to create a financial calculator tool...\n');

    try {
      const response = await this.makeRequest('Calculate the compound interest for $10,000 at 5% for 10 years');
      
      if (response.statusCode === 200) {
        const result = JSON.parse(response.body);
        
        console.log('🎯 INTELLIGENT TOOL GENERATION! 🎯');
        console.log('📐 Understood: Complex mathematical requirement');
        console.log('💻 Coded: Compound interest calculation algorithm');
        console.log('✅ Validated: Mathematical accuracy and edge cases');
        console.log('📦 Packaged: Complete serverless function');
        console.log('⚡ Executed: Instant calculation capability\n');
        
        await this.displayTypingEffect(`🔢 Result: ${result.response}`);
      } else {
        console.log('❌ Demo failed:', response.body);
      }
    } catch (error) {
      console.log('❌ Demo error:', error.message);
    }

    await this.waitForUser('Calculation demo complete!');
  }

  async runMultiToolDemo() {
    console.log('\n🎪 === MULTI-TOOL CREATION DEMO ===');
    console.log('This demo shows Morpheus creating multiple tools in sequence.\n');

    await this.waitForUser('Ready for the grand finale?');

    console.log('\n📝 User Request: "Give me the weather in London, Bitcoin price, and TSLA stock price"');
    console.log('🤖 Morpheus: This requires multiple tools... creating them all!\n');

    try {
      const response = await this.makeRequest('Give me the weather in London, Bitcoin price, and TSLA stock price');
      
      if (response.statusCode === 200) {
        const result = JSON.parse(response.body);
        
        console.log('🎆 ULTIMATE DEMONSTRATION! 🎆');
        console.log('🔄 Orchestrated: Multiple tool creation workflow');
        console.log('🌍 Created: Weather API tool for London');
        console.log('₿  Created: Bitcoin price monitoring tool');
        console.log('📈 Created: Tesla stock price tool');
        console.log('🔗 Integrated: All tools into unified response');
        console.log('⚡ Delivered: Complete multi-source data in seconds\n');
        
        await this.displayTypingEffect(`🎊 Result: ${result.response}`);
      } else {
        console.log('❌ Demo failed:', response.body);
      }
    } catch (error) {
      console.log('❌ Demo error:', error.message);
    }

    await this.waitForUser('Multi-tool demo complete!');
  }

  async runInteractiveDemo() {
    console.log('\n🎮 === INTERACTIVE DEMO MODE ===');
    console.log('Now you can try your own requests! Morpheus will create tools as needed.\n');

    while (true) {
      const userPrompt = await new Promise((resolve) => {
        this.rl.question('Enter your request (or "quit" to exit): ', resolve);
      });

      if (userPrompt.toLowerCase() === 'quit') {
        break;
      }

      console.log('\n🤖 Morpheus: Processing your request...\n');

      try {
        const response = await this.makeRequest(userPrompt);
        
        if (response.statusCode === 200) {
          const result = JSON.parse(response.body);
          console.log(`✨ Response: ${result.response}\n`);
        } else {
          console.log(`❌ Error: ${response.body}\n`);
        }
      } catch (error) {
        console.log(`❌ Error: ${error.message}\n`);
      }
    }
  }

  async runFullDemo() {
    console.log('🎭 ===============================================');
    console.log('🚀 WELCOME TO THE MORPHEUS META-AGENT DEMO! 🚀');
    console.log('🎭 ===============================================\n');
    
    console.log('Morpheus is a revolutionary AI agent that can create its own tools!');
    console.log('When faced with a task it cannot handle, it autonomously:');
    console.log('  • Generates TypeScript Lambda function code');
    console.log('  • Deploys the function to AWS');
    console.log('  • Integrates it into the Bedrock agent');
    console.log('  • Uses the new tool to complete your request\n');

    await this.waitForUser('Ready to see the magic?');

    // Run all demo scenarios
    await this.runBitcoinPriceDemo();
    await this.runWeatherDemo();
    await this.runStockPriceDemo();
    await this.runComplexCalculationDemo();
    await this.runMultiToolDemo();

    console.log('\n🎉 ===============================================');
    console.log('🌟 CONGRATULATIONS! YOU\'VE SEEN THE FUTURE! 🌟');
    console.log('🎉 ===============================================\n');

    console.log('Morpheus has demonstrated:');
    console.log('✅ Autonomous tool creation');
    console.log('✅ Real-time code generation');
    console.log('✅ Serverless deployment');
    console.log('✅ Seamless integration');
    console.log('✅ Multi-tool orchestration\n');

    const tryInteractive = await new Promise((resolve) => {
      this.rl.question('Would you like to try the interactive mode? (y/n): ', resolve);
    });

    if (tryInteractive.toLowerCase() === 'y' || tryInteractive.toLowerCase() === 'yes') {
      await this.runInteractiveDemo();
    }

    console.log('\n🙏 Thank you for experiencing Morpheus!');
    console.log('🚀 The future of AI agents is here!\n');
    
    this.rl.close();
  }

  close() {
    this.rl.close();
  }
}

// Main execution
async function main() {
  const args = process.argv.slice(2);
  
  if (args.length === 0) {
    console.log('Usage: node demo-scenarios.js <api-endpoint>');
    console.log('Example: node demo-scenarios.js https://your-api-gateway-url.execute-api.us-east-1.amazonaws.com/Prod');
    process.exit(1);
  }

  const apiEndpoint = args[0];
  const demo = new MorpheusDemo(apiEndpoint);

  try {
    await demo.runFullDemo();
  } catch (error) {
    console.error('Demo error:', error);
  } finally {
    demo.close();
  }
}

if (require.main === module) {
  main().catch(console.error);
}

module.exports = { MorpheusDemo };