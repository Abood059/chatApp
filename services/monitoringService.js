const client = require('prom-client');
const logger = require('../config/logger');

class MonitoringService {
  constructor({ redis, logger }) {
    this.redis = redis;
    this.logger = logger;
    this.metrics = new Map();
    this.alerts = new Map();
    this.thresholds = new Map();
    
    this.setupMetrics();
    this.setupDefaultThresholds();
  }

  // Setup Prometheus metrics
  setupMetrics() {
    // HTTP metrics
    this.httpRequestsTotal = new client.Counter({
      name: 'http_requests_total',
      help: 'Total number of HTTP requests',
      labelNames: ['method', 'route', 'status_code']
    });

    this.httpRequestDuration = new client.Histogram({
      name: 'http_request_duration_seconds',
      help: 'Duration of HTTP requests in seconds',
      labelNames: ['method', 'route'],
      buckets: [0.1, 0.3, 0.5, 0.7, 1, 3, 5, 7, 10]
    });

    this.httpConnectionsActive = new client.Gauge({
      name: 'http_connections_active',
      help: 'Number of active HTTP connections'
    });

    // WebSocket metrics
    this.websocketConnectionsActive = new client.Gauge({
      name: 'websocket_connections_active',
      help: 'Number of active WebSocket connections'
    });

    this.websocketMessagesTotal = new client.Counter({
      name: 'websocket_messages_total',
      help: 'Total number of WebSocket messages',
      labelNames: ['type', 'status']
    });

    // Database metrics
    this.databaseConnectionsActive = new client.Gauge({
      name: 'database_connections_active',
      help: 'Number of active database connections'
    });

    this.databaseQueryDuration = new client.Histogram({
      name: 'database_query_duration_seconds',
      help: 'Duration of database queries in seconds',
      labelNames: ['operation', 'collection'],
      buckets: [0.01, 0.05, 0.1, 0.5, 1, 2, 5]
    });

    // Redis metrics
    this.redisMemoryUsage = new client.Gauge({
      name: 'redis_memory_usage_bytes',
      help: 'Redis memory usage in bytes'
    });

    this.redisConnectionsActive = new client.Gauge({
      name: 'redis_connections_active',
      help: 'Number of active Redis connections'
    });

    // Application metrics
    this.activeUsers = new client.Gauge({
      name: 'active_users_total',
      help: 'Number of active users'
    });

    this.activeRooms = new client.Gauge({
      name: 'active_rooms_total',
      help: 'Number of active chat rooms'
    });

    this.messageRate = new client.Gauge({
      name: 'message_rate_per_second',
      help: 'Messages per second'
    });

    // Error metrics
    this.errorRate = new client.Gauge({
      name: 'error_rate_per_second',
      help: 'Errors per second'
    });

    this.alertsActive = new client.Gauge({
      name: 'alerts_active_total',
      help: 'Number of active alerts',
      labelNames: ['severity']
    });
  }

  // Setup default alert thresholds
  setupDefaultThresholds() {
    this.thresholds.set('response_time', { warning: 1000, critical: 3000 }); // ms
    this.thresholds.set('error_rate', { warning: 0.05, critical: 0.1 }); // 5%, 10%
    this.thresholds.set('memory_usage', { warning: 0.8, critical: 0.9 }); // 80%, 90%
    this.thresholds.set('cpu_usage', { warning: 0.7, critical: 0.9 }); // 70%, 90%
    this.thresholds.set('websocket_connections', { warning: 1000, critical: 2000 });
    this.thresholds.set('database_connections', { warning: 80, critical: 95 });
  }

  // Record HTTP request
  recordHttpRequest(req, res, duration) {
    const labels = {
      method: req.method,
      route: this.normalizeRoute(req.route?.path || req.path),
      status_code: res.statusCode.toString()
    };

    this.httpRequestsTotal.inc(labels);
    this.httpRequestDuration.observe(
      { method: req.method, route: labels.route },
      duration / 1000 // Convert to seconds
    );

    // Check for errors
    if (res.statusCode >= 400) {
      this.recordError('http_error', { status: res.statusCode });
    }
  }

