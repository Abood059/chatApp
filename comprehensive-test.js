const axios = require('axios');
const { io } = require('socket.io-client');

class ComprehensiveTestSuite {
  constructor() {
    this.baseURL = process.env.BASE_URL || 'http://localhost:3000';
    this.wsURL = process.env.WS_URL || 'http://localhost:3000';
    this.testResults = {
      passed: 0,
      failed: 0,
      errors: [],
      details: []
    };
  }

  async runAllTests() {
    console.log('🧪 Starting Comprehensive Test Suite...\n');
    
    try {
      // Test all endpoints systematically
      await this.testHealthEndpoints();
      await this.testTenantEndpoints();
      await this.testAuthEndpoints();
      await this.testChatEndpoints();
      await this.testSuperAdminEndpoints();
      await this.testMiddlewareComponents();
      await this.testErrorHandling();
      await this.testEdgeCases();
      
      this.generateReport();
    } catch (error) {
      console.error('❌ Test suite failed:', error.message);
      this.testResults.errors.push({
        type: 'suite_error',
        error: error.message
      });
    }
  }

  async testHealthEndpoints() {
    console.log('🏥 Testing Health Endpoints...');
    
    await this.testEndpoint('/api/health', 'GET', null, 'Health check endpoint');
    await this.testEndpoint('/api/metrics', 'GET', null, 'Metrics endpoint');
  }

  async testTenantEndpoints() {
    console.log('🏢 Testing Tenant Endpoints...');
    
    const tenantName = `test-tenant-${Date.now()}`;
    
    // Test tenant creation
    const createResponse = await this.testEndpoint('/api/tenants/register', 'POST', 
      { name: tenantName }, 'Tenant creation');
    
    if (createResponse && createResponse.data) {
      const tenantId = createResponse.data.data.id;
      
      // Test get all tenants
      await this.testEndpoint('/api/tenants', 'GET', null, 'Get all tenants', true);
      
      // Test get tenant by ID
      await this.testEndpoint(`/api/tenants/${tenantId}`, 'GET', null, 'Get tenant by ID', true);
    }
  }

  async testAuthEndpoints() {
    console.log('🔐 Testing Authentication Endpoints...');
    
    const tenantName = `auth-tenant-${Date.now()}`;
    const username = `testuser-${Date.now()}`;
    const password = 'TestPassword123!';
    
    // First create a tenant for auth tests
    const tenantResponse = await this.testEndpoint('/api/tenants/register', 'POST', 
      { name: tenantName }, 'Create tenant for auth tests');
    
    if (tenantResponse && tenantResponse.data) {
      const tenantData = tenantResponse.data.data;
      
      // Test user registration
      const registerResponse = await this.testEndpoint('/api/auth/register', 'POST', {
        tenantName,
        username,
        password
      }, 'User registration');
      
      if (registerResponse && registerResponse.data) {
        const token = registerResponse.data.data.token;
        
        // Test user login
        await this.testEndpoint('/api/auth/login', 'POST', {
          tenantName,
          username,
          password
        }, 'User login');
        
        // Test get profile
        await this.testEndpoint('/api/auth/profile', 'GET', null, 'Get user profile', true, token);
      }
    }
    
    // Test invalid login
    await this.testEndpoint('/api/auth/login', 'POST', {
      tenantName,
      username: 'nonexistent',
      password: 'wrongpassword'
    }, 'Invalid login (should fail)');
    
    // Test invalid registration
    await this.testEndpoint('/api/auth/register', 'POST', {
      tenantName,
      username: '',
      password: 'short'
    }, 'Invalid registration (should fail)');
  }

