const http = require('http');
const https = require('https');
const logger = require('./logger');

class LoadBalancerService {
  constructor() {
    this.servers = [];
    this.currentIndex = 0;
    this.healthChecks = new Map();
    this.unhealthyServers = new Set();
    this.healthCheckInterval = 30000; // 30 seconds
    this.maxRetries = 3;
    this.timeout = 5000; // 5 seconds
  }

  // Add server to load balancer pool
  addServer(server) {
    const serverConfig = {
      host: server.host,
      port: server.port,
      protocol: server.protocol || 'http',
      weight: server.weight || 1,
      maxConnections: server.maxConnections || 1000,
      currentConnections: 0,
      healthy: true,
      lastHealthCheck: Date.now(),
      retries: 0
    };

    this.servers.push(serverConfig);
    this.healthChecks.set(serverConfig.id || `${serverConfig.host}:${serverConfig.port}`, serverConfig);
    
    logger.info(`Added server to load balancer: ${serverConfig.host}:${serverConfig.port}`);
    return serverConfig;
  }

  // Remove server from load balancer pool
  removeServer(host, port) {
    const serverId = `${host}:${port}`;
    const index = this.servers.findIndex(s => `${s.host}:${s.port}` === serverId);
    
    if (index !== -1) {
      this.servers.splice(index, 1);
      this.healthChecks.delete(serverId);
      this.unhealthyServers.delete(serverId);
      
      logger.info(`Removed server from load balancer: ${serverId}`);
      return true;
    }
    
    return false;
  }

  // Round-robin load balancing
  getServerRoundRobin() {
    const healthyServers = this.servers.filter(s => s.healthy && !this.unhealthyServers.has(`${s.host}:${s.port}`));
    
    if (healthyServers.length === 0) {
      throw new Error('No healthy servers available');
    }

    const server = healthyServers[this.currentIndex % healthyServers.length];
    this.currentIndex++;
    
    return server;
  }

  // Weighted round-robin load balancing
  getServerWeighted() {
    const healthyServers = this.servers.filter(s => s.healthy && !this.unhealthyServers.has(`${s.host}:${s.port}`));
    
    if (healthyServers.length === 0) {
      throw new Error('No healthy servers available');
    }

    // Calculate total weight
    const totalWeight = healthyServers.reduce((sum, server) => sum + server.weight, 0);
    let random = Math.random() * totalWeight;
    
    for (const server of healthyServers) {
      random -= server.weight;
      if (random <= 0) {
        return server;
      }
    }
    
    return healthyServers[0];
  }

  // Least connections load balancing
  getServerLeastConnections() {
    const healthyServers = this.servers.filter(s => s.healthy && !this.unhealthyServers.has(`${s.host}:${s.port}`));
    
    if (healthyServers.length === 0) {
      throw new Error('No healthy servers available');
    }

    return healthyServers.reduce((min, server) => 
      server.currentConnections < min.currentConnections ? server : min
    );
  }

  // IP hash load balancing (for sticky sessions)
  getServerByIpHash(clientIp) {
    const healthyServers = this.servers.filter(s => s.healthy && !this.unhealthyServers.has(`${s.host}:${s.port}`));
    
    if (healthyServers.length === 0) {
      throw new Error('No healthy servers available');
    }

    // Simple hash function
    let hash = 0;
    for (let i = 0; i < clientIp.length; i++) {
      hash = ((hash << 5) - hash) + clientIp.charCodeAt(i);
      hash = hash & hash; // Convert to 32-bit integer
    }
    
    const index = Math.abs(hash) % healthyServers.length;
    return healthyServers[index];
  }

  // Create proxy request
  async proxyRequest(req, res, server) {
    return new Promise((resolve, reject) => {
      const protocol = server.protocol === 'https' ? https : http;
      
      const options = {
        hostname: server.host,
        port: server.port,
        path: req.url,
        method: req.method,
        headers: {
          ...req.headers,
          'X-Forwarded-For': req.connection.remoteAddress,
          'X-Forwarded-Proto': req.protocol,
          'X-Forwarded-Host': req.get('host')
        },
        timeout: this.timeout
      };

      // Remove host header to avoid conflicts
      delete options.headers['host'];

      const proxyReq = protocol.request(options, (proxyRes) => {
        // Copy response headers
        res.writeHead(proxyRes.statusCode, proxyRes.headers);
        
        // Pipe response
        proxyRes.pipe(res);
        
        // Update server connection count
        server.currentConnections--;
        
        resolve({ success: true, server });
      });

      // Handle request errors
      proxyReq.on('error', (error) => {
        server.currentConnections--;
        
        logger.error('Proxy request error', {
          server: `${server.host}:${server.port}`,
          error: error.message
        });
        
        reject(error);
      });

      // Handle timeout
      proxyReq.on('timeout', () => {
        proxyReq.destroy();
        server.currentConnections--;
        
        reject(new Error('Request timeout'));
      });

      // Pipe request body
      req.pipe(proxyReq);
      
      // Update server connection count
      server.currentConnections++;
    });
  }