  // Record WebSocket event
  recordWebSocketEvent(type, status = 'success') {
    this.websocketMessagesTotal.inc({ type, status });
  }

  // Record database operation
  recordDatabaseOperation(operation, collection, duration) {
    this.databaseQueryDuration.observe(
      { operation, collection },
      duration / 1000 // Convert to seconds
    );
  }

  // Record error
  recordError(type, metadata = {}) {
    this.errorRate.inc();
    
    // Log error with context
    this.logger.logError(new Error(`Monitoring: ${type}`), {
      type,
      metadata,
      timestamp: new Date().toISOString()
    });
  }

  // Update active users count
  updateActiveUsers(count) {
    this.activeUsers.set(count);
  }

  // Update active rooms count
  updateActiveRooms(count) {
    this.activeRooms.set(count);
  }

  // Update message rate
  updateMessageRate(rate) {
    this.messageRate.set(rate);
  }

  // Update system metrics
  async updateSystemMetrics() {
    try {
      // Get Redis metrics
      const redisInfo = await this.redis.client.info('memory', 'clients');
      const redisData = this.parseRedisInfo(redisInfo);
      
      this.redisMemoryUsage.set(redisData.used_memory || 0);
      this.redisConnectionsActive.set(redisData.connected_clients || 0);

      // Get database connection count (placeholder - would come from database service)
      this.databaseConnectionsActive.set(50); // Placeholder

      // Get WebSocket connections (placeholder - would come from WebSocket service)
      this.websocketConnectionsActive.set(100); // Placeholder

      // Check thresholds and create alerts
      await this.checkThresholds();
      
    } catch (error) {
      this.logger.logError(error, { operation: 'update-system-metrics' });
    }
  }

  // Check thresholds and create alerts
  async checkThresholds() {
    try {
      const metrics = await this.collectMetrics();
      
      for (const [metric, threshold] of this.thresholds) {
        const value = metrics[metric];
        
        if (value !== undefined) {
          if (value >= threshold.critical) {
            await this.createAlert('critical', metric, value, threshold);
          } else if (value >= threshold.warning) {
            await this.createAlert('warning', metric, value, threshold);
          } else {
            await this.clearAlert(metric);
          }
        }
      }
      
    } catch (error) {
      this.logger.logError(error, { operation: 'check-thresholds' });
    }
  }

  // Create alert
  async createAlert(severity, metric, value, threshold) {
    const alertKey = `alert:${metric}`;
    const existingAlert = this.alerts.get(alertKey);
    
    // Don't recreate existing alerts
    if (existingAlert && existingAlert.severity === severity) {
      return;
    }

    const alert = {
      id: alertKey,
      severity,
      metric,
      value,
      threshold,
      message: `${metric} is ${severity}: ${value} (threshold: ${threshold[severity]})`,
      timestamp: new Date().toISOString(),
      resolved: false
    };

    this.alerts.set(alertKey, alert);
    this.alertsActive.inc({ severity });
    
    // Store alert in Redis for persistence
    await this.redis.set(alertKey, JSON.stringify(alert), 3600); // 1 hour TTL
    
    // Log alert
    this.logger.warn('Alert created', alert);
    
    // Send notification (placeholder - would integrate with notification system)
    await this.sendNotification(alert);
  }

  // Clear alert
  async clearAlert(metric) {
    const alertKey = `alert:${metric}`;
    const existingAlert = this.alerts.get(alertKey);
    
    if (existingAlert && !existingAlert.resolved) {
      existingAlert.resolved = true;
      existingAlert.resolvedAt = new Date().toISOString();
      
      this.alertsActive.dec({ severity: existingAlert.severity });
      
      // Update in Redis
      await this.redis.set(alertKey, JSON.stringify(existingAlert), 3600);
      
      this.logger.info('Alert resolved', existingAlert);
      
      // Send notification
      await this.sendNotification(existingAlert);
    }
  }

  // Send notification (placeholder implementation)
  async sendNotification(alert) {
    // This would integrate with your notification system
    // Email, Slack, PagerDuty, etc.
    
    this.logger.info('Notification sent', {
      alert: alert.id,
      severity: alert.severity,
      message: alert.message
    });
  }

