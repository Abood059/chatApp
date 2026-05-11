const jwt = require('jsonwebtoken');
const User = require('../modules/auth/model');
const Tenant = require('../modules/tenant/model');
const logger = require('../config/logger');

class AuthService {
  constructor({ database, redis, logger }) {
    this.database = database;
    this.redis = redis;
    this.logger = logger;
    this.jwtSecret = process.env.JWT_SECRET || 'your-secret-key';
    this.jwtExpiry = process.env.JWT_EXPIRY || '24h';
  }

  async registerUser(userData) {
    const startTime = Date.now();
    
    try {
      const { tenantName, username, password } = userData;

      // Find or create tenant
      let tenant = await this.findTenantByName(tenantName);
      if (!tenant) {
        tenant = await this.createTenant({ name: tenantName });
      }

      // Check if user already exists in this tenant
      const cacheKey = `user:${tenant._id}:${username}`;
      const cachedUser = await this.redis.get(cacheKey);
      if (cachedUser) {
        throw new Error('Username already exists in this tenant');
      }

      const existingUser = await User.findOne({ 
        tenantId: tenant._id, 
        username: username.toLowerCase() 
      });
      
      if (existingUser) {
        // Cache the existing user for faster future checks
        await this.redis.set(cacheKey, existingUser, 300); // 5 minutes TTL
        throw new Error('Username already exists in this tenant');
      }

      // Create new user
      const user = new User({
        tenantId: tenant._id,
        username: username.toLowerCase(),
        passwordHash: password // Will be hashed by pre-save middleware
      });

      await user.save();

      // Cache the new user
      await this.redis.set(cacheKey, user, 3600); // 1 hour TTL

      // Generate JWT token
      const token = this.generateToken({
        userId: user._id,
        tenantId: tenant._id,
        username: user.username
      });

      this.logger.performance('registerUser', startTime, { 
        userId: user._id, 
        tenantId: tenant._id 
      });

      return {
        token,
        user: {
          id: user._id,
          username: user.username,
          tenantId: tenant._id,
          tenantName: tenant.name
        }
      };
    } catch (error) {
      this.logger.logError(error, { operation: 'registerUser', userData });
      throw error;
    }
  }

  async loginUser(credentials) {
    const startTime = Date.now();
    
    try {
      const { tenantName, username, password } = credentials;

      // Find tenant
      const tenant = await this.findTenantByName(tenantName);
      if (!tenant) {
        throw new Error('Invalid tenant name, username, or password');
      }

      // Find user
      const cacheKey = `user:${tenant._id}:${username}`;
      let user = await this.redis.get(cacheKey);
      
      if (!user) {
        user = await User.findOne({ 
          tenantId: tenant._id, 
          username: username.toLowerCase() 
        }).select('+passwordHash');
        
        if (user) {
          // Cache user without password hash
          const userWithoutPassword = user.toJSON();
          delete userWithoutPassword.passwordHash;
          await this.redis.set(cacheKey, userWithoutPassword, 3600);
        }
      }

      if (!user) {
        throw new Error('Invalid tenant name, username, or password');
      }

      // Check password
      let isPasswordValid;
      if (user.passwordHash) {
        isPasswordValid = await user.comparePassword(password);
      } else {
        // If user came from cache, we need to fetch from DB to get password hash
        const userWithPassword = await User.findById(user.id).select('+passwordHash');
        isPasswordValid = await userWithPassword.comparePassword(password);
      }

      if (!isPasswordValid) {
        throw new Error('Invalid tenant name, username, or password');
      }

      // Generate JWT token
      const token = this.generateToken({
        userId: user._id,
        tenantId: tenant._id,
        username: user.username
      });

      // Track login for security monitoring
      await this.trackUserLogin(user._id, tenant._id);

      this.logger.performance('loginUser', startTime, { 
        userId: user._id, 
        tenantId: tenant._id 
      });

      return {
        token,
        user: {
          id: user._id,
          username: user.username,
          tenantId: tenant._id,
          tenantName: tenant.name
        }
      };
    } catch (error) {
      const { tenantName, username } = credentials;
      this.logger.logError(error, { operation: 'loginUser', credentials: { tenantName, username } });
      throw error;
    }
  }

  async getUserProfile(userId, tenantId) {
    const startTime = Date.now();
    
    try {
      const cacheKey = `user:${tenantId}:${userId}`;
      let user = await this.redis.get(cacheKey);
      
      if (!user) {
        user = await User.findOne({ _id: userId, tenantId }).select('-passwordHash');
        if (!user) {
          throw new Error('User not found');
        }
        
        // Cache user
        await this.redis.set(cacheKey, user, 3600);
      }

      const tenant = await this.findTenantById(tenantId);

      this.logger.performance('getUserProfile', startTime, { userId, tenantId });
      
      return {
        user: {
          id: user._id,
          username: user.username,
          tenantId: user.tenantId,
          tenantName: tenant ? tenant.name : 'Unknown',
          createdAt: user.createdAt
        }
      };
    } catch (error) {
      this.logger.logError(error, { operation: 'getUserProfile', userId, tenantId });
      throw error;
    }
  }

