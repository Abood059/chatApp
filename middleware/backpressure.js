const logger = require('../config/logger');

class BackpressureService {
  constructor({ redis, logger }) {
    this.redis = redis;
    this.logger = logger;
    this.queues = new Map();
    this.limits = new Map();
    this.metrics = new Map();
  }

  // Create backpressure middleware
  createBackpressure(options = {}) {
    const {
      keyGenerator = (req) => `${req.tenantId}:${req.userId}`,
      maxQueueSize = 100,
      maxProcessingTime = 5000, // 5 seconds
      maxConcurrency = 10,
      priorityLevels = 3,
      dropPolicy = 'tail' // 'head', 'tail', 'random'
    } = options;

    return async (req, res, next) => {
      try {
        const key = keyGenerator(req);
        const queueKey = `bp:queue:${key}`;
        
        // Get current queue size
        const queueSize = await this.redis.llen(queueKey);
        
        // Check if queue is full
        if (queueSize >= maxQueueSize) {
          await this.handleQueueFull(req, res, queueKey, dropPolicy);
          return;
        }

        // Check concurrent processing limit
        const processingKey = `bp:processing:${key}`;
        const processingCount = await this.redis.get(processingKey) || 0;
        
        if (processingCount >= maxConcurrency) {
          // Queue the request
          await this.queueRequest(req, res, queueKey, priorityLevels);
          return;
        }

        // Process immediately
        await this.processRequest(req, res, next, processingKey, maxProcessingTime);
        
      } catch (error) {
        this.logger.logError(error, { operation: 'backpressure-middleware', key: keyGenerator(req) });
        return next(); // Allow request on error
      }
    };
  }

  // Create throttling middleware
  createThrottler(options = {}) {
    const {
      keyGenerator = (req) => req.ip,
      requestsPerSecond = 10,
      burstSize = 20,
      windowSize = 60000, // 1 minute
      adaptive = true
    } = options;

    return async (req, res, next) => {
      try {
        const key = keyGenerator(req);
        const now = Date.now();
        
        if (adaptive) {
          await this.adaptiveThrottle(req, res, next, key, requestsPerSecond, burstSize, windowSize, now);
        } else {
          await this.fixedThrottle(req, res, next, key, requestsPerSecond, burstSize, windowSize, now);
        }
        
      } catch (error) {
        this.logger.logError(error, { operation: 'throttler-middleware', key: keyGenerator(req) });
        return next();
      }
    };
  }

  // Fixed rate throttling
  async fixedThrottle(req, res, next, key, requestsPerSecond, burstSize, windowSize, now) {
    const bucketKey = `throttle:bucket:${key}`;
    const windowKey = `throttle:window:${key}`;
    
    // Get current token count
    let tokens = await this.redis.get(bucketKey) || burstSize;
    let lastRefill = await this.redis.get(`${bucketKey}:refill`) || now;
    
    // Refill tokens based on time passed
    const timePassed = now - lastRefill;
    const tokensToAdd = Math.floor((timePassed / 1000) * requestsPerSecond);
    tokens = Math.min(burstSize, tokens + tokensToAdd);
    
    // Check window limit
    await this.redis.zremrangebyscore(windowKey, 0, now - windowSize);
    const windowCount = await this.redis.zcard(windowKey);
    
    if (tokens >= 1 && windowCount < burstSize) {
      // Consume token
      tokens -= 1;
      await this.redis.set(bucketKey, tokens);
      await this.redis.set(`${bucketKey}:refill`, now);
      await this.redis.expire(bucketKey, 120);
      await this.redis.expire(`${bucketKey}:refill`, 120);
      
      // Add to window
      await this.redis.zadd(windowKey, now, `${now}-${Math.random()}`);
      await this.redis.expire(windowKey, Math.ceil(windowSize * 2 / 1000));
      
      // Add headers
      res.set({
        'X-RateLimit-Limit': requestsPerSecond,
        'X-RateLimit-Remaining': Math.floor(tokens),
        'X-RateLimit-Reset': new Date(now + 1000).toISOString()
      });
      
      return next();
    } else {
      return this.sendThrottleResponse(res, {
        limit: requestsPerSecond,
        remaining: 0,
        resetTime: now + windowSize,
        retryAfter: Math.ceil(windowSize / 1000)
      });
    }
  }

