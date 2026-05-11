const { body, validationResult } = require('express-validator');
const Tenant = require('../tenant/model');
const User = require('../auth/model');

// Validation rules for tenant operations
const validateTenantUpdate = [
  body('name')
    .optional()
    .trim()
    .notEmpty()
    .withMessage('Tenant name cannot be empty')
    .isLength({ max: 50 })
    .withMessage('Tenant name cannot exceed 50 characters'),
  
  body('maxUsers')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Max users must be a positive integer'),
  
  body('subscriptionStatus')
    .optional()
    .isIn(['active', 'inactive', 'suspended', 'trial'])
    .withMessage('Invalid subscription status')
];

// Get all tenants with statistics
const getAllTenants = async (req, res, next) => {
  try {
    const { limit = 50, skip = 0, search = '', status = '' } = req.query;
    
    // Build query
    let query = {};
    
    if (search) {
      query.name = { $regex: search, $options: 'i' };
    }
    
    if (status) {
      query.subscriptionStatus = status;
    }

    const tenants = await Tenant.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(parseInt(skip))
      .lean();

    // Get user counts for each tenant
    const tenantsWithStats = await Promise.all(
      tenants.map(async (tenant) => {
        const userCount = await User.countDocuments({ 
          tenantId: tenant._id,
          isActive: true 
        });
        
        return {
          ...tenant,
          currentUsers: userCount,
          usagePercentage: tenant.maxUsers ? Math.round((userCount / tenant.maxUsers) * 100) : 0
        };
      })
    );

    const totalTenants = await Tenant.countDocuments(query);

    res.json({
      success: true,
      data: {
        tenants: tenantsWithStats,
        total: totalTenants,
        page: Math.floor(skip / limit) + 1,
        totalPages: Math.ceil(totalTenants / limit)
      }
    });
  } catch (error) {
    next(error);
  }
};

// Get tenant details
const getTenantById = async (req, res, next) => {
  try {
    const { id } = req.params;
    
    const tenant = await Tenant.findById(id);
    if (!tenant) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Tenant not found'
      });
    }

    // Get tenant users
    const users = await User.find({ tenantId: id })
      .select('username role isActive createdAt')
      .sort({ createdAt: -1 });

    const userStats = {
      total: users.length,
      active: users.filter(u => u.isActive).length,
      admins: users.filter(u => u.role === 'admin').length,
      users: users.filter(u => u.role === 'user').length
    };

    res.json({
      success: true,
      data: {
        tenant,
        users,
        stats: userStats
      }
    });
  } catch (error) {
    next(error);
  }
};

// Update tenant
const updateTenant = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation Error',
        message: errors.array().map(err => err.msg).join(', ')
      });
    }

    const { id } = req.params;
    const updates = req.body;

    const tenant = await Tenant.findByIdAndUpdate(
      id,
      { ...updates, updatedAt: new Date() },
      { new: true, runValidators: true }
    );

    if (!tenant) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Tenant not found'
      });
    }

    res.json({
      success: true,
      data: tenant,
      message: 'Tenant updated successfully'
    });
  } catch (error) {
    next(error);
  }
};

// Activate/Deactivate tenant
const toggleTenantStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    if (typeof isActive !== 'boolean') {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'isActive must be a boolean'
      });
    }

    const tenant = await Tenant.findByIdAndUpdate(
      id,
      { 
        isActive,
        subscriptionStatus: isActive ? 'active' : 'suspended',
        updatedAt: new Date()
      },
      { new: true }
    );

    if (!tenant) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Tenant not found'
      });
    }

    // Also activate/deactivate all users in the tenant
    await User.updateMany(
      { tenantId: id },
      { isActive }
    );

    res.json({
      success: true,
      data: tenant,
      message: `Tenant ${isActive ? 'activated' : 'deactivated'} successfully`
    });
  } catch (error) {
    next(error);
  }
};

// Delete tenant
const deleteTenant = async (req, res, next) => {
  try {
    const { id } = req.params;

    const tenant = await Tenant.findById(id);
    if (!tenant) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Tenant not found'
      });
    }

    // Delete all users in the tenant
    await User.deleteMany({ tenantId: id });
    
    // Delete the tenant
    await Tenant.findByIdAndDelete(id);

    res.json({
      success: true,
      message: 'Tenant and all associated users deleted successfully'
    });
  } catch (error) {
    next(error);
  }
};

// Get system statistics
const getSystemStats = async (req, res, next) => {
  try {
    const [
      totalTenants,
      activeTenants,
      totalUsers,
      activeUsers,
      recentTenants
    ] = await Promise.all([
      Tenant.countDocuments(),
      Tenant.countDocuments({ isActive: true }),
      User.countDocuments(),
      User.countDocuments({ isActive: true }),
      Tenant.find()
        .sort({ createdAt: -1 })
        .limit(5)
        .select('name createdAt isActive subscriptionStatus')
    ]);

    const stats = {
      tenants: {
        total: totalTenants,
        active: activeTenants,
        inactive: totalTenants - activeTenants
      },
      users: {
        total: totalUsers,
        active: activeUsers,
        inactive: totalUsers - activeUsers
      },
      recentTenants
    };

    res.json({
      success: true,
      data: stats
    });
  } catch (error) {
    next(error);
  }
};

// Get all users across all tenants
const getAllUsers = async (req, res, next) => {
  try {
    const { limit = 50, skip = 0, search = '', role = '' } = req.query;
    
    // Build query
    let query = { isSuperAdmin: { $ne: true } }; // Exclude super admin
    
    if (search) {
      query.$or = [
        { username: { $regex: search, $options: 'i' } },
        { 'tenantId.name': { $regex: search, $options: 'i' } }
      ];
    }
    
    if (role) {
      query.role = role;
    }

    const users = await User.find(query)
      .populate('tenantId', 'name isActive')
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(parseInt(skip))
      .select('-passwordHash');

    const totalUsers = await User.countDocuments(query);

    res.json({
      success: true,
      data: {
        users,
        total: totalUsers,
        page: Math.floor(skip / limit) + 1,
        totalPages: Math.ceil(totalUsers / limit)
      }
    });
  } catch (error) {
    next(error);
  }
};

// Update user status
const updateUserStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { isActive, role } = req.body;

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'User not found'
      });
    }

    // Don't allow modifying super admin
    if (user.isSuperAdmin) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'Cannot modify Super Admin account'
      });
    }

    const updates = {};
    if (typeof isActive === 'boolean') updates.isActive = isActive;
    if (role && ['user', 'admin'].includes(role)) updates.role = role;

    const updatedUser = await User.findByIdAndUpdate(
      id,
      { ...updates, updatedAt: new Date() },
      { new: true }
    ).select('-passwordHash');

    res.json({
      success: true,
      data: updatedUser,
      message: 'User updated successfully'
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllTenants,
  getTenantById,
  updateTenant,
  toggleTenantStatus,
  deleteTenant,
  getSystemStats,
  getAllUsers,
  updateUserStatus,
  validateTenantUpdate
};