  async verifyToken(token) {
    try {
      const decoded = jwt.verify(token, this.jwtSecret);
      
      // Check if user still exists
      const cacheKey = `user:${decoded.tenantId}:${decoded.userId}`;
      let user = await this.redis.get(cacheKey);
      
      if (!user) {
        user = await User.findOne({ 
          _id: decoded.userId, 
          tenantId: decoded.tenantId 
        }).select('-passwordHash');
        
        if (user) {
          await this.redis.set(cacheKey, user, 3600);
        }
      }

      if (!user) {
        throw new Error('User not found');
      }

      return decoded;
    } catch (error) {
      this.logger.logError(error, { operation: 'verifyToken' });
      throw error;
    }
  }

  generateToken(payload) {
    return jwt.sign(payload, this.jwtSecret, { expiresIn: this.jwtExpiry });
  }

  async trackUserLogin(userId, tenantId) {
    try {
      const loginKey = `login:${tenantId}:${userId}`;
      const loginData = {
        lastLogin: new Date().toISOString(),
        loginCount: 1
      };

      // Increment login count
      const currentCount = await this.redis.incr(`${loginKey}:count`);
      await this.redis.expire(`${loginKey}:count`, 86400); // 24 hours

      // Store last login time
      await this.redis.set(loginKey, loginData, 86400); // 24 hours

      this.logger.info('User login tracked', { userId, tenantId, loginCount: currentCount });
    } catch (error) {
      this.logger.logError(error, { operation: 'trackUserLogin', userId, tenantId });
    }
  }

  async getUserLoginStats(userId, tenantId) {
    try {
      const loginKey = `login:${tenantId}:${userId}`;
      const loginCount = await this.redis.get(`${loginKey}:count`);
      const lastLogin = await this.redis.get(loginKey);

      return {
        loginCount: parseInt(loginCount) || 0,
        lastLogin: lastLogin?.lastLogin || null
      };
    } catch (error) {
      this.logger.logError(error, { operation: 'getUserLoginStats', userId, tenantId });
      return { loginCount: 0, lastLogin: null };
    }
  }

  // Helper methods
  async findTenantByName(name) {
    const cacheKey = `tenant:${name}`;
    let tenant = await this.redis.get(cacheKey);
    
    if (!tenant) {
      tenant = await Tenant.findOne({ name: new RegExp(`^${name}$`, 'i') });
      if (tenant) {
        await this.redis.set(cacheKey, tenant, 3600);
      }
    }
    
    return tenant;
  }

  async createTenant(tenantData) {
    const tenant = new Tenant(tenantData);
    await tenant.save();
    
    // Cache new tenant
    await this.redis.set(`tenant:${tenant.name}`, tenant, 3600);
    
    return tenant;
  }

  async findTenantById(tenantId) {
    const cacheKey = `tenant:${tenantId}`;
    let tenant = await this.redis.get(cacheKey);
    
    if (!tenant) {
      tenant = await Tenant.findById(tenantId);
      if (tenant) {
        await this.redis.set(cacheKey, tenant, 3600);
      }
    }
    
    return tenant;
  }

  async validateUser(userId, tenantId) {
    const startTime = Date.now();
    
    try {
      // Check cache first
      const cacheKey = `user:${tenantId}:${userId}`;
      let user = await this.redis.get(cacheKey);
      
      if (!user) {
        // Get from database
        user = await User.findOne({ _id: userId, tenantId });
        
        if (user) {
          // Cache for 5 minutes
          await this.redis.set(cacheKey, user, 300);
        }
      }
      
      this.logger.logPerformance('validateUser', startTime);
      return user;
    } catch (error) {
      this.logger.logError(error, { operation: 'validateUser', userId, tenantId });
      throw error;
    }
  }

  // Health check method
  async healthCheck() {
    try {
      const userCount = await User.countDocuments();
      const activeLogins = await this.redis.client.keys('login:*:*:count');
      
      return {
        status: 'healthy',
        metrics: {
          totalUsers: userCount,
          activeLogins: activeLogins.length,
          cacheStatus: this.redis.getConnectionStatus() ? 'connected' : 'disconnected',
          dbStatus: this.database.getConnectionStatus() ? 'connected' : 'disconnected'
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

module.exports = AuthService;
