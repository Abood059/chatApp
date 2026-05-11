const mongoose = require('mongoose');
const logger = require('./logger');

class DatabaseService {
  constructor() {
    this.connection = null;
    this.isConnected = false;
  }

  async connect() {
    try {
      const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/chat-saas';
      
      const options = {
        maxPoolSize: 50, // Maximum number of sockets in the connection pool
        serverSelectionTimeoutMS: 5000, // How long to try selecting a server before giving up
        socketTimeoutMS: 45000, // How long a send or receive on a socket can take before timing out
        retryWrites: true,
        w: 'majority'
      };

      this.connection = await mongoose.connect(mongoUri, options);
      this.isConnected = true;

      logger.info('Connected to MongoDB successfully');

      // Handle connection events
      mongoose.connection.on('error', (err) => {
        logger.error('MongoDB connection error:', err);
        this.isConnected = false;
      });

      mongoose.connection.on('disconnected', () => {
        logger.warn('MongoDB disconnected');
        this.isConnected = false;
      });

      mongoose.connection.on('reconnected', () => {
        logger.info('MongoDB reconnected');
        this.isConnected = true;
      });

      return this.connection;
    } catch (error) {
      logger.error('Failed to connect to MongoDB:', error);
      this.isConnected = false;
      throw error;
    }
  }

  async disconnect() {
    if (this.connection) {
      await mongoose.disconnect();
      this.isConnected = false;
      logger.info('Disconnected from MongoDB');
    }
  }

  getConnectionStatus() {
    return this.isConnected;
  }

  // Health check method
  async healthCheck() {
    try {
      if (!this.isConnected) {
        return { status: 'unhealthy', message: 'Not connected to database' };
      }

      // Simple ping to database
      await mongoose.connection.db.admin().ping();
      
      return { 
        status: 'healthy', 
        message: 'Database connection is healthy',
        readyState: mongoose.connection.readyState
      };
    } catch (error) {
      return { 
        status: 'unhealthy', 
        message: error.message,
        readyState: mongoose.connection.readyState
      };
    }
  }
}

// Singleton instance
const databaseService = new DatabaseService();

module.exports = databaseService;
