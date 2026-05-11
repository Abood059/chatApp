const WebSocket = require('ws');
const axios = require('axios');
const { performance } = require('perf_hooks');

class LoadTestSuite {
  constructor(options = {}) {
    this.baseURL = options.baseURL || 'http://localhost:3000';
    this.wsURL = options.wsURL || 'ws://localhost:3000';
    this.concurrentUsers = options.concurrentUsers || 100;
    this.testDuration = options.testDuration || 60000; // 1 minute
    this.rampUpTime = options.rampUpTime || 10000; // 10 seconds
    this.results = {
      requests: [],
      websockets: [],
      errors: [],
      metrics: {}
    };
  }

  // Run complete load test suite
  async runLoadTest() {
    console.log('🚀 Starting Load Test Suite');
    console.log(`📊 Configuration: ${this.concurrentUsers} users, ${this.testDuration/1000}s duration`);
    
    const startTime = performance.now();
    
    try {
      // Phase 1: Authentication Load Test
      await this.testAuthenticationLoad();
      
      // Phase 2: API Load Test
      await this.testAPILoad();
      
      // Phase 3: WebSocket Load Test
      await this.testWebSocketLoad();
      
      // Phase 4: Mixed Load Test
      await this.testMixedLoad();
      
      // Phase 5: Stress Test
      await this.testStressScenarios();
      
      const endTime = performance.now();
      const totalTime = endTime - startTime;
      
      // Generate comprehensive report
      this.generateReport(totalTime);
      
    } catch (error) {
      console.error('❌ Load test failed:', error);
      this.results.errors.push({
        type: 'suite_error',
        error: error.message,
        timestamp: new Date().toISOString()
      });
    }
  }

  // Test authentication under load
  async testAuthenticationLoad() {
    console.log('\n🔐 Testing Authentication Load...');
    
    const promises = [];
    const startTime = performance.now();
    
    for (let i = 0; i < this.concurrentUsers; i++) {
      const delay = (i / this.concurrentUsers) * this.rampUpTime;
      
      promises.push(
        this.delay(delay).then(() => 
          this.simulateUserLogin(`loadtest${i}`, 'tenant1')
        )
      );
    }
    
    const results = await Promise.allSettled(promises);
    const endTime = performance.now();
    
    this.analyzeAuthResults(results, endTime - startTime);
  }

  // Test API endpoints under load
  async testAPILoad() {
    console.log('\n📡 Testing API Load...');
    
    const promises = [];
    const startTime = performance.now();
    
    // Test different API endpoints
    const endpoints = [
      { method: 'GET', path: '/api/chat/rooms' },
      { method: 'GET', path: '/api/chat/rooms/test_room/messages' },
      { method: 'POST', path: '/api/chat/rooms', data: { name: `test_room_${Date.now()}` } }
    ];
    
    for (let i = 0; i < this.concurrentUsers; i++) {
      const delay = (i / this.concurrentUsers) * this.rampUpTime;
      
      promises.push(
        this.delay(delay).then(() => 
          this.simulateAPIRequests(endpoints, 10) // 10 requests per user
        )
      );
    }
    
    const results = await Promise.allSettled(promises);
    const endTime = performance.now();
    
    this.analyzeAPIResults(results, endTime - startTime);
  }

  // Test WebSocket connections under load
  async testWebSocketLoad() {
    console.log('\n🔌 Testing WebSocket Load...');
    
    const promises = [];
    const startTime = performance.now();
    
    for (let i = 0; i < this.concurrentUsers; i++) {
      const delay = (i / this.concurrentUsers) * this.rampUpTime;
      
      promises.push(
        this.delay(delay).then(() => 
          this.simulateWebSocketConnection(`loadtest${i}`, 'tenant1')
        )
      );
    }
    
    const results = await Promise.allSettled(promises);
    const endTime = performance.now();
    
    this.analyzeWebSocketResults(results, endTime - startTime);
  }

