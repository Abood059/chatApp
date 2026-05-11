const { body, validationResult } = require('express-validator');

// Validation rules for tenant creation
const validateTenantCreation = [
  body('name')
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('Tenant name must be between 2 and 50 characters')
    .matches(/^[a-zA-Z0-9\s\-_]+$/)
    .withMessage('Tenant name can only contain letters, numbers, spaces, hyphens, and underscores')
];

// Create new tenant using service layer
const createTenant = async (req, res, next) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation Error',
        message: errors.array().map(err => err.msg).join(', ')
      });
    }

    const tenantService = req.container.get('tenantService');
    const tenant = await tenantService.createTenant(req.body);

    res.status(201).json({
      success: true,
      message: 'Tenant created successfully',
      data: tenant
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'createTenant', 
      tenantData: req.body 
    });
    
    res.status(400).json({
      error: error.name || 'Bad Request',
      message: error.message
    });
  }
};

// Get all tenants using service layer
const getAllTenants = async (req, res, next) => {
  try {
    const { limit = 50, skip = 0 } = req.query;
    const tenantService = req.container.get('tenantService');
    const tenants = await tenantService.getAllTenants(
      parseInt(limit), 
      parseInt(skip)
    );

    res.json({
      success: true,
      data: tenants
    });

  } catch (error) {
    req.logger.logError(error, { operation: 'getAllTenants' });
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch tenants'
    });
  }
};

// Get tenant by ID using service layer
const getTenantById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const tenantService = req.container.get('tenantService');
    const tenant = await tenantService.getTenantById(id);
    
    res.json({
      success: true,
      data: tenant
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'getTenantById', 
      tenantId: req.params.id 
    });
    
    if (error.message.includes('not found')) {
      return res.status(404).json({
        error: 'Not Found',
        message: error.message
      });
    }
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch tenant'
    });
  }
};

// Delete tenant using service layer
const deleteTenant = async (req, res, next) => {
  try {
    const { id } = req.params;
    const tenantService = req.container.get('tenantService');
    const tenant = await tenantService.deleteTenant(id);

    res.json({
      success: true,
      message: 'Tenant deleted successfully',
      data: tenant
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'deleteTenant', 
      tenantId: req.params.id 
    });
    
    if (error.message.includes('not found')) {
      return res.status(404).json({
        error: 'Not Found',
        message: error.message
      });
    }
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to delete tenant'
    });
  }
};

// Update tenant using service layer
const updateTenant = async (req, res, next) => {
  try {
    const { id } = req.params;
    const tenantService = req.container.get('tenantService');
    const tenant = await tenantService.updateTenant(id, req.body);

    res.json({
      success: true,
      message: 'Tenant updated successfully',
      data: tenant
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'updateTenant', 
      tenantId: req.params.id,
      updateData: req.body 
    });
    
    if (error.message.includes('not found')) {
      return res.status(404).json({
        error: 'Not Found',
        message: error.message
      });
    }
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to update tenant'
    });
  }
};

module.exports = {
  createTenant,
  getAllTenants,
  getTenantById,
  deleteTenant,
  updateTenant,
  validateTenantCreation
};