  // Main load balancer middleware
  createLoadBalancer(strategy = 'round-robin') {
    return async (req, res, next) => {
      try {
        let server;
        
        // Select server based on strategy
        switch (strategy) {
          case 'weighted':
            server = this.getServerWeighted();
            break;
          case 'least-connections':
            server = this.getServerLeastConnections();
            break;
          case 'ip-hash':
            server = this.getServerByIpHash(req.connection.remoteAddress);
            break;
          default:
            server = this.getServerRoundRobin();
        }

        // Check if server has reached max connections
        if (server.currentConnections >= server.maxConnections) {
          return res.status(503).json({
            error: 'Service Unavailable',
            message: 'Server at maximum capacity'
          });
        }

        // Proxy request to selected server
        await this.proxyRequest(req, res, server);
        
      } catch (error) {
        logger.error('Load balancer error', { error: error.message });
        
        if (error.message === 'No healthy servers available') {
          return res.status(503).json({
            error: 'Service Unavailable',
            message: 'No healthy servers available'
          });
        }
        
        return res.status(500).json({
          error: 'Internal Server Error',
          message: 'Load balancer error'
        });
      }
    };
  }

  // Health check for all servers
  async performHealthCheck() {
    const healthCheckPromises = this.servers.map(async (server) => {
      try {
        const protocol = server.protocol === 'https' ? https : http;
        
        const options = {
          hostname: server.host,
          port: server.port,
          path: '/api/health',
          method: 'GET',
          timeout: this.timeout
        };

        return new Promise((resolve) => {
          const healthReq = protocol.request(options, (healthRes) => {
            let data = '';
            
            healthRes.on('data', (chunk) => {
              data += chunk;
            });
            
            healthRes.on('end', () => {
              try {
                const healthData = JSON.parse(data);
                const isHealthy = healthRes.statusCode === 200 && healthData.status === 'healthy';
                
                this.updateServerHealth(server, isHealthy);
                resolve({ server, healthy: isHealthy, data: healthData });
              } catch (error) {
                this.updateServerHealth(server, false);
                resolve({ server, healthy: false, error: error.message });
              }
            });
          });

          healthReq.on('error', (error) => {
            this.updateServerHealth(server, false);
            resolve({ server, healthy: false, error: error.message });
          });

          healthReq.on('timeout', () => {
            healthReq.destroy();
            this.updateServerHealth(server, false);
            resolve({ server, healthy: false, error: 'Health check timeout' });
          });

          healthReq.end();
        });
        
      } catch (error) {
        this.updateServerHealth(server, false);
        return { server, healthy: false, error: error.message };
      }
    });

    const results = await Promise.all(healthCheckPromises);
    
    // Log health check results
    const healthyCount = results.filter(r => r.healthy).length;
    const totalCount = results.length;
    
    logger.info(`Health check completed: ${healthyCount}/${totalCount} servers healthy`);
    
    return results;
  }

  // Update server health status
  updateServerHealth(server, isHealthy) {
    const serverId = `${server.host}:${server.port}`;
    
    if (isHealthy) {
      server.healthy = true;
      server.retries = 0;
      this.unhealthyServers.delete(serverId);
    } else {
      server.retries++;
      
      if (server.retries >= this.maxRetries) {
        server.healthy = false;
        this.unhealthyServers.add(serverId);
        
        logger.warn(`Server marked as unhealthy: ${serverId} (retries: ${server.retries})`);
      }
    }
    
    server.lastHealthCheck = Date.now();
  }

  // Start continuous health checking
  startHealthChecks() {
    this.healthCheckTimer = setInterval(() => {
      this.performHealthCheck();
    }, this.healthCheckInterval);
    
    logger.info('Started continuous health checks');
  }

  // Stop health checking
  stopHealthChecks() {
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = null;
      
      logger.info('Stopped health checks');
    }
  }

  // Get load balancer statistics
  getStats() {
    const healthyServers = this.servers.filter(s => s.healthy && !this.unhealthyServers.has(`${s.host}:${s.port}`));
    const totalConnections = this.servers.reduce((sum, s) => sum + s.currentConnections, 0);
    
    return {
      totalServers: this.servers.length,
      healthyServers: healthyServers.length,
      unhealthyServers: this.unhealthyServers.size,
      totalConnections,
      averageConnections: totalConnections / this.servers.length,
      strategy: 'round-robin',
      healthCheckInterval: this.healthCheckInterval
    };
  }

  // Health check method
  async healthCheck() {
    try {
      const stats = this.getStats();
      
      return {
        status: stats.healthyServers > 0 ? 'healthy' : 'unhealthy',
        metrics: stats
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error.message
      };
    }
  }
}

module.exports = LoadBalancerService;
