require('dotenv').config();
require('express-async-errors');
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');

// Import services and middleware
const container = require('./services/container');
const databaseService = require('./config/database');
const redisService = require('./config/redis');
const logger = require('./config/logger');
const { checkAuth } = require('./middleware/authRedirect');

// Import module routes
const tenantRoutes = require('./modules/tenant/routes');
const authRoutes = require('./modules/auth/routes');
const chatRoutes = require('./modules/chat/routes');
const superAdminRoutes = require('./modules/superadmin/routes');

const app = express();
const PORT = process.env.PORT || 3000;

// Initialize service container
async function initializeApp() {
  try {
    // Register core services first
    container.register('database', () => databaseService, { singleton: true });
    container.register('redis', () => redisService, { singleton: true });
    container.register('logger', () => logger, { singleton: true });
    
    await container.initialize();
    
    // Register application services
    container.register('tenantService', (deps) => new (require('./services/tenantService'))(deps), {
      dependencies: ['database', 'redis', 'logger'],
      singleton: true
    });

    container.register('authService', (deps) => new (require('./services/authService'))(deps), {
      dependencies: ['database', 'redis', 'logger'],
      singleton: true
    });

    container.register('chatService', (deps) => new (require('./services/chatService'))(deps), {
      dependencies: ['database', 'redis', 'logger'],
      singleton: true
    });

    console.log('Service container initialized successfully');
  } catch (error) {
    console.error('Failed to initialize service container:', error);
    process.exit(1);
  }
}

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:"],
    },
  },
}));

// Compression middleware
app.use(compression({
  filter: (req, res) => {
    if (req.headers['x-no-compression']) {
      return false;
    }
    return compression.filter(req, res);
  },
  threshold: 1024,
  level: 6
}));

// CORS configuration
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
}));

// Body parsing with limits
app.use(express.json({ 
  limit: '10mb',
  strict: true
}));
app.use(express.urlencoded({ 
  extended: true, 
  limit: '10mb',
  parameterLimit: 1000
}));

// Request logging middleware
app.use(logger.requestLogger);

// Service container middleware
app.use((req, res, next) => {
  req.container = container;
  req.logger = logger;
  next();
});

// Cache control middleware for API routes
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});


// API Routes - Apply authentication check to all API routes
app.use('/api/tenants', tenantRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/superadmin', superAdminRoutes);

// Apply authentication check to all routes
app.use(checkAuth);

// Health check endpoint
app.get('/api/health', async (req, res) => {
  try {
    const health = await container.healthCheck();
    const status = health.status === 'healthy' ? 200 : 503;
    
    res.status(status).json(health);
  } catch (error) {
    logger.error('Health check error:', error);
    res.status(500).json({
      status: 'unhealthy',
      error: error.message
    });
  }
});

// Metrics endpoint
app.get('/api/metrics', (req, res) => {
  try {
    // Basic metrics - you can extend this with prometheus if needed
    res.json({
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Metrics endpoint error:', error);
    res.status(500).json({
      error: 'Failed to get metrics'
    });
  }
});


// Global error handler
app.use((error, req, res, next) => {
  // Log error
  logger.logError(error, {
    url: req.url,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent')
  });

  // Handle specific error types
  if (error.name === 'ValidationError') {
    return res.status(400).json({
      error: 'Validation Error',
      message: error.message
    });
  }

  if (error.name === 'CastError') {
    return res.status(400).json({
      error: 'Invalid ID',
      message: 'Invalid ID format'
    });
  }

  if (error.name === 'JsonWebTokenError') {
    return res.status(401).json({
      error: 'Authentication Error',
      message: 'Invalid token'
    });
  }

  if (error.code === 11000) {
    return res.status(400).json({
      error: 'Duplicate Error',
      message: 'Resource already exists'
    });
  }

  // Default error
  const status = error.status || 500;
  res.status(status).json({
    error: error.name || 'Internal Server Error',
    message: error.message || 'Something went wrong'
  });
});

// Start server
async function startServer() {
  try {
    await initializeApp();
    
    // Create HTTP server
    const server = require('http').createServer(app);
    
    // Initialize WebSocket service
    const WebSocketService = require('./services/websocketService');
    const wsService = new WebSocketService({
      redis: container.get('redis'),
      logger: logger
    });
    wsService.initialize(server);
    
    // Register WebSocket service in container
    container.register('websocketService', () => wsService, { singleton: true });
    
    server.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`Service container: initialized`);
      console.log(`WebSocket service: initialized`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Start the application
startServer();

module.exports = app;
