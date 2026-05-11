// Middleware to redirect unauthenticated users to login page
const authRedirect = (req, res, next) => {
  // Check if user is authenticated
  if (!req.user || !req.user.id) {
    // For API requests, return JSON response
    if (req.path.startsWith('/api/')) {
      return res.status(401).json({
        error: 'Authentication Required',
        message: 'Please login to access this resource',
        redirectTo: '/login'
      });
    }
    
    // For web requests, redirect to login page
    return res.redirect('/login');
  }
  
  // User is authenticated, proceed
  next();
};

// Middleware to check authentication and redirect for specific routes
const requireAuth = (req, res, next) => {
  // Check if user is authenticated
  if (!req.user || !req.user.id) {
    // Log the unauthorized access attempt
    if (req.logger) {
      req.logger.warn('Unauthorized access attempt', {
        path: req.path,
        method: req.method,
        ip: req.ip,
        userAgent: req.get('User-Agent')
      });
    }
    
    // For API requests, return JSON response
    if (req.path.startsWith('/api/')) {
      return res.status(401).json({
        error: 'Authentication Required',
        message: 'Please login to access this resource',
        redirectTo: '/login'
      });
    }
    
    // For web requests, redirect to login page
    return res.redirect('/login');
  }
  
  // User is authenticated, proceed
  next();
};

// Middleware to allow only specific routes without authentication
const publicRoutes = ['/login', '/register', '/', '/api/auth/login', '/api/auth/register'];

// Main authentication middleware that handles both API and web routes
const checkAuth = (req, res, next) => {
  // Check if the current route is public
  const isPublicRoute = publicRoutes.some(route => {
    if (route === '/') {
      // Allow root path for static files and landing page
      return true;
    }
    return req.path === route || req.path.startsWith(route);
  });
  
  // If it's a public route, allow access
  if (isPublicRoute) {
    return next();
  }
  
  // For protected routes, check authentication
  return requireAuth(req, res, next);
};

module.exports = {
  authRedirect,
  requireAuth,
  checkAuth
};
