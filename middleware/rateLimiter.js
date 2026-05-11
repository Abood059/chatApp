const Queue = require('bull');
const redis = require('../config/redis');
const logger = require('../config/logger');

class RateLimiterService {
  constructor({ redis, logger }) {
    this.redis = redis;
    this.logger = logger;
    this.queues = new Map();
    this.windows = new Map();
  }

  // Create a rate limiter with token bucket algorithm
  createTokenBucketLimiter(options = {}) {
    const {
      keyGenerator = (req) => req.ip,
      tokensPerInterval = 100,
      interval = 60000, // 1 minute
      maxTokens = 200,
      burstLimit = 50
    } = options;

    return async (req, res, next) => {
      try {
        const key = `rate:bucket:${keyGenerator(req)}`;
        
        // Get current token count
        let tokens = await this.redis.get(key) || maxTokens;
        let lastRefill = await this.redis.get(`${key}:refill`) || Date.now();
        
        const now = Date.now();
        const timePassed = now - lastRefill;
        
        // Refill tokens based on time passed
        const tokensToAdd = Math.floor((timePassed / interval) * tokensPerInterval);
        tokens = Math.min(maxTokens, tokens + tokensToAdd);
        
        // Check if request can be processed
        if (tokens >= 1) {
          // Consume one token
          tokens -= 1;
          await this.redis.set(key, tokens);
          await this.redis.set(`${key}:refill`, now);
          await this.redis.expire(key, Math.ceil(interval * 2 / 1000)); // 2x interval TTL
          await this.redis.expire(`${key}:refill`, Math.ceil(interval * 2 / 1000));
          
          return next();
        } else {
          // Check burst limit
          const burstKey = `rate:burst:${keyGenerator(req)}`;
          const burstCount = await this.redis.incr(burstKey);
          
          if (burstCount === 1) {
            await this.redis.expire(burstKey, 5); // 5 second burst window
          }
          
          if (burstCount > burstLimit) {
            return this.sendRateLimitResponse(res, {
              limit: tokensPerInterval,
              remaining: 0,
              resetTime: now + interval,
              retryAfter: interval / 1000
            });
          }
          
          // Queue the request if burst allows
          return this.queueRequest(req, res, next, keyGenerator(req));
        }
      } catch (error) {
        this.logger.logError(error, { operation: 'rate-limiter', key: keyGenerator(req) });
        return next(); // Allow request on error
      }
    };
  }

  // Create a sliding window rate limiter
  createSlidingWindowLimiter(options = {}) {
    const {
      keyGenerator = (req) => req.ip,
      requestsPerWindow = 100,
      windowSize = 60000, // 1 minute
      maxQueueSize = 1000
    } = options;

    return async (req, res, next) => {
      try {
        const key = `rate:sliding:${keyGenerator(req)}`;
        const now = Date.now();
        const windowStart = now - windowSize;
        
        // Remove old entries
        await this.redis.zremrangebyscore(key, 0, windowStart);
        
        // Count current requests in window
        const currentCount = await this.redis.zcard(key);
        
        if (currentCount < requestsPerWindow) {
          // Add current request
          await this.redis.zadd(key, now, `${now}-${Math.random()}`);
          await this.redis.expire(key, Math.ceil(windowSize * 2 / 1000));
          
          return next();
        } else {
          // Check queue size
          const queueKey = `rate:queue:${keyGenerator(req)}`;
          const queueSize = await this.redis.llen(queueKey);
          
          if (queueSize >= maxQueueSize) {
            return this.sendRateLimitResponse(res, {
              limit: requestsPerWindow,
              remaining: 0,
              resetTime: now + windowSize,
              retryAfter: Math.ceil((windowSize - (now % windowSize)) / 1000)
            });
          }
          
          // Queue the request
          return this.queueRequest(req, res, next, keyGenerator(req));
        }
      } catch (error) {
        this.logger.logError(error, { operation: 'sliding-window-limiter', key: keyGenerator(req) });
        return next();
      }
    };
  }

  // Create adaptive rate limiter based on system load
  createAdaptiveLimiter(options = {}) {
    const {
      keyGenerator = (req) => req.ip,
      baseLimit = 100,
      minLimit = 10,
      maxLimit = 1000,
      loadThreshold = 0.8
    } = options;

    return async (req, res, next) => {
      try {
        // Get current system load
        const systemLoad = await this.getSystemLoad();
        
        // Calculate dynamic limit
        let dynamicLimit = baseLimit;
        if (systemLoad.cpu > loadThreshold) {
          dynamicLimit = Math.max(minLimit, baseLimit * (1 - systemLoad.cpu));
        } else if (systemLoad.cpu < 0.3) {
          dynamicLimit = Math.min(maxLimit, baseLimit * (1 + (0.3 - systemLoad.cpu)));
        }
        
        const key = `rate:adaptive:${keyGenerator(req)}`;
        const windowStart = Date.now() - 60000; // 1 minute window
        
        // Remove old entries
        await this.redis.zremrangebyscore(key, 0, windowStart);
        
        // Count current requests
        const currentCount = await this.redis.zcard(key);
        
        if (currentCount < dynamicLimit) {
          // Add current request
          await this.redis.zadd(key, Date.now(), `${Date.now()}-${Math.random()}`);
          await this.redis.expire(key, 120); // 2 minutes TTL
          
          // Add rate limit headers
          res.set({
            'X-RateLimit-Limit': Math.floor(dynamicLimit),
            'X-RateLimit-Remaining': Math.floor(dynamicLimit - currentCount - 1),
            'X-RateLimit-Reset': new Date(Date.now() + 60000).toISOString()
          });
          
          return next();
        } else {
          return this.sendRateLimitResponse(res, {
            limit: Math.floor(dynamicLimit),
            remaining: 0,
            resetTime: Date.now() + 60000,
            retryAfter: 60
          });
        }
      } catch (error) {
        this.logger.logError(error, { operation: 'adaptive-limiter', key: keyGenerator(req) });
        return next();
      }
    };
  }

