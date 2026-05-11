const { body, validationResult } = require('express-validator');

// Validation rules for user registration
const validateUserRegistration = [
  body('tenantName')
    .trim()
    .notEmpty()
    .withMessage('Tenant name is required'),
  
  body('username')
    .trim()
    .notEmpty()
    .withMessage('Username is required'),
  
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character')
];

// Validation rules for user login
const validateUserLogin = [
  body('tenantName')
    .trim()
    .notEmpty()
    .withMessage('Tenant name is required'),
  
  body('username')
    .trim()
    .notEmpty()
    .withMessage('Username is required'),
  
  body('password')
    .notEmpty()
    .withMessage('Password is required')
];

// Register new user using service layer
const registerUser = async (req, res, next) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation Error',
        message: errors.array().map(err => err.msg).join(', ')
      });
    }

    const authService = req.container.get('authService');
    const result = await authService.registerUser(req.body);

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: result
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'registerUser', 
      userData: req.body 
    });
    
    res.status(400).json({
      error: error.name || 'Bad Request',
      message: error.message
    });
  }
};

// Login user using service layer
const loginUser = async (req, res, next) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation Error',
        message: errors.array().map(err => err.msg).join(', ')
      });
    }

    const authService = req.container.get('authService');
    const result = await authService.loginUser(req.body);

    res.json({
      success: true,
      message: 'Login successful',
      data: result
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'loginUser', 
      credentials: { 
        tenantName: req.body.tenantName, 
        username: req.body.username 
      } 
    });
    
    res.status(401).json({
      error: error.name || 'Authentication Error',
      message: error.message
    });
  }
};

// Get current user profile using service layer
const getProfile = async (req, res, next) => {
  try {
    const authService = req.container.get('authService');
    const result = await authService.getUserProfile(req.user.id, req.user.tenantId);

    res.json({
      success: true,
      data: result
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'getProfile', 
      userId: req.user.id, 
      tenantId: req.user.tenantId 
    });
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch user profile'
    });
  }
};

// Get user login stats using service layer
const getLoginStats = async (req, res, next) => {
  try {
    const authService = req.container.get('authService');
    const stats = await authService.getUserLoginStats(req.user.id, req.user.tenantId);

    res.json({
      success: true,
      data: stats
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'getLoginStats', 
      userId: req.user.id, 
      tenantId: req.user.tenantId 
    });
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch login stats'
    });
  }
};

module.exports = {
  registerUser,
  loginUser,
  getProfile,
  getLoginStats,
  validateUserRegistration,
  validateUserLogin
};
