const Tenant = require('../modules/tenant/model');
const logger = require('../config/logger');

class TenantService {
  constructor({ database, redis, logger }) {
    this.database = database;
    this.redis = redis;
    this.logger = logger;
  }

  async createTenant(tenantData) {
    const startTime = Date.now();
    
    try {
      const { name } = tenantData;
      
      // Check cache first
      const cacheKey = `tenant:${name}`;
      const cachedTenant = await this.redis.get(cacheKey);
      if (cachedTenant) {
        throw new Error('Tenant with this name already exists');
      }

      // Check if tenant already exists in database
      const existingTenant = await Tenant.findOne({ name: new RegExp(`^${name}$`, 'i') });
      if (existingTenant) {
        // Cache the result for faster future checks
        await this.redis.set(cacheKey, existingTenant, 300); // 5 minutes TTL
        throw new Error('Tenant with this name already exists');
      }

      // Create new tenant
      const tenant = new Tenant({ name: name.trim() });
      await tenant.save();

      // Cache the new tenant
      await this.redis.set(cacheKey, tenant, 3600); // 1 hour TTL

      this.logger.performance('createTenant', startTime, { tenantId: tenant._id });
      
      return {
        id: tenant._id,
        name: tenant.name,
        createdAt: tenant.createdAt
      };
    } catch (error) {
      this.logger.logError(error, { operation: 'createTenant', tenantData });
      throw error;
    }
  }

  async getTenantById(tenantId) {
    const startTime = Date.now();
    
    try {
      // Check cache first
      const cacheKey = `tenant:${tenantId}`;
      const cachedTenant = await this.redis.get(cacheKey);
      if (cachedTenant) {
        this.logger.debug('Tenant found in cache', { tenantId });
        return cachedTenant;
      }

      // Find tenant in database
      const tenant = await Tenant.findById(tenantId).select('name createdAt');
      if (!tenant) {
        throw new Error('Tenant not found');
      }

      // Cache the result
      await this.redis.set(cacheKey, tenant, 3600); // 1 hour TTL

      this.logger.performance('getTenantById', startTime, { tenantId });
      return tenant;
    } catch (error) {
      this.logger.logError(error, { operation: 'getTenantById', tenantId });
      throw error;
    }
  }

  async getAllTenants(limit = 50, skip = 0) {
    const startTime = Date.now();
    
    try {
      // Check cache first
      const cacheKey = `tenants:all:${limit}:${skip}`;
      const cachedTenants = await this.redis.get(cacheKey);
      if (cachedTenants) {
        this.logger.debug('Tenants found in cache', { limit, skip });
        return cachedTenants;
      }

      // Get tenants from database
      const tenants = await Tenant.find({})
        .select('name createdAt')
        .sort({ createdAt: -1 })
        .limit(limit)
        .skip(skip);

      // Cache the result
      await this.redis.set(cacheKey, tenants, 300); // 5 minutes TTL

      this.logger.performance('getAllTenants', startTime, { limit, skip });
      return tenants;
    } catch (error) {
      this.logger.logError(error, { operation: 'getAllTenants', limit, skip });
      throw error;
    }
  }

  async findTenantByName(name) {
    const startTime = Date.now();
    
    try {
      // Check cache first
      const cacheKey = `tenant:${name}`;
      const cachedTenant = await this.redis.get(cacheKey);
      if (cachedTenant) {
        return cachedTenant;
      }

      // Find tenant in database
      const tenant = await Tenant.findOne({ name: new RegExp(`^${name}$`, 'i') });
      
      if (tenant) {
        // Cache the result
        await this.redis.set(cacheKey, tenant, 3600); // 1 hour TTL
      }

      this.logger.performance('findTenantByName', startTime, { name });
      return tenant;
    } catch (error) {
      this.logger.logError(error, { operation: 'findTenantByName', name });
      throw error;
    }
  }

  async deleteTenant(tenantId) {
    const startTime = Date.now();
    
    try {
      const tenant = await Tenant.findByIdAndDelete(tenantId);
      if (!tenant) {
        throw new Error('Tenant not found');
      }

      // Clear cache
      await this.redis.del(`tenant:${tenantId}`);
      await this.redis.del(`tenant:${tenant.name}`);
      
      // Clear tenants list cache
      const keys = await this.redis.client.keys('tenants:all:*');
      if (keys.length > 0) {
        await this.redis.client.del(...keys);
      }

      this.logger.performance('deleteTenant', startTime, { tenantId });
      return tenant;
    } catch (error) {
      this.logger.logError(error, { operation: 'deleteTenant', tenantId });
      throw error;
    }
  }

  async updateTenant(tenantId, updateData) {
    const startTime = Date.now();
    
    try {
      const tenant = await Tenant.findByIdAndUpdate(
        tenantId,
        updateData,
        { new: true, runValidators: true }
      ).select('name createdAt updatedAt');

      if (!tenant) {
        throw new Error('Tenant not found');
      }

      // Update cache
      await this.redis.set(`tenant:${tenantId}`, tenant, 3600);
      await this.redis.set(`tenant:${tenant.name}`, tenant, 3600);

      this.logger.performance('updateTenant', startTime, { tenantId, updateData });
      return tenant;
    } catch (error) {
      this.logger.logError(error, { operation: 'updateTenant', tenantId, updateData });
      throw error;
    }
  }

  // Health check method
  async healthCheck() {
    try {
      const tenantCount = await Tenant.countDocuments();
      return {
        status: 'healthy',
        metrics: {
          totalTenants: tenantCount,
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

module.exports = TenantService;