  async testChatEndpoints() {
    console.log('💬 Testing Chat Endpoints...');
    
    // First create tenant and user for chat tests
    const authData = await this.createTestUser();
    
    if (authData && authData.token) {
      const token = authData.token;
      
      // Test get rooms
      await this.testEndpoint('/api/chat/rooms', 'GET', null, 'Get rooms', true, token);
      
      // Test get public rooms
      await this.testEndpoint('/api/chat/rooms/public', 'GET', null, 'Get public rooms');
      
      // Test create room
      const roomName = `test-room-${Date.now()}`;
      const createRoomResponse = await this.testEndpoint('/api/chat/rooms', 'POST', 
        { name: roomName }, 'Create room', true, token);
      
      if (createRoomResponse && createRoomResponse.data) {
        const roomId = createRoomResponse.data.data.id;
        
        // Test get room by ID
        await this.testEndpoint(`/api/chat/rooms/${roomId}`, 'GET', null, 'Get room by ID', true, token);
        
        // Test join room
        await this.testEndpoint(`/api/chat/rooms/${roomId}/join`, 'POST', {}, 'Join room', true, token);
        
        // Test leave room
        await this.testEndpoint(`/api/chat/rooms/${roomId}/leave`, 'POST', {}, 'Leave room', true, token);
        
        // Test get messages
        await this.testEndpoint(`/api/chat/rooms/${roomId}/messages`, 'GET', null, 'Get messages', true, token);
        
        // Test send message
        await this.testEndpoint(`/api/chat/rooms/${roomId}/messages`, 'POST', 
          { content: 'Test message content' }, 'Send message', true, token);
      }
      
      // Test search rooms
      await this.testEndpoint('/api/chat/rooms/search?q=test', 'GET', null, 'Search rooms', true, token);
    }
  }

  async testSuperAdminEndpoints() {
    console.log('👑 Testing Super Admin Endpoints...');
    
    // Test without superadmin credentials (should fail)
    await this.testEndpoint('/api/superadmin/stats', 'GET', null, 'Super admin stats (without auth)');
    await this.testEndpoint('/api/superadmin/tenants', 'GET', null, 'Super admin tenants (without auth)');
    
    // Test with regular user token (should fail)
    const authData = await this.createTestUser();
    if (authData && authData.token) {
      await this.testEndpoint('/api/superadmin/stats', 'GET', null, 'Super admin stats (regular user)', true, authData.token);
    }
  }

  async testMiddlewareComponents() {
    console.log('🛡️ Testing Middleware Components...');
    
    // Test rate limiting
    console.log('  Testing rate limiting...');
    const promises = [];
    let rateLimitHit = false;
    
    for (let i = 0; i < 200; i++) {
      promises.push(
        axios.get(`${this.baseURL}/api/health`).catch(error => {
          if (error.response && error.response.status === 429) {
            rateLimitHit = true;
          }
        })
      );
    }
    
    await Promise.all(promises);
    
    if (rateLimitHit) {
      this.testResults.passed++;
      this.testResults.details.push('✅ Rate limiting is working');
    } else {
      this.testResults.failed++;
      this.testResults.details.push('⚠️ Rate limiting not triggered');
    }
    
    // Test CORS
    await this.testEndpoint('/api/health', 'OPTIONS', null, 'CORS preflight');
    
    // Test authentication middleware
    await this.testEndpoint('/api/auth/profile', 'GET', null, 'Protected route without auth');
  }

  async testErrorHandling() {
    console.log('⚠️ Testing Error Handling...');
    
    // Test 404 handling
    await this.testEndpoint('/api/nonexistent', 'GET', null, '404 error handling');
    
    // Test malformed JSON
    await this.testEndpoint('/api/tenants/register', 'POST', 
      'invalid json', 'Malformed JSON handling', false, null, 'application/json');
    
    // Test validation errors
    await this.testEndpoint('/api/auth/register', 'POST', {
      tenantName: '',
      username: '',
      password: 'short'
    }, 'Validation error handling');
  }

  async testEdgeCases() {
    console.log('🔍 Testing Edge Cases...');
    
    // Test very long strings
    await this.testEndpoint('/api/tenants/register', 'POST', 
      { name: 'a'.repeat(100) }, 'Very long tenant name');
    
    // Test special characters
    await this.testEndpoint('/api/tenants/register', 'POST', 
      { name: 'test<script>alert("xss")</script>' }, 'XSS attempt');
    
    // Test SQL injection
    await this.testEndpoint('/api/tenants/register', 'POST', 
      { name: "'; DROP TABLE tenants; --" }, 'SQL injection attempt');
  }

