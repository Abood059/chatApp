const mongoose = require('mongoose');

const tenantSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Tenant name is required'],
    unique: true,
    trim: true,
    maxlength: [50, 'Tenant name cannot exceed 50 characters']
  },
  isActive: {
    type: Boolean,
    default: true
  },
  subscriptionStatus: {
    type: String,
    enum: ['active', 'inactive', 'suspended', 'trial'],
    default: 'active'
  },
  maxUsers: {
    type: Number,
    default: 100
  },
  currentUsers: {
    type: Number,
    default: 0
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Index for faster queries
tenantSchema.index({ name: 1 });

// Pre-save middleware to ensure name is properly formatted
tenantSchema.pre('save', function(next) {
  if (this.name) {
    this.name = this.name.trim();
  }
  next();
});

// Static method to find tenant by name
tenantSchema.statics.findByName = function(name) {
  return this.findOne({ name: new RegExp(`^${name}$`, 'i') });
};

module.exports = mongoose.model('Tenant', tenantSchema);
