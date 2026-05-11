const mongoose = require('mongoose');

// Room Schema - represents chat rooms within a tenant
const roomSchema = new mongoose.Schema({
  tenantId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tenant',
    required: [true, 'Tenant ID is required'],
    index: true
  },
  name: {
    type: String,
    required: [true, 'Room name is required'],
    trim: true,
    minlength: [1, 'Room name must be at least 1 character long'],
    maxlength: [50, 'Room name cannot exceed 50 characters']
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Creator ID is required']
  },
  participants: [{
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    joinedAt: {
      type: Date,
      default: Date.now
    }
  }],
  isPublic: {
    type: Boolean,
    default: false
  },
  roomType: {
    type: String,
    enum: ['public', 'private'],
    default: 'private'
  },
  joinRequestsEnabled: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Compound index for tenantId + name uniqueness per tenant
roomSchema.index({ tenantId: 1, name: 1 }, { unique: true });

// Additional indexes for performance
roomSchema.index({ tenantId: 1, createdAt: -1 });

// Message Schema - represents messages within a room
const messageSchema = new mongoose.Schema({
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
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Sender ID is required']
  },
  content: {
    type: String,
    required: [true, 'Message content is required'],
    trim: true,
    maxlength: [1000, 'Message content cannot exceed 1000 characters']
  },
  timestamp: {
    type: Date,
    default: Date.now,
    index: true
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Compound index for efficient querying of messages in a room by tenant
messageSchema.index({ tenantId: 1, roomId: 1, timestamp: -1 });

// Additional indexes for performance
messageSchema.index({ tenantId: 1, sender: 1, timestamp: -1 });

// Pre-save middleware to ensure message belongs to a valid room in the same tenant
messageSchema.pre('save', async function(next) {
  try {
    // This ensures tenant isolation - message must belong to a room in the same tenant
    const Room = mongoose.model('Room');
    const room = await Room.findOne({ 
      _id: this.roomId, 
      tenantId: this.tenantId 
    });
    
    if (!room) {
      return next(new Error('Room not found in this tenant'));
    }
    
    next();
  } catch (error) {
    next(error);
  }
});

// Static methods for Room
roomSchema.statics.findByTenant = function(tenantId) {
  return this.find({ tenantId }).sort({ createdAt: -1 });
};

roomSchema.statics.findByTenantAndName = function(tenantId, name) {
  return this.findOne({ tenantId, name });
};

roomSchema.statics.findByIdAndTenant = function(roomId, tenantId) {
  return this.findOne({ _id: roomId, tenantId });
};

roomSchema.statics.addParticipant = function(roomId, tenantId, userId) {
  return this.updateOne(
    { _id: roomId, tenantId, 'participants.user': { $ne: userId } },
    { $push: { participants: { user: userId, joinedAt: new Date() } } }
  );
};

roomSchema.statics.removeParticipant = function(roomId, tenantId, userId) {
  return this.updateOne(
    { _id: roomId, tenantId },
    { $pull: { participants: { user: userId } } }
  );
};

roomSchema.statics.findPublicRooms = function(tenantId) {
  return this.find({ tenantId, roomType: 'public' })
    .populate('participants.user', 'username')
    .sort({ createdAt: -1 });
};

roomSchema.statics.findPrivateRooms = function(tenantId) {
  return this.find({ tenantId, roomType: 'private' })
    .populate('participants.user', 'username')
    .sort({ createdAt: -1 });
};

roomSchema.statics.searchRooms = function(tenantId, searchTerm, roomType = null) {
  const query = { 
    name: { $regex: searchTerm, $options: 'i' }
  };
  
  // For public rooms, don't filter by tenantId
  if (roomType === 'public') {
    query.roomType = 'public';
  } else if (roomType === 'private') {
    query.roomType = 'private';
    query.tenantId = tenantId;
  } else {
    // When no type specified, search user's rooms (both public and private in their tenant)
    query.tenantId = tenantId;
  }
  
  return this.find(query)
    .populate('participants.user', 'username')
    .sort({ createdAt: -1 });
};

roomSchema.statics.isParticipant = function(roomId, tenantId, userId) {
  return this.findOne({ 
    _id: roomId, 
    tenantId, 
    'participants.user': userId 
  });
};

roomSchema.statics.isOwner = function(roomId, tenantId, userId) {
  return this.findOne({ 
    _id: roomId, 
    tenantId, 
    createdBy: userId 
  });
};

// Static methods for Message
messageSchema.statics.findByRoomAndTenant = function(roomId, tenantId, limit = 50) {
  return this.find({ roomId, tenantId })
    .sort({ timestamp: -1 })
    .limit(limit)
    .populate('sender', 'username');
};

messageSchema.statics.createMessage = function(messageData) {
  const message = new this(messageData);
  return message.save();
};

// Virtual for message count in a room (can be populated later)
roomSchema.virtual('messageCount', {
  ref: 'Message',
  localField: '_id',
  foreignField: 'roomId',
  count: true,
  match: function() {
    return { tenantId: this.tenantId };
  }
});

const Room = mongoose.model('Room', roomSchema);
const Message = mongoose.model('Message', messageSchema);

module.exports = {
  Room,
  Message
};
