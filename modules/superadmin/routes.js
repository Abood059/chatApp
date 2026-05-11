const express = require('express');
const { requireSuperAdmin } = require('../../middleware/superAdminAuth');
const {
  getAllTenants,
  getTenantById,
  updateTenant,
  toggleTenantStatus,
  deleteTenant,
  getSystemStats,
  getAllUsers,
  updateUserStatus,
  validateTenantUpdate
} = require('./controller');

const router = express.Router();

// Apply Super Admin authentication to all routes
router.use(requireSuperAdmin);

// System statistics
router.get('/stats', getSystemStats);

// Tenant management
router.get('/tenants', getAllTenants);
router.get('/tenants/:id', getTenantById);
router.put('/tenants/:id', validateTenantUpdate, updateTenant);
router.patch('/tenants/:id/status', toggleTenantStatus);
router.delete('/tenants/:id', deleteTenant);

// User management
router.get('/users', getAllUsers);
router.patch('/users/:id/status', updateUserStatus);

module.exports = router;