  // Queue request for later processing
  async queueRequest(req, res, next, identifier) {
    try {
      const queueKey = `rate:queue:${identifier}`;
      const queueData = {
        req: {
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: req.body
        },
        timestamp: Date.now()
      };
      
      // Add to queue
      await this.redis.rpush(queueKey, JSON.stringify(queueData));
      
      // Set queue processing timeout
      setTimeout(async () => {
        const queuedData = await this.redis.lpop(queueKey);
        if (queuedData) {
          const parsedData = JSON.parse(queuedData);
          
          // Check if request is still valid (not too old)
          if (Date.now() - parsedData.timestamp < 30000) { // 30 seconds timeout
            // Process the queued request
            this.processQueuedRequest(parsedData.req, res, next);
          } else {
            // Request expired, send timeout response
            res.status(408).json({
              error: 'Request Timeout',
              message: 'Request was queued for too long'
            });
          }
        }
      }, 100); // Process queue every 100ms
      
      // Send immediate response indicating request is queued
      res.status(202).json({
        message: 'Request queued for processing',
        queuePosition: await this.redis.llen(queueKey)
      });
      
    } catch (error) {
      this.logger.logError(error, { operation: 'queue-request', identifier });
      return next();
    }
  }

  // Process queued request
  async processQueuedRequest(queuedReq, res, next) {
    try {
      // This would need to be implemented based on your specific requirements
      // For now, we'll just send a success response
      res.status(200).json({
        message: 'Queued request processed successfully'
      });
    } catch (error) {
      this.logger.logError(error, { operation: 'process-queued-request' });
      res.status(500).json({
        error: 'Internal Server Error',
        message: 'Failed to process queued request'
      });
    }
  }

  // Get system load metrics
  async getSystemLoad() {
    try {
      // Get Redis memory usage
      const redisInfo = await this.redis.client.info('memory');
      const memoryUsage = this.parseRedisInfo(redisInfo);
      
      // Get connection count
      const connections = this.getConnectedUsers();
      
      // Calculate load metrics
      const load = {
        cpu: Math.min(1, connections / 1000), // Normalize to 0-1
        memory: memoryUsage.used_memory / memoryUsage.maxmemory || 0.5,
        connections
      };
      
      return load;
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

  // Get connected users count (placeholder)
  getConnectedUsers() {
    // This would be implemented based on your WebSocket service
    return 100; // Placeholder
  }

  // Send rate limit response
  sendRateLimitResponse(res, options) {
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

  // Create Bull queue for background processing
  createQueue(name, options = {}) {
    if (this.queues.has(name)) {
      return this.queues.get(name);
    }
    
    const queue = new Queue(name, {
      redis: {
        port: process.env.REDIS_PORT || 6379,
        host: process.env.REDIS_HOST || 'localhost'
      },
      defaultJobOptions: {
        removeOnComplete: 100,
        removeOnFail: 50,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000
        }
      },
      ...options
    });
    
    // Setup queue event handlers
    queue.on('completed', (job, result) => {
      this.logger.info(`Queue job completed: ${name}`, { 
        jobId: job.id, 
        result 
      });
    });
    
    queue.on('failed', (job, err) => {
      this.logger.logError(err, { 
        operation: 'queue-job-failed', 
        queue: name, 
        jobId: job.id 
      });
    });
    
    queue.on('stalled', (job) => {
      this.logger.warn(`Queue job stalled: ${name}`, { jobId: job.id });
    });
    
    this.queues.set(name, queue);
    return queue;
  }

  // Get queue statistics
  async getQueueStats(name) {
    const queue = this.queues.get(name);
    if (!queue) {
      return null;
    }
    
    const waiting = await queue.getWaiting();
    const active = await queue.getActive();
    const completed = await queue.getCompleted();
    const failed = await queue.getFailed();
    
    return {
      waiting: waiting.length,
      active: active.length,
      completed: completed.length,
      failed: failed.length
    };
  }

  // Health check
  async healthCheck() {
    try {
      const queueStats = {};
      for (const [name, queue] of this.queues) {
        queueStats[name] = await this.getQueueStats(name);
      }
      
      return {
        status: 'healthy',
        metrics: {
          activeQueues: this.queues.size,
          queueStats,
          redisStatus: this.redis.getConnectionStatus() ? 'connected' : 'disconnected'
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

module.exports = RateLimiterService;