  // Adaptive throttling based on system load
  async adaptiveThrottle(req, res, next, key, baseRequestsPerSecond, burstSize, windowSize, now) {
    // Get system load
    const systemLoad = await this.getSystemLoad();
    
    // Adjust rate based on load
    let adjustedRate = baseRequestsPerSecond;
    if (systemLoad.cpu > 0.8) {
      adjustedRate = Math.max(1, baseRequestsPerSecond * 0.5);
    } else if (systemLoad.cpu > 0.6) {
      adjustedRate = Math.max(2, baseRequestsPerSecond * 0.7);
    } else if (systemLoad.cpu < 0.3) {
      adjustedRate = Math.min(baseRequestsPerSecond * 1.5, burstSize);
    }
    
    return this.fixedThrottle(req, res, next, key, adjustedRate, burstSize, windowSize, now);
  }

  // Handle queue full scenario
  async handleQueueFull(req, res, queueKey, dropPolicy) {
    const queueLength = await this.redis.llen(queueKey);
    
    switch (dropPolicy) {
      case 'head':
        // Drop oldest request
        await this.redis.lpop(queueKey);
        this.logger.warn('Dropped oldest request due to full queue', { queueLength });
        break;
        
      case 'tail':
        // Reject current request
        return res.status(429).json({
          error: 'Queue Full',
          message: 'Server is busy, please try again later',
          queuePosition: queueLength,
          retryAfter: 5
        });
        
      case 'random':
        // Randomly drop 10% of requests
        if (Math.random() < 0.1) {
          return res.status(429).json({
            error: 'Request Dropped',
            message: 'Request randomly dropped due to high load',
            retryAfter: 1
          });
        }
        break;
    }
    
    // Try to queue the request
    await this.queueRequest(req, res, queueKey, 3);
  }

  // Queue request with priority
  async queueRequest(req, res, queueKey, priorityLevels) {
    try {
      const priority = this.calculatePriority(req, priorityLevels);
      const queueData = {
        req: {
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: req.body
        },
        timestamp: Date.now(),
        priority
      };
      
      // Add to priority queue (using Redis sorted set)
      const score = (priorityLevels - priority) * 1000000 + Date.now();
      await this.redis.zadd(queueKey, score, JSON.stringify(queueData));
      await this.redis.expire(queueKey, 300); // 5 minutes TTL
      
      // Send queued response
      res.status(202).json({
        message: 'Request queued for processing',
        priority,
        queuePosition: await this.redis.zcard(queueKey),
        estimatedWait: this.calculateEstimatedWait(queueKey, priorityLevels)
      });
      
      // Process queue asynchronously
      this.processQueue(queueKey, priorityLevels);
      
    } catch (error) {
      this.logger.logError(error, { operation: 'queue-request', queueKey });
      res.status(500).json({
        error: 'Queuing Failed',
        message: 'Failed to queue request'
      });
    }
  }

  // Process request immediately
  async processRequest(req, res, next, processingKey, maxProcessingTime) {
    // Increment processing count
    await this.redis.incr(processingKey);
    await this.redis.expire(processingKey, Math.ceil(maxProcessingTime / 1000));
    
    // Set timeout
    const timeout = setTimeout(async () => {
      await this.redis.decr(processingKey);
      this.logger.warn('Request processing timeout', { 
        url: req.url, 
        processingTime: maxProcessingTime 
      });
    }, maxProcessingTime);
    
    // Override res.end to track completion
    const originalEnd = res.end;
    res.end = function(...args) {
      clearTimeout(timeout);
      
      // Decrement processing count asynchronously
      setImmediate(async () => {
        await redis.decr(processingKey);
      });
      
      return originalEnd.apply(this, args);
    };
    
    return next();
  }

