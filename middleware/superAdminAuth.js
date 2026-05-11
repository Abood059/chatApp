const jwt = require('jsonwebtoken');

// Middleware to check if user is Super Admin
const requireSuperAdmin = (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    
    if (!token) {
      return res.status(401).json({
        error: 'Access Denied',
        message: 'No token provided'
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
    
    // Check if user is Super Admin
    if (!decoded.isSuperAdmin || decoded.role !== 'superadmin') {
      return res.status(403).json({
        error: 'Access Forbidden',
        message: 'Super Admin access required'
      });
    }

    req.user = decoded;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        error: 'Invalid Token',
        message: 'Token is not valid'
      });
    }
    
    res.status(500).json({
      error: 'Server Error',
      message: 'Internal server error'
    });
  }
};

// Middleware to check if user is Admin or Super Admin
const requireAdmin = (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    
    if (!token) {
      return res.status(401).json({
        error: 'Access Denied',
        message: 'No token provided'
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
    
    // Check if user is Admin or Super Admin
    if (!['admin', 'superadmin'].includes(decoded.role)) {
      return res.status(403).json({
        error: 'Access Forbidden',
        message: 'Admin access required'
      });
    }

    req.user = decoded;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        error: 'Invalid Token',
        message: 'Token is not valid'
      });
    }
    
    res.status(500).json({
      error: 'Server Error',
      message: 'Internal server error'
    });
  }
};

module.exports = { requireSuperAdmin, requireAdmin };
