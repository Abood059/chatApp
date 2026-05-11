const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../auth/middleware');
const { createTenant, getAllTenants, getTenantById, validateTenantCreation } = require('./controller');

// Public endpoint for tenant registration
router.post('/register', validateTenantCreation, createTenant);

// Admin endpoints (typically not exposed in production multi-tenant SaaS)
// These are included for development/testing purposes - require authentication
router.get('/', authMiddleware, getAllTenants);
router.get('/:id', authMiddleware, getTenantById);

module.exports = router;