  // Test mixed load (API + WebSocket)
  async testMixedLoad() {
    console.log('\n🔄 Testing Mixed Load...');
    
    const promises = [];
    const startTime = performance.now();
    
    for (let i = 0; i < this.concurrentUsers; i++) {
      const delay = (i / this.concurrentUsers) * this.rampUpTime;
      
      promises.push(
        this.delay(delay).then(() => 
          this.simulateMixedActivity(`loadtest${i}`, 'tenant1')
        )
      );
    }
    
    const results = await Promise.allSettled(promises);
    const endTime = performance.now();
    
    this.analyzeMixedResults(results, endTime - startTime);
  }

  // Test stress scenarios
  async testStressScenarios() {
    console.log('\n💥 Testing Stress Scenarios...');
    
    // Scenario 1: Burst load
    await this.testBurstLoad();
    
    // Scenario 2: Sustained high load
    await this.testSustainedLoad();
    
    // Scenario 3: Resource exhaustion
    await this.testResourceExhaustion();
  }

  // Simulate user login
  async simulateUserLogin(username, tenant) {
    const startTime = performance.now();
    
    try {
      const response = await axios.post(`${this.baseURL}/api/auth/login`, {
        tenantName: tenant,
        username: username,
        password: 'password123'
      }, {
        timeout: 5000,
        validateStatus: () => true // Don't throw on HTTP errors
      });
      
      const endTime = performance.now();
      
      this.results.requests.push({
        type: 'auth',
        username,
        status: response.status,
        responseTime: endTime - startTime,
        success: response.status === 200,
        timestamp: new Date().toISOString()
      });
      
      return response.data;
      
    } catch (error) {
      const endTime = performance.now();
      
      this.results.errors.push({
        type: 'auth_error',
        username,
        error: error.message,
        responseTime: endTime - startTime,
        timestamp: new Date().toISOString()
      });
      
      throw error;
    }
  }

  // Simulate API requests
  async simulateAPIRequests(endpoints, requestsPerUser) {
    const promises = [];
    
    for (let i = 0; i < requestsPerUser; i++) {
      const endpoint = endpoints[i % endpoints.length];
      
      promises.push(
        this.makeAPIRequest(endpoint)
      );
    }
    
    return Promise.allSettled(promises);
  }

  // Make individual API request
  async makeAPIRequest(endpoint) {
    const startTime = performance.now();
    
    try {
      const config = {
        method: endpoint.method,
        url: `${this.baseURL}${endpoint.path}`,
        timeout: 5000,
        validateStatus: () => true
      };
      
      if (endpoint.data) {
        config.data = endpoint.data;
        config.headers = { 'Content-Type': 'application/json' };
      }
      
      const response = await axios(config);
      const endTime = performance.now();
      
      this.results.requests.push({
        type: 'api',
        method: endpoint.method,
        path: endpoint.path,
        status: response.status,
        responseTime: endTime - startTime,
        success: response.status < 400,
        timestamp: new Date().toISOString()
      });
      
    } catch (error) {
      const endTime = performance.now();
      
      this.results.errors.push({
        type: 'api_error',
        method: endpoint.method,
        path: endpoint.path,
        error: error.message,
        responseTime: endTime - startTime,
        timestamp: new Date().toISOString()
      });
    }
  }

  // Simulate WebSocket connection
  async simulateWebSocketConnection(username, tenant) {
    const startTime = performance.now();
    
    try {
      // First authenticate to get token
      const authResult = await this.simulateUserLogin(username, tenant);
      const token = authResult.token;
      
      // Connect WebSocket
      const ws = new WebSocket(`${this.wsURL}?token=${token}`);
      
      ws.on('open', () => {
        const endTime = performance.now();
        
        this.results.websockets.push({
          username,
          status: 'connected',
          connectionTime: endTime - startTime,
          timestamp: new Date().toISOString()
        });
        
        // Simulate activity
        this.simulateWebSocketActivity(ws, username);
      });
      
      ws.on('error', (error) => {
        const endTime = performance.now();
        
        this.results.errors.push({
          type: 'websocket_error',
          username,
          error: error.message,
          connectionTime: endTime - startTime,
          timestamp: new Date().toISOString()
        });
      });
      
      return new Promise((resolve) => {
        setTimeout(resolve, this.testDuration);
      });
      
    } catch (error) {
      const endTime = performance.now();
      
      this.results.errors.push({
        type: 'websocket_connection_error',
        username,
        error: error.message,
        connectionTime: endTime - startTime,
        timestamp: new Date().toISOString()
      });
    }
  }