  async testEndpoint(path, method, data, description, requiresAuth = false, token = null, contentType = 'application/json') {
    try {
      const config = {
        method,
        url: `${this.baseURL}${path}`,
        timeout: 5000,
        validateStatus: () => true // Don't throw on HTTP errors
      };
      
      if (data) {
        config.data = data;
      }
      
      if (contentType) {
        config.headers = { 'Content-Type': contentType };
      }
      
      if (token) {
        config.headers = { ...config.headers, 'Authorization': `Bearer ${token}` };
      }
      
      const response = await axios(config);
      
      // Determine if test passed based on expectations
      let passed = true;
      let note = '';
      
      if (response.status >= 200 && response.status < 300) {
        passed = true;
        note = `Status ${response.status}`;
      } else if (response.status === 401 && requiresAuth && !token) {
        passed = true;
        note = 'Correctly rejected unauthenticated request';
      } else if (response.status === 403 && description.includes('Super admin')) {
        passed = true;
        note = 'Correctly rejected non-superadmin access';
      } else if (response.status === 400 && (description.includes('invalid') || description.includes('malformed'))) {
        passed = true;
        note = 'Correctly rejected invalid input';
      } else if (response.status === 404 && description.includes('404')) {
        passed = true;
        note = 'Correctly handled 404';
      } else {
        passed = false;
        note = `Unexpected status ${response.status}`;
      }
      
      if (passed) {
        this.testResults.passed++;
        console.log(`  ✅ ${description}: ${note}`);
      } else {
        this.testResults.failed++;
        console.log(`  ❌ ${description}: ${note}`);
        this.testResults.errors.push({
          endpoint: path,
          method,
          status: response.status,
          error: note
        });
      }
      
      this.testResults.details.push({
        endpoint: path,
        method,
        description,
        status: response.status,
        passed,
        note
      });
      
      return response;
    } catch (error) {
      this.testResults.failed++;
      console.log(`  ❌ ${description}: ${error.message}`);
      this.testResults.errors.push({
        endpoint: path,
        method,
        error: error.message
      });
      return null;
    }
  }

  async createTestUser() {
    const tenantName = `test-tenant-${Date.now()}`;
    const username = `testuser-${Date.now()}`;
    const password = 'TestPassword123!';
    
    // Create tenant
    const tenantResponse = await this.testEndpoint('/api/tenants/register', 'POST', 
      { name: tenantName }, 'Create test tenant');
    
    if (tenantResponse && tenantResponse.data) {
      // Register user
      const registerResponse = await this.testEndpoint('/api/auth/register', 'POST', {
        tenantName,
        username,
        password
      }, 'Register test user');
      
      if (registerResponse && registerResponse.data) {
        return {
          token: registerResponse.data.data.token,
          user: registerResponse.data.data.user,
          tenant: tenantResponse.data.data
        };
      }
    }
    
    return null;
  }

  generateReport() {
    console.log('\n📊 COMPREHENSIVE TEST REPORT');
    console.log('==============================');
    
    console.log(`\n📈 SUMMARY:`);
    console.log(`✅ Tests Passed: ${this.testResults.passed}`);
    console.log(`❌ Tests Failed: ${this.testResults.failed}`);
    console.log(`📊 Success Rate: ${((this.testResults.passed / (this.testResults.passed + this.testResults.failed)) * 100).toFixed(1)}%`);
    
    if (this.testResults.errors.length > 0) {
      console.log(`\n❌ ERRORS FOUND:`);
      this.testResults.errors.forEach((error, index) => {
        console.log(`${index + 1}. ${error.endpoint || error.type} - ${error.error || error.status}`);
      });
    }
    
    console.log(`\n📋 DETAILED RESULTS:`);
    this.testResults.details.forEach((detail, index) => {
      const status = detail.passed ? '✅' : '❌';
      console.log(`${index + 1}. ${status} ${detail.description} (${detail.method} ${detail.endpoint}) - ${detail.note}`);
    });
    
    // Save results to file
    const fs = require('fs');
    const reportPath = `./comprehensive-test-report-${Date.now()}.json`;
    fs.writeFileSync(reportPath, JSON.stringify(this.testResults, null, 2));
    console.log(`\n💾 Detailed report saved to: ${reportPath}`);
  }
}

// Run tests if this file is executed directly
if (require.main === module) {
  const testSuite = new ComprehensiveTestSuite();
  testSuite.runAllTests().catch(console.error);
}

module.exports = ComprehensiveTestSuite;
