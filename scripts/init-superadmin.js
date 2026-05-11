const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../modules/auth/model');

// Default Super Admin credentials
const SUPER_ADMIN = {
  username: 'superadmin',
  password: 'SuperAdmin@2024!#',
  role: 'superadmin',
  isSuperAdmin: true,
  isActive: true
};

// Initialize Super Admin
async function initializeSuperAdmin() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/multitenant-chat');
    console.log('Connected to MongoDB');

    // Check if Super Admin already exists
    const existingSuperAdmin = await User.findOne({ isSuperAdmin: true });
    
    if (existingSuperAdmin) {
      console.log('Super Admin already exists:', existingSuperAdmin.username);
      return;
    }

    // Hash the password
    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(SUPER_ADMIN.password, salt);

    // Create Super Admin
    const superAdmin = new User({
      ...SUPER_ADMIN,
      passwordHash
    });

    await superAdmin.save();
    console.log('✅ Super Admin created successfully!');
    console.log('📝 Login Credentials:');
    console.log('   Username:', SUPER_ADMIN.username);
    console.log('   Password:', SUPER_ADMIN.password);
    console.log('⚠️  Please change the default password after first login!');

  } catch (error) {
    console.error('❌ Error initializing Super Admin:', error);
  } finally {
    await mongoose.disconnect();
    console.log('Disconnected from MongoDB');
  }
}

// Run if called directly
if (require.main === module) {
  initializeSuperAdmin();
}

module.exports = { initializeSuperAdmin, SUPER_ADMIN };