  // Simulate WebSocket activity
  simulateWebSocketActivity(ws, username) {
    const messageInterval = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'send_message',
          data: {
            roomId: 'test_room',
            content: `Test message from ${username} at ${Date.now()}`
          }
        }));
      } else {
        clearInterval(messageInterval);
      }
    }, Math.random() * 5000 + 2000); // 2-7 seconds between messages
    
    // Clean up after test duration
    setTimeout(() => {
      clearInterval(messageInterval);
      ws.close();
    }, this.testDuration);
  }

  // Simulate mixed activity
  async simulateMixedActivity(username, tenant) {
    try {
      // Authenticate
      const authResult = await this.simulateUserLogin(username, tenant);
      
      // Make API calls
      await this.simulateAPIRequests([
        { method: 'GET', path: '/api/chat/rooms' },
        { method: 'GET', path: '/api/auth/profile' }
      ], 5);
      
      // Connect WebSocket
      await this.simulateWebSocketConnection(username, tenant);
      
    } catch (error) {
      this.results.errors.push({
        type: 'mixed_activity_error',
        username,
        error: error.message,
        timestamp: new Date().toISOString()
      });
    }
  }

  // Test burst load scenario
  async testBurstLoad() {
    console.log('  💥 Burst Load Test...');
    
    const burstSize = Math.floor(this.concurrentUsers * 0.3); // 30% of users at once
    const promises = [];
    
    for (let i = 0; i < burstSize; i++) {
      promises.push(this.simulateUserLogin(`burst${i}`, 'tenant1'));
    }
    
    const startTime = performance.now();
    const results = await Promise.allSettled(promises);
    const endTime = performance.now();
    
    this.analyzeBurstResults(results, endTime - startTime);
  }

  // Test sustained load scenario
  async testSustainedLoad() {
    console.log('  ⏱️ Sustained Load Test...');
    
    const duration = 30000; // 30 seconds
    const interval = 1000; // 1 second
    const usersPerSecond = Math.floor(this.concurrentUsers / 10);
    
    const startTime = performance.now();
    let elapsed = 0;
    
    while (elapsed < duration) {
      const promises = [];
      
      for (let i = 0; i < usersPerSecond; i++) {
        promises.push(
          this.makeAPIRequest({
            method: 'GET',
            path: '/api/chat/rooms'
          })
        );
      }
      
      await Promise.allSettled(promises);
      
      await this.delay(interval);
      elapsed += interval;
    }
    
    const endTime = performance.now();
    this.analyzeSustainedResults(endTime - startTime);
  }

  // Test resource exhaustion
  async testResourceExhaustion() {
    console.log('  🚫 Resource Exhaustion Test...');
    
    // Test with extremely large payload
    try {
      await axios.post(`${this.baseURL}/api/chat/rooms`, {
        name: 'x'.repeat(10000) // Very long name
      }, {
        timeout: 10000,
        validateStatus: () => true
      });
    } catch (error) {
      this.results.errors.push({
        type: 'resource_exhaustion',
        error: error.message,
        timestamp: new Date().toISOString()
      });
    }
    
    // Test with rapid requests
    const rapidPromises = [];
    for (let i = 0; i < 100; i++) {
      rapidPromises.push(
        this.makeAPIRequest({
          method: 'GET',
          path: '/api/chat/rooms'
        })
      );
    }
    
    await Promise.allSettled(rapidPromises);
  }

  // Analyze authentication results
  analyzeAuthResults(results, duration) {
    const successful = results.filter(r => r.status === 'fulfilled').length;
    const failed = results.filter(r => r.status === 'rejected').length;
    const successRate = (successful / results.length) * 100;
    
    console.log(`  ✅ Auth: ${successful}/${results.length} successful (${successRate.toFixed(1)}%)`);
    console.log(`  ⏱️ Avg Response Time: ${this.calculateAvgResponseTime('auth')}ms`);
    
    this.results.metrics.auth = {
      total: results.length,
      successful,
      failed,
      successRate,
      avgResponseTime: this.calculateAvgResponseTime('auth'),
      duration
    };
  }

  // Analyze API results
  analyzeAPIResults(results, duration) {
    const successful = results.filter(r => r.status === 'fulfilled').length;
    const failed = results.filter(r => r.status === 'rejected').length;
    const successRate = (successful / results.length) * 100;
    
    console.log(`  ✅ API: ${successful}/${results.length} successful (${successRate.toFixed(1)}%)`);
    console.log(`  ⏱️ Avg Response Time: ${this.calculateAvgResponseTime('api')}ms`);
    
    this.results.metrics.api = {
      total: results.length,
      successful,
      failed,
      successRate,
      avgResponseTime: this.calculateAvgResponseTime('api'),
      duration
    };
  }

  // Analyze WebSocket results
  analyzeWebSocketResults(results, duration) {
    const successful = results.filter(r => r.status === 'fulfilled').length;
    const failed = results.filter(r => r.status === 'rejected').length;
    const successRate = (successful / results.length) * 100;
    
    console.log(`  ✅ WebSocket: ${successful}/${results.length} connected (${successRate.toFixed(1)}%)`);
    console.log(`  ⏱️ Avg Connection Time: ${this.calculateAvgConnectionTime()}ms`);
    
    this.results.metrics.websocket = {
      total: results.length,
      successful,
      failed,
      successRate,
      avgConnectionTime: this.calculateAvgConnectionTime(),
      duration
    };
  }

  // Analyze mixed results
  analyzeMixedResults(results, duration) {
    const successful = results.filter(r => r.status === 'fulfilled').length;
    const failed = results.filter(r => r.status === 'rejected').length;
    const successRate = (successful / results.length) * 100;
    
    console.log(`  ✅ Mixed: ${successful}/${results.length} successful (${successRate.toFixed(1)}%)`);
    
    this.results.metrics.mixed = {
      total: results.length,
      successful,
      failed,
      successRate,
      duration
    };
  }

  // Analyze burst results
  analyzeBurstResults(results, duration) {
    const successful = results.filter(r => r.status === 'fulfilled').length;
    const failed = results.filter(r => r.status === 'rejected').length;
    const successRate = (successful / results.length) * 100;
    
    console.log(`    ✅ Burst: ${successful}/${results.length} successful (${successRate.toFixed(1)}%)`);
    
    this.results.metrics.burst = {
      total: results.length,
      successful,
      failed,
      successRate,
      duration
    };
  }

  // Analyze sustained results
  analyzeSustainedResults(duration) {
    const sustainedRequests = this.results.requests.filter(r => 
      new Date(r.timestamp) > new Date(Date.now() - duration)
    );
    
    const requestsPerSecond = sustainedRequests.length / (duration / 1000);
    
    console.log(`    📈 Sustained: ${requestsPerSecond.toFixed(1)} requests/sec`);
    
    this.results.metrics.sustained = {
      totalRequests: sustainedRequests.length,
      requestsPerSecond,
      duration
    };
  }

  // Calculate average response time
  calculateAvgResponseTime(type) {
    const requests = this.results.requests.filter(r => r.type === type && r.success);
    if (requests.length === 0) return 0;
    
    const totalTime = requests.reduce((sum, r) => sum + r.responseTime, 0);
    return totalTime / requests.length;
  }

  // Calculate average connection time
  calculateAvgConnectionTime() {
    const connections = this.results.websockets.filter(w => w.status === 'connected');
    if (connections.length === 0) return 0;
    
    const totalTime = connections.reduce((sum, w) => sum + w.connectionTime, 0);
    return totalTime / connections.length;
  }

  // Generate comprehensive report
  generateReport(totalTime) {
    console.log('\n📊 LOAD TEST REPORT');
    console.log('==================');
    
    console.log('\n🎯 OVERALL METRICS');
    console.log(`Total Test Duration: ${(totalTime/1000).toFixed(1)}s`);
    console.log(`Total Requests: ${this.results.requests.length}`);
    console.log(`Total Errors: ${this.results.errors.length}`);
    console.log(`WebSocket Connections: ${this.results.websockets.length}`);
    
    // Calculate overall success rate
    const totalOperations = this.results.requests.length + this.results.websockets.length;
    const successfulRequests = this.results.requests.filter(r => r.success).length;
    const successfulConnections = this.results.websockets.filter(w => w.status === 'connected').length;
    const overallSuccessRate = ((successfulRequests + successfulConnections) / totalOperations) * 100;
    
    console.log(`Overall Success Rate: ${overallSuccessRate.toFixed(1)}%`);
    
    // Performance metrics
    console.log('\n⚡ PERFORMANCE METRICS');
    const allResponseTimes = this.results.requests.map(r => r.responseTime);
    const avgResponseTime = allResponseTimes.reduce((sum, t) => sum + t, 0) / allResponseTimes.length;
    const maxResponseTime = Math.max(...allResponseTimes);
    const minResponseTime = Math.min(...allResponseTimes);
    
    console.log(`Average Response Time: ${avgResponseTime.toFixed(1)}ms`);
    console.log(`Max Response Time: ${maxResponseTime}ms`);
    console.log(`Min Response Time: ${minResponseTime}ms`);
    
    // Error analysis
    console.log('\n❌ ERROR ANALYSIS');
    const errorTypes = {};
    this.results.errors.forEach(error => {
      errorTypes[error.type] = (errorTypes[error.type] || 0) + 1;
    });
    
    Object.entries(errorTypes).forEach(([type, count]) => {
      console.log(`${type}: ${count}`);
    });
    
    // Recommendations
    console.log('\n💡 RECOMMENDATIONS');
    this.generateRecommendations();
    
    // Save detailed results
    this.saveResults();
  }

  // Generate recommendations based on results
  generateRecommendations() {
    const avgResponseTime = this.calculateAvgResponseTime('api');
    const successRate = this.results.metrics.api?.successRate || 0;
    
    if (avgResponseTime > 1000) {
      console.log('⚠️ High response times detected - consider adding caching or database optimization');
    }
    
    if (successRate < 95) {
      console.log('⚠️ Low success rate - check error handling and rate limiting');
    }
    
    if (this.results.errors.length > this.results.requests.length * 0.05) {
      console.log('⚠️ High error rate - review system capacity and error handling');
    }
    
    const wsSuccessRate = this.results.metrics.websocket?.successRate || 0;
    if (wsSuccessRate < 90) {
      console.log('⚠️ WebSocket connection issues - check WebSocket server capacity');
    }
  }

  // Save results to file
  saveResults() {
    const fs = require('fs');
    const resultsPath = `./load-test-results-${Date.now()}.json`;
    
    fs.writeFileSync(resultsPath, JSON.stringify(this.results, null, 2));
    console.log(`\n💾 Detailed results saved to: ${resultsPath}`);
  }

  // Utility delay function
  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Run load test if this file is executed directly
if (require.main === module) {
  const options = {
    baseURL: process.env.BASE_URL || 'http://localhost:3000',
    wsURL: process.env.WS_URL || 'ws://localhost:3000',
    concurrentUsers: parseInt(process.env.CONCURRENT_USERS) || 100,
    testDuration: parseInt(process.env.TEST_DURATION) || 60000,
    rampUpTime: parseInt(process.env.RAMP_UP_TIME) || 10000
  };
  
  const loadTest = new LoadTestSuite(options);
  loadTest.runLoadTest().catch(console.error);
}

module.exports = LoadTestSuite;
