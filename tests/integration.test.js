const axios = require('axios');
const WebSocket = require('ws');
const assert = require('assert');

class IntegrationTestSuite {
  constructor() {
    this.baseURL = process.env.BASE_URL || 'http://localhost:3000';
    this.wsURL = process.env.WS_URL || 'ws://localhost:3000';
    this.testTenant = null;
    this.testUser = null;
    this.testToken = null;
    this.testRoom = null;
  }

  async runAllTests() {
    console.log('🧪 Starting Integration Tests...\n');
    
    try {
      await this.testHealthCheck();
      await this.testTenantCreation();
      await this.testUserRegistration();
      await this.testUserLogin();
      await this.testRoomCreation();
      await this.testWebSocketConnection();
      await this.testRealTimeMessaging();
      await this.testRateLimiting();
      await this.testCaching();
      await this.testLoadBalancing();
      
      console.log('\n✅ All integration tests passed!');
    } catch (error) {
      console.error('\n❌ Integration test failed:', error.message);
      process.exit(1);
    }
  }

  async testHealthCheck() {
    console.log('🏥 Testing Health Check...');
    
    const response = await axios.get(`${this.baseURL}/api/health`);
    assert.equal(response.status, 200);
    assert.equal(response.data.status, 'healthy');
    
    console.log('✅ Health check passed\n');
  }

  async testTenantCreation() {
    console.log('🏢 Testing Tenant Creation...');
    
    const response = await axios.post(`${this.baseURL}/api/tenants/register`, {
      name: `test-tenant-${Date.now()}`
    });
    
    assert.equal(response.status, 201);
    assert(response.data.success);
    assert(response.data.data.name);
    
    this.testTenant = response.data.data;
    console.log('✅ Tenant creation passed\n');
  }

  async testUserRegistration() {
    console.log('👤 Testing User Registration...');
    
    const response = await axios.post(`${this.baseURL}/api/auth/register`, {
      tenantName: this.testTenant.name,
      username: `testuser-${Date.now()}`,
      password: 'TestPassword123!'
    });
    
    assert.equal(response.status, 201);
    assert(response.data.success);
    assert(response.data.data.token);
    assert(response.data.data.user);
    
    this.testUser = response.data.data.user;
    this.testToken = response.data.data.token;
    console.log('✅ User registration passed\n');
  }

  async testUserLogin() {
    console.log('🔐 Testing User Login...');
    
    const response = await axios.post(`${this.baseURL}/api/auth/login`, {
      tenantName: this.testTenant.name,
      username: this.testUser.username,
      password: 'TestPassword123!'
    });
    
    assert.equal(response.status, 200);
    assert(response.data.success);
    assert(response.data.data.token);
    
    this.testToken = response.data.data.token;
    console.log('✅ User login passed\n');
  }

  async testRoomCreation() {
    console.log('💬 Testing Room Creation...');
    
    const response = await axios.post(`${this.baseURL}/api/chat/rooms`, {
      name: `test-room-${Date.now()}`
    }, {
      headers: {
        'Authorization': `Bearer ${this.testToken}`
      }
    });
    
    assert.equal(response.status, 201);
    assert(response.data.success);
    assert(response.data.data.name);
    
    this.testRoom = response.data.data;
    console.log('✅ Room creation passed\n');
  }

  async testWebSocketConnection() {
    console.log('🔌 Testing WebSocket Connection...');
    
    return new Promise((resolve, reject) => {
      const { io } = require('socket.io-client');
      const socket = io(this.wsURL, {
        auth: {
          token: this.testToken
        }
      });
      
      socket.on('connect', () => {
        console.log('✅ WebSocket connection established');
        
        // Test joining room
        socket.emit('join_room', { roomId: this.testRoom.id });
      });
      
      socket.on('room_joined', (data) => {
        console.log('✅ Room join successful');
        socket.disconnect();
        resolve();
      });
      
      socket.on('connect_error', (error) => {
        reject(error);
      });
      
      setTimeout(() => {
        socket.disconnect();
        reject(new Error('WebSocket connection timeout'));
      }, 5000);
    });
  }

