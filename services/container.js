const databaseService = require('../config/database');
const redisService = require('../config/redis');
const logger = require('../config/logger');

class ServiceContainer {
  constructor() {
    this.services = new Map();
    this.singletons = new Map();
  }

  // Register a service
  register(name, factory, options = {}) {
    this.services.set(name, {
      factory,
      singleton: options.singleton || false,
      dependencies: options.dependencies || []
    });
  }

  // Get a service instance
  get(name) {
    const serviceConfig = this.services.get(name);
    if (!serviceConfig) {
      throw new Error(`Service '${name}' not found`);
    }

    // Return singleton instance if exists
    if (serviceConfig.singleton && this.singletons.has(name)) {
      return this.singletons.get(name);
    }

    // Resolve dependencies
    const dependencies = {};
    for (const dep of serviceConfig.dependencies) {
      dependencies[dep] = this.get(dep);
    }

    // Create service instance
    const instance = serviceConfig.factory(dependencies);

    // Store singleton instance
    if (serviceConfig.singleton) {
      this.singletons.set(name, instance);
    }

    return instance;
  }

  // Initialize all services
  async initialize() {
    logger.info('Initializing service container...');
    
    try {
      // Initialize core services
      await databaseService.connect();
      await redisService.connect();
      
      logger.info('Service container initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize service container:', error);
      throw error;
    }
  }

  // Shutdown all services
  async shutdown() {
    logger.info('Shutting down service container...');
    
    try {
      await databaseService.disconnect();
      await redisService.disconnect();
      
      logger.info('Service container shut down successfully');
    } catch (error) {
      logger.error('Error during service container shutdown:', error);
    }
  }

  // Health check for all services
  async healthCheck() {
    const health = {
      status: 'healthy',
      services: {},
      timestamp: new Date().toISOString()
    };

    try {
      // Check database
      const dbHealth = await databaseService.healthCheck();
      health.services.database = dbHealth;
      
      if (dbHealth.status !== 'healthy') {
        health.status = 'degraded';
      }

      // Check Redis
      const redisHealth = await redisService.healthCheck();
      health.services.redis = redisHealth;
      
      if (redisHealth.status !== 'healthy') {
        health.status = 'degraded';
      }

    } catch (error) {
      health.status = 'unhealthy';
      health.error = error.message;
    }

    return health;
  }
}

// Create and configure the container
const container = new ServiceContainer();

// Register core services
container.register('database', () => databaseService, { singleton: true });
container.register('redis', () => redisService, { singleton: true });
container.register('logger', () => logger, { singleton: true });

module.exports = container;
