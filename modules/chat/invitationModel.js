const mongoose = require('mongoose');

// Invitation Schema - represents invitations to private rooms
const invitationSchema = new mongoose.Schema({
  tenantId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tenant',
    required: [true, 'Tenant ID is required'],
    index: true
  },
  roomId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room',
    required: [true, 'Room ID is required'],
    index: true
  },
  inviterId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Inviter ID is required']
  },
  inviteeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Invitee ID is required'],
    index: true
  },
  inviteeUsername: {
    type: String,
    required: [true, 'Invitee username is required'],
    trim: true
  },
  status: {
    type: String,
    enum: ['pending', 'accepted', 'declined'],
    default: 'pending',
    index: true
  },
  message: {
    type: String,
    trim: true,
    maxlength: [200, 'Invitation message cannot exceed 200 characters']
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Join Request Schema - represents requests to join private rooms
const joinRequestSchema = new mongoose.Schema({
  tenantId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tenant',
    required: [true, 'Tenant ID is required'],
    index: true
  },
  roomId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room',
    required: [true, 'Room ID is required'],
    index: true
  },
  requesterId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Requester ID is required'],
    index: true
  },
  requesterUsername: {
    type: String,
    required: [true, 'Requester username is required'],
    trim: true
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'denied'],
    default: 'pending',
    index: true
  },
  message: {
    type: String,
    trim: true,
    maxlength: [200, 'Request message cannot exceed 200 characters']
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Compound indexes for uniqueness and performance
invitationSchema.index({ tenantId: 1, roomId: 1, inviteeId: 1 }, { unique: true });
joinRequestSchema.index({ tenantId: 1, roomId: 1, requesterId: 1 }, { unique: true });

// Additional indexes for performance
invitationSchema.index({ tenantId: 1, inviteeId: 1, status: 1 });
joinRequestSchema.index({ tenantId: 1, roomId: 1, status: 1 });

// Static methods for Invitation
invitationSchema.statics.findByTenant = function(tenantId) {
  return this.find({ tenantId })
    .populate('roomId', 'name')
    .populate('inviterId', 'username')
    .populate('inviteeId', 'username')
    .sort({ createdAt: -1 });
};

invitationSchema.statics.findByInvitee = function(tenantId, inviteeId) {
  return this.find({ tenantId, inviteeId, status: 'pending' })
    .populate('roomId', 'name createdBy')
    .populate('inviterId', 'username')
    .sort({ createdAt: -1 });
};

invitationSchema.statics.findByRoom = function(tenantId, roomId) {
  return this.find({ tenantId, roomId, status: 'pending' })
    .populate('inviterId', 'username')
    .populate('inviteeId', 'username')
    .sort({ createdAt: -1 });
};

invitationSchema.statics.createInvitation = function(invitationData) {
  const invitation = new this(invitationData);
  return invitation.save();
};

invitationSchema.statics.respondToInvitation = function(invitationId, tenantId, inviteeId, status) {
  return this.findOneAndUpdate(
    { _id: invitationId, tenantId, inviteeId, status: 'pending' },
    { status },
    { new: true }
  ).populate('roomId', 'name');
};

// Static methods for Join Request
joinRequestSchema.statics.findByTenant = function(tenantId) {
  return this.find({ tenantId })
    .populate('roomId', 'name')
    .populate('requesterId', 'username')
    .sort({ createdAt: -1 });
};

joinRequestSchema.statics.findByRoomOwner = function(tenantId, ownerId) {
  return this.find({ tenantId, status: 'pending' })
    .populate({
      path: 'roomId',
      match: { createdBy: ownerId },
      select: 'name createdBy'
    })
    .populate('requesterId', 'username')
    .sort({ createdAt: -1 });
};

joinRequestSchema.statics.findByRoom = function(tenantId, roomId) {
  return this.find({ tenantId, roomId, status: 'pending' })
    .populate('requesterId', 'username')
    .sort({ createdAt: -1 });
};

joinRequestSchema.statics.createRequest = function(requestData) {
  const request = new this(requestData);
  return request.save();
};

joinRequestSchema.statics.respondToRequest = function(requestId, tenantId, roomId, status) {
  return this.findOneAndUpdate(
    { _id: requestId, tenantId, roomId, status: 'pending' },
    { status },
    { new: true }
  ).populate('requesterId', 'username');
};

const Invitation = mongoose.model('Invitation', invitationSchema);
const JoinRequest = mongoose.model('JoinRequest', joinRequestSchema);

module.exports = {
  Invitation,
  JoinRequest
};
