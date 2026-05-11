const express = require('express');
const router = express.Router();
const { authMiddleware } = require('./middleware');
const { 
  registerUser, 
  loginUser, 
  getProfile, 
  validateUserRegistration, 
  validateUserLogin 
} = require('./controller');

// Public endpoints
router.post('/register', validateUserRegistration, registerUser);
router.post('/login', validateUserLogin, loginUser);

// Protected endpoints
router.get('/profile', authMiddleware, getProfile);

module.exports = router;