  // Process queued requests
  async processQueue(queueKey, priorityLevels) {
    try {
      // Get next request from queue
      const queueData = await this.redis.zrange(queueKey, 0, 0);
      
      if (queueData.length === 0) {
        return;
      }
      
      const data = JSON.parse(queueData[0]);
      
      // Remove from queue
      await this.redis.zremrangebyrank(queueKey, 0, 0);
      
      // Check if request is still valid (not too old)
      const age = Date.now() - data.timestamp;
      if (age > 30000) { // 30 seconds
        this.logger.warn('Dropped expired queued request', { age });
        return;
      }
      
      // Process the queued request
      // This would need to be implemented based on your specific requirements
      this.logger.info('Processing queued request', { 
        priority: data.priority,
        age 
      });
      
      // Continue processing queue
      setTimeout(() => this.processQueue(queueKey, priorityLevels), 100);
      
    } catch (error) {
      this.logger.logError(error, { operation: 'process-queue', queueKey });
    }
  }

  // Calculate request priority
  calculatePriority(req, priorityLevels) {
    // Priority based on request type and user
    let priority = Math.floor(priorityLevels / 2); // Default medium priority
    
    // Higher priority for GET requests (reads)
    if (req.method === 'GET') {
      priority = Math.max(1, priority - 1);
    }
    
    // Lower priority for POST requests (writes)
    if (req.method === 'POST') {
      priority = Math.min(priorityLevels, priority + 1);
    }
    
    // Higher priority for authenticated users
    if (req.userId) {
      priority = Math.max(1, priority - 1);
    }
    
    return priority;
  }

  // Calculate estimated wait time
  calculateEstimatedWait(queueKey, priorityLevels) {
    // This is a simplified calculation
    // In practice, you'd track average processing times
    return Math.random() * 5000; // 0-5 seconds
  }

  // Get system load metrics
  async getSystemLoad() {
    try {
      // Get Redis info
      const redisInfo = await this.redis.client.info('cpu', 'memory');
      const memoryUsage = this.parseRedisInfo(redisInfo);
      
      // Get connection count
      const connections = await this.redis.client.dbsize();
      
      return {
        cpu: memoryUsage.used_cpu_sys / 100 || 0.5, // Normalize to 0-1
        memory: memoryUsage.used_memory / memoryUsage.maxmemory || 0.5,
        connections
      };
    } catch (error) {
      this.logger.logError(error, { operation: 'get-system-load' });
      return { cpu: 0.5, memory: 0.5, connections: 0 };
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

  // Send throttle response
  sendThrottleResponse(res, options) {
    const {
      limit,
      remaining,
      resetTime,
      retryAfter
    } = options;
    
    res.set({
      'X-RateLimit-Limit': limit,
      'X-RateLimit-Remaining': remaining,
      'X-RateLimit-Reset': new Date(resetTime).toISOString(),
      'Retry-After': retryAfter
    });
    
    res.status(429).json({
      error: 'Too Many Requests',
      message: 'Rate limit exceeded. Please try again later.',
      retryAfter
    });
  }

  // Get backpressure statistics
  async getStats() {
    try {
      const queueKeys = await this.redis.client.keys('bp:queue:*');
      const processingKeys = await this.redis.client.keys('bp:processing:*');
      
      let totalQueued = 0;
      let totalProcessing = 0;
      
      for (const key of queueKeys) {
        const size = await this.redis.llen(key);
        totalQueued += size;
      }
      
      for (const key of processingKeys) {
        const count = await this.redis.get(key) || 0;
        totalProcessing += parseInt(count);
      }
      
      return {
        totalQueued,
        totalProcessing,
        activeQueues: queueKeys.length,
        redisStatus: this.redis.getConnectionStatus() ? 'connected' : 'disconnected'
      };
    } catch (error) {
      this.logger.logError(error, { operation: 'get-backpressure-stats' });
      return {
        totalQueued: 0,
        totalProcessing: 0,
        activeQueues: 0,
        error: error.message
      };
    }
  }

  // Health check
  async healthCheck() {
    try {
      const stats = await this.getStats();
      
      return {
        status: 'healthy',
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

module.exports = BackpressureService;