  // Collect all metrics
  async collectMetrics() {
    try {
      const metrics = {
        response_time: await this.getAverageResponseTime(),
        error_rate: await this.getErrorRate(),
        memory_usage: await this.getMemoryUsage(),
        cpu_usage: await this.getCpuUsage(),
        websocket_connections: this.websocketConnectionsActive.get(),
        database_connections: this.databaseConnectionsActive.get()
      };
      
      return metrics;
    } catch (error) {
      this.logger.logError(error, { operation: 'collect-metrics' });
      return {};
    }
  }

  // Get average response time
  async getAverageResponseTime() {
    try {
      const metrics = await this.httpRequestDuration.get();
      return metrics.values?.[0]?.value || 0;
    } catch (error) {
      return 0;
    }
  }

  // Get error rate
  async getErrorRate() {
    try {
      const totalRequests = await this.httpRequestsTotal.get();
      const errorRequests = totalRequests.values?.filter(v => v.labels.status_code.startsWith('4') || v.labels.status_code.startsWith('5')) || [];
      const total = totalRequests.values?.reduce((sum, v) => sum + v.value, 0) || 1;
      const errors = errorRequests.reduce((sum, v) => sum + v.value, 0);
      
      return errors / total;
    } catch (error) {
      return 0;
    }
  }

  // Get memory usage
  async getMemoryUsage() {
    try {
      const redisInfo = await this.redis.client.info('memory');
      const memoryData = this.parseRedisInfo(redisInfo);
      
      return memoryData.used_memory / memoryData.maxmemory || 0;
    } catch (error) {
      return 0;
    }
  }

  // Get CPU usage
  async getCpuUsage() {
    try {
      const redisInfo = await this.redis.client.info('cpu');
      const cpuData = this.parseRedisInfo(redisInfo);
      
      return (cpuData.used_cpu_sys || 0) / 100;
    } catch (error) {
      return 0;
    }
  }

  // Parse Redis INFO output
  parseRedisInfo(info) {
    const lines = info.split('\r\n');
    const result = {};
    
    for (const line of lines) {
      if (line.includes(':')) {
        const [key, value] = line.split(':');
        result[key] = isNaN(value) ? value : parseFloat(value);
      }
    }
    
    return result;
  }

  // Normalize route for metrics
  normalizeRoute(route) {
    if (!route) return 'unknown';
    
    // Replace dynamic parameters with placeholders
    return route
      .replace(/\/[a-f0-9]{24}/g, '/:id')
      .replace(/\/\d+/g, '/:number')
      .replace(/\/[^\/]+/g, '/:param');
  }

  // Get metrics endpoint
  getMetrics() {
    return client.register.metrics();
  }

  // Get health status
  async getHealthStatus() {
    try {
      const metrics = await this.collectMetrics();
      const activeAlerts = Array.from(this.alerts.values()).filter(a => !a.resolved);
      
      let status = 'healthy';
      if (activeAlerts.some(a => a.severity === 'critical')) {
        status = 'critical';
      } else if (activeAlerts.some(a => a.severity === 'warning')) {
        status = 'warning';
      }
      
      return {
        status,
        timestamp: new Date().toISOString(),
        metrics,
        alerts: activeAlerts,
        uptime: process.uptime()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error.message,
        timestamp: new Date().toISOString()
      };
    }
  }

  // Start monitoring
  startMonitoring(interval = 30000) { // 30 seconds
    this.monitoringInterval = setInterval(() => {
      this.updateSystemMetrics();
    }, interval);
    
    this.logger.info('Started monitoring service', { interval });
  }

  // Stop monitoring
  stopMonitoring() {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
      this.monitoringInterval = null;
      
      this.logger.info('Stopped monitoring service');
    }
  }

  // Health check
  async healthCheck() {
    try {
      const metrics = await this.collectMetrics();
      const activeAlerts = Array.from(this.alerts.values()).filter(a => !a.resolved).length;
      
      return {
        status: 'healthy',
        metrics: {
          ...metrics,
          activeAlerts,
          monitoringActive: !!this.monitoringInterval
        }
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error.message
      };
    }
  }
}

module.exports = MonitoringService;
