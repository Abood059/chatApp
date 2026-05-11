const jwt = require('jsonwebtoken');

// Authentication middleware - extracts JWT and attaches user info to request
const authMiddleware = async (req, res, next) => {
  try {
    // Get token from Authorization header
    const authHeader = req.header('Authorization');
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Authentication Error',
        message: 'Access denied. No token provided or invalid format.'
      });
    }

    const token = authHeader.substring(7); // Remove 'Bearer ' prefix

    // Verify JWT token
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
    
    // Use auth service to validate user
    try {
      const authService = req.container.get('authService');
      const user = await authService.validateUser(decoded.userId, decoded.tenantId);
      
      if (!user) {
        return res.status(401).json({
          error: 'Authentication Error',
          message: 'Invalid token. User not found.'
        });
      }

      // Attach user information to request object
      req.user = {
        id: user._id,
        username: user.username,
        tenantId: user.tenantId
      };

      // Attach tenantId separately for easy access in other middleware
      req.tenantId = user.tenantId;

      next();
    } catch (validationError) {
      // Handle validation errors gracefully
      if (req.logger) {
        req.logger.error('User validation failed:', validationError);
      } else {
        console.error('User validation failed:', validationError);
      }
      
      return res.status(401).json({
        error: 'Authentication Error',
        message: 'Invalid token or user validation failed.'
      });
    }
  } catch (error) {
    // Use logger if available, otherwise console
    if (req.logger) {
      req.logger.error('Authentication middleware error:', error);
    } else {
      console.error('Authentication middleware error:', error);
    }
    
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        error: 'Authentication Error',
        message: 'Invalid token.'
      });
    }
    
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        error: 'Authentication Error',
        message: 'Token expired.'
      });
    }
    
    // Default error
    return res.status(401).json({
      error: 'Authentication Error',
      message: 'Authentication failed.'
    });
  }
};

// Optional middleware to check if user has specific permissions (for future expansion)
const requirePermission = (permission) => {
  return (req, res, next) => {
    // This is a placeholder for future permission-based access control
    // Currently, all authenticated users have the same permissions within their tenant
    next();
  };
};

// Middleware to ensure tenant isolation in database queries
const tenantIsolationMiddleware = (req, res, next) => {
  // This middleware ensures that tenantId is available for all protected routes
  if (!req.tenantId) {
    return res.status(401).json({
      error: 'Authentication Error',
      message: 'Tenant information not available.'
    });
  }
  next();
};

module.exports = {
  authMiddleware,
  requirePermission,
  tenantIsolationMiddleware
};