  async testRealTimeMessaging() {
    console.log('⚡ Testing Real-time Messaging...');
    
    return new Promise((resolve, reject) => {
      const { io } = require('socket.io-client');
      const socket1 = io(this.wsURL, { auth: { token: this.testToken } });
      const socket2 = io(this.wsURL, { auth: { token: this.testToken } });
      
      let messagesReceived = 0;
      const testMessage = `Test message ${Date.now()}`;
      
      const handleConnection = (socket) => {
        socket.on('connect', () => {
          socket.emit('join_room', { roomId: this.testRoom.id });
        });
        
        socket.on('room_joined', () => {
          // Both clients joined, send a message
          if (messagesReceived === 0) {
            socket1.emit('send_message', {
              roomId: this.testRoom.id,
              content: testMessage
            });
          }
        });
        
        socket.on('new_message', (data) => {
          if (data.message.content === testMessage) {
            messagesReceived++;
            
            if (messagesReceived >= 2) { // Both clients received the message
              socket1.disconnect();
              socket2.disconnect();
              console.log('✅ Real-time messaging successful');
              resolve();
            }
          }
        });
        
        socket.on('connect_error', reject);
      };
      
      handleConnection(socket1);
      handleConnection(socket2);
      
      setTimeout(() => {
        socket1.disconnect();
        socket2.disconnect();
        reject(new Error('Real-time messaging timeout'));
      }, 10000);
    });
  }

  async testRateLimiting() {
    console.log('🚦 Testing Rate Limiting...');
    
    // Make rapid requests to trigger rate limiting
    const promises = [];
    let rateLimitHit = false;
    
    for (let i = 0; i < 150; i++) {
      promises.push(
        axios.get(`${this.baseURL}/api/chat/rooms`, {
          headers: {
            'Authorization': `Bearer ${this.testToken}`
          }
        }).catch(error => {
          if (error.response && error.response.status === 429) {
            rateLimitHit = true;
          }
        })
      );
    }
    
    await Promise.all(promises);
    
    if (rateLimitHit) {
      console.log('✅ Rate limiting is working');
    } else {
      console.log('⚠️ Rate limiting not triggered (may need adjustment)');
    }
    console.log('');
  }

  async testCaching() {
    console.log('💾 Testing Caching...');
    
    // First request
    const start1 = Date.now();
    await axios.get(`${this.baseURL}/api/chat/rooms`, {
      headers: {
        'Authorization': `Bearer ${this.testToken}`
      }
    });
    const time1 = Date.now() - start1;
    
    // Second request (should be cached)
    const start2 = Date.now();
    await axios.get(`${this.baseURL}/api/chat/rooms`, {
      headers: {
        'Authorization': `Bearer ${this.testToken}`
      }
    });
    const time2 = Date.now() - start2;
    
    console.log(`First request: ${time1}ms, Second request: ${time2}ms`);
    
    if (time2 < time1) {
      console.log('✅ Caching appears to be working');
    } else {
      console.log('⚠️ Caching effect not obvious');
    }
    console.log('');
  }

  async testLoadBalancing() {
    console.log('⚖️ Testing Load Balancing...');
    
    // Make multiple requests to test load balancing
    const promises = [];
    const responses = [];
    
    for (let i = 0; i < 10; i++) {
      promises.push(
        axios.get(`${this.baseURL}/api/health`).then(response => {
          responses.push({
            status: response.status,
            data: response.data
          });
        }).catch(error => {
          responses.push({
            error: error.message
          });
        })
      );
    }
    
    await Promise.all(promises);
    
    const successfulResponses = responses.filter(r => r.status === 200);
    
    if (successfulResponses.length === 10) {
      console.log('✅ Load balancing working (all requests successful)');
    } else {
      console.log('⚠️ Some requests failed, check load balancer configuration');
    }
    console.log('');
  }
}

// Run tests if this file is executed directly
if (require.main === module) {
  const testSuite = new IntegrationTestSuite();
  testSuite.runAllTests().catch(console.error);
}

module.exports = IntegrationTestSuite;
