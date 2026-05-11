const { Room, Message } = require('../modules/chat/model');
const { Invitation, JoinRequest } = require('../modules/chat/invitationModel');
const logger = require('../config/logger');

class ChatService {
  constructor({ database, redis, logger }) {
    this.database = database;
    this.redis = redis;
    this.logger = logger;
  }

  async createRoom(roomData, userId, tenantId) {
    const startTime = Date.now();
    
    try {
      const { name, roomType = 'private', joinRequestsEnabled = true } = roomData;
      const isPublic = roomType === 'public';
      
      // Check cache first
      const cacheKey = `room:${tenantId}:${name}`;
      const cachedRoom = await this.redis.get(cacheKey);
      if (cachedRoom) {
        throw new Error('Room with this name already exists in this tenant');
      }

      // Check if room already exists in database
      const existingRoom = await Room.findOne({ 
        tenantId, 
        name: name.trim() 
      });
      
      if (existingRoom) {
        // Cache the existing room
        await this.redis.set(cacheKey, existingRoom, 3600);
        throw new Error('Room with this name already exists in this tenant');
      }

      // Create new room
      const room = new Room({
        tenantId,
        name: name.trim(),
        createdBy: userId,
        isPublic,
        roomType,
        joinRequestsEnabled,
        participants: [{ user: userId, joinedAt: new Date() }]
      });

      await room.save();

      // Populate creator and participants info
      await room.populate('createdBy', 'username');
      await room.populate('participants.user', 'username');

      // Cache the new room
      await this.redis.set(cacheKey, room, 3600);
      
      // Clear rooms list cache
      await this.clearRoomsCache(tenantId);

      // Publish room creation event
      await this.publishEvent('room:created', {
        tenantId,
        room: room,
        createdBy: userId
      });

      this.logger.performance('createRoom', startTime, { 
        roomId: room._id, 
        tenantId 
      });
      
      return room;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'createRoom', 
        roomData, 
        userId, 
        tenantId 
      });
      throw error;
    }
  }

  async getRooms(tenantId, limit = 50, skip = 0) {
    const startTime = Date.now();
    
    try {
      // Check cache first
      const cacheKey = `rooms:${tenantId}:${limit}:${skip}`;
      const cachedRooms = await this.redis.get(cacheKey);
      if (cachedRooms) {
        this.logger.debug('Rooms found in cache', { tenantId, limit, skip });
        return cachedRooms;
      }

      // Get rooms from database
      const rooms = await Room.find({ tenantId })
        .populate('createdBy', 'username')
        .select('name createdBy createdAt')
        .sort({ createdAt: -1 })
        .limit(limit)
        .skip(skip);

      // Cache the result
      await this.redis.set(cacheKey, rooms, 300); // 5 minutes TTL

      this.logger.performance('getRooms', startTime, { tenantId, limit, skip });
      return rooms;
    } catch (error) {
      this.logger.logError(error, { operation: 'getRooms', tenantId, limit, skip });
      throw error;
    }
  }

  async getMessages(roomId, tenantId, limit = 50, skip = 0) {
    const startTime = Date.now();
    
    try {
      // First check if room exists
      const room = await Room.findById(roomId);
      if (!room) {
        throw new Error('Room not found');
      }

      // For private rooms, verify it belongs to tenant
      if (room.roomType === 'private') {
        const tenantRoom = await this.getRoomByIdAndTenant(roomId, tenantId);
        if (!tenantRoom) {
          throw new Error('Room not found in this tenant');
        }
      }

      // Check cache first
      const cacheKey = `messages:${roomId}:${limit}:${skip}`;
      const cachedMessages = await this.redis.get(cacheKey);
      if (cachedMessages) {
        this.logger.debug('Messages found in cache', { roomId, limit, skip });
        return cachedMessages;
      }

      // Get messages from database - use room's actual tenantId for filtering
      const messages = await Message.find({ roomId, tenantId: room.tenantId })
        .populate('sender', 'username')
        .sort({ timestamp: -1 })
        .limit(limit)
        .skip(skip);

      // Reverse to show oldest first
      const reversedMessages = messages.reverse();

      // Cache the result
      await this.redis.set(cacheKey, reversedMessages, 60); // 1 minute TTL

      this.logger.performance('getMessages', startTime, { roomId, tenantId, limit, skip });
      return {
        room: {
          id: room._id,
          name: room.name
        },
        messages: reversedMessages
      };
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'getMessages', 
        roomId, 
        tenantId, 
        limit, 
        skip 
      });
      throw error;
    }
  }

  async sendMessage(messageData, userId, tenantId) {
    const startTime = Date.now();
    
    try {
      const { content } = messageData;
      const roomId = messageData.roomId || messageData.roomId;
      
      if (!roomId) {
        throw new Error('Room ID is required');
      }
      
      // Verify room belongs to tenant
      const room = await this.getRoomByIdAndTenant(roomId, tenantId);
      if (!room) {
        throw new Error('Room not found in this tenant');
      }

      // Create new message
      const message = new Message({
        tenantId,
        roomId,
        sender: userId,
        content: content.trim()
      });

      await message.save();

      // Populate sender info
      await message.populate('sender', 'username');

      // Clear messages cache for this room
      await this.clearMessagesCache(roomId);

      // Publish message event for real-time delivery
      await this.publishEvent('message:sent', {
        tenantId,
        roomId,
        message: message,
        sender: userId
      });

      this.logger.performance('sendMessage', startTime, { 
        messageId: message._id, 
        roomId, 
        tenantId 
      });
      
      return message;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'sendMessage', 
        messageData, 
        userId, 
        tenantId 
      });
      throw error;
    }
  }

  async getRoomByIdAndTenant(roomId, tenantId) {
    const startTime = Date.now();
    
    try {
      // Check cache first
      const cacheKey = `room:${roomId}:${tenantId}`;
      const cachedRoom = await this.redis.get(cacheKey);
      if (cachedRoom) {
        return cachedRoom;
      }

      // Find room in database
      const room = await Room.findOne({ _id: roomId, tenantId });
      
      if (room) {
        // Cache the result
        await this.redis.set(cacheKey, room, 3600);
      }

      this.logger.performance('getRoomByIdAndTenant', startTime, { roomId, tenantId });
      return room;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'getRoomByIdAndTenant', 
        roomId, 
        tenantId 
      });
      throw error;
    }
  }

  async deleteRoom(roomId, tenantId) {
    const startTime = Date.now();
    
    try {
      const room = await Room.findOneAndDelete({ _id: roomId, tenantId });
      if (!room) {
        throw new Error('Room not found in this tenant');
      }

      // Delete all messages in the room
      await Message.deleteMany({ roomId, tenantId });

      // Clear caches
      await this.clearRoomsCache(tenantId);
      await this.clearMessagesCache(roomId);
      await this.redis.del(`room:${roomId}:${tenantId}`);

      // Publish room deletion event
      await this.publishEvent('room:deleted', {
        tenantId,
        roomId,
        room: room
      });

      this.logger.performance('deleteRoom', startTime, { roomId, tenantId });
      return room;
    } catch (error) {
      this.logger.logError(error, { operation: 'deleteRoom', roomId, tenantId });
      throw error;
    }
  }

  async getRoomStats(roomId, tenantId) {
    try {
      const messageCount = await Message.countDocuments({ roomId, tenantId });
      const lastMessage = await Message.findOne({ roomId, tenantId })
        .sort({ timestamp: -1 })
        .select('timestamp sender');

      return {
        messageCount,
        lastMessage: lastMessage ? {
          timestamp: lastMessage.timestamp,
          sender: lastMessage.sender
        } : null
      };
    } catch (error) {
      this.logger.logError(error, { operation: 'getRoomStats', roomId, tenantId });
      throw error;
    }
  }

  // Event publishing for WebSocket
  async publishEvent(event, data) {
    try {
      const channel = `chat:${event}`;
      await this.redis.publish(channel, data);
      this.logger.debug('Event published', { event, data });
    } catch (error) {
      this.logger.logError(error, { operation: 'publishEvent', event, data });
    }
  }

  // Cache management methods
  async clearRoomsCache(tenantId) {
    try {
      const keys = await this.redis.client.keys(`rooms:${tenantId}:*`);
      if (keys.length > 0) {
        await this.redis.client.del(...keys);
      }
    } catch (error) {
      this.logger.logError(error, { operation: 'clearRoomsCache', tenantId });
    }
  }

  async clearMessagesCache(roomId) {
    try {
      const keys = await this.redis.client.keys(`messages:${roomId}:*`);
      if (keys.length > 0) {
        await this.redis.client.del(...keys);
      }
    } catch (error) {
      this.logger.logError(error, { operation: 'clearMessagesCache', roomId });
    }
  }

  async joinRoom(roomId, userId, tenantId) {
    const startTime = Date.now();
    
    try {
      // For public rooms, check without tenant restriction
      let room = await Room.findById(roomId);
      
      if (!room) {
        throw new Error('Room not found');
      }

      // If room is private, verify it belongs to tenant
      if (room.roomType === 'private') {
        room = await this.getRoomByIdAndTenant(roomId, tenantId);
        if (!room) {
          throw new Error('Room not found in this tenant');
        }
      }

      // Add user as participant (use actual tenantId from room)
      const actualTenantId = room.tenantId;
      await Room.addParticipant(roomId, actualTenantId, userId);

      // Clear room cache
      await this.redis.del(`room:${roomId}:${actualTenantId}`);

      // Get updated room with participants
      const updatedRoom = await Room.findById(roomId).populate('participants.user', 'username');
      await updatedRoom.populate('participants.user', 'username');

      // Publish user joined event
      await this.publishEvent('user:joined_room', {
        tenantId,
        roomId,
        userId,
        room: updatedRoom
      });

      this.logger.performance('joinRoom', startTime, { roomId, tenantId, userId });
      return updatedRoom;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'joinRoom', 
        roomId, 
        tenantId, 
        userId 
      });
      throw error;
    }
  }

  async leaveRoom(roomId, userId, tenantId) {
    const startTime = Date.now();
    
    try {
      // Verify room exists and belongs to tenant
      const room = await this.getRoomByIdAndTenant(roomId, tenantId);
      if (!room) {
        throw new Error('Room not found in this tenant');
      }

      // Remove user from participants
      await Room.removeParticipant(roomId, tenantId, userId);

      // Clear room cache
      await this.redis.del(`room:${roomId}:${tenantId}`);

      // Publish user left event
      await this.publishEvent('user:left_room', {
        tenantId,
        roomId,
        userId
      });

      this.logger.performance('leaveRoom', startTime, { roomId, tenantId, userId });
      return { success: true };
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'leaveRoom', 
        roomId, 
        tenantId, 
        userId 
      });
      throw error;
    }
  }

  async getPublicRooms(tenantId, limit = 50, skip = 0) {
    const startTime = Date.now();
    
    try {
      // Check cache first
      const cacheKey = `public_rooms:${tenantId}:${limit}:${skip}`;
      const cachedRooms = await this.redis.get(cacheKey);
      if (cachedRooms) {
        this.logger.debug('Public rooms found in cache', { tenantId, limit, skip });
        return cachedRooms;
      }

      // Get public rooms from database
      const rooms = await Room.findPublicRooms(tenantId)
        .limit(limit)
        .skip(skip);

      // Cache the result
      await this.redis.set(cacheKey, rooms, 300); // 5 minutes TTL

      this.logger.performance('getPublicRooms', startTime, { tenantId, limit, skip });
      return rooms;
    } catch (error) {
      this.logger.logError(error, { operation: 'getPublicRooms', tenantId, limit, skip });
      throw error;
    }
  }

  // Invitation Methods
  async sendInvitation(roomId, inviterId, inviteeUsername, message, tenantId) {
    const startTime = Date.now();
    
    try {
      // Verify room exists and inviter is the owner
      const room = await Room.isOwner(roomId, tenantId, inviterId);
      if (!room) {
        throw new Error('Room not found or you are not the owner');
      }

      // Find invitee user
      const User = mongoose.model('User');
      const invitee = await User.findOne({ 
        username: inviteeUsername, 
        tenantId 
      });
      
      if (!invitee) {
        throw new Error('User not found');
      }

      // Check if user is already a participant
      const isParticipant = await Room.isParticipant(roomId, tenantId, invitee._id);
      if (isParticipant) {
        throw new Error('User is already a participant in this room');
      }

      // Check if invitation already exists
      const existingInvitation = await Invitation.findOne({
        tenantId,
        roomId,
        inviteeId: invitee._id,
        status: 'pending'
      });

      if (existingInvitation) {
        throw new Error('Invitation already sent to this user');
      }

      // Create invitation
      const invitation = await Invitation.createInvitation({
        tenantId,
        roomId,
        inviterId,
        inviteeId: invitee._id,
        inviteeUsername,
        message
      });

      // Populate related data
      await invitation.populate('roomId', 'name');
      await invitation.populate('inviterId', 'username');
      await invitation.populate('inviteeId', 'username');

      // Publish invitation event
      await this.publishEvent('invitation:sent', {
        tenantId,
        roomId,
        invitation: invitation,
        inviterId,
        inviteeId: invitee._id
      });

      this.logger.performance('sendInvitation', startTime, { 
        invitationId: invitation._id, 
        roomId, 
        tenantId 
      });
      
      return invitation;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'sendInvitation', 
        roomId, 
        inviterId, 
        inviteeUsername, 
        tenantId 
      });
      throw error;
    }
  }

  async getUserInvitations(userId, tenantId) {
    const startTime = Date.now();
    
    try {
      const invitations = await Invitation.findByInvitee(tenantId, userId);

      this.logger.performance('getUserInvitations', startTime, { userId, tenantId });
      return invitations;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'getUserInvitations', 
        userId, 
        tenantId 
      });
      throw error;
    }
  }

  async respondToInvitation(invitationId, userId, status, tenantId) {
    const startTime = Date.now();
    
    try {
      const invitation = await Invitation.respondToInvitation(
        invitationId, 
        tenantId, 
        userId, 
        status
      );

      if (!invitation) {
        throw new Error('Invitation not found or already responded');
      }

      if (status === 'accepted') {
        // Add user to room participants
        await Room.addParticipant(invitation.roomId._id, tenantId, userId);
        
        // Clear room cache
        await this.redis.del(`room:${invitation.roomId._id}:${tenantId}`);

        // Publish user joined event
        await this.publishEvent('user:joined_room', {
          tenantId,
          roomId: invitation.roomId._id,
          userId,
          source: 'invitation'
        });
      }

      // Publish invitation response event
      await this.publishEvent('invitation:responded', {
        tenantId,
        roomId: invitation.roomId._id,
        invitationId,
        userId,
        status
      });

      this.logger.performance('respondToInvitation', startTime, { 
        invitationId, 
        userId, 
        status, 
        tenantId 
      });
      
      return invitation;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'respondToInvitation', 
        invitationId, 
        userId, 
        status, 
        tenantId 
      });
      throw error;
    }
  }

  // Join Request Methods
  async sendJoinRequest(roomId, requesterId, requesterUsername, message, tenantId) {
    const startTime = Date.now();
    
    try {
      // First check if room exists
      const room = await Room.findById(roomId);
      
      if (!room) {
        throw new Error('Room not found');
      }

      // Public rooms don't need join requests
      if (room.roomType === 'public') {
        throw new Error('Public rooms do not require join requests');
      }

      // For private rooms, verify it belongs to tenant
      if (room.roomType === 'private' && room.tenantId.toString() !== tenantId) {
        throw new Error('Room not found in this tenant');
      }

      if (!room.joinRequestsEnabled) {
        throw new Error('Join requests are not enabled for this room');
      }

      // Check if user is already a participant
      const isParticipant = await Room.isParticipant(roomId, tenantId, requesterId);
      if (isParticipant) {
        throw new Error('You are already a participant in this room');
      }

      // Check if request already exists
      const existingRequest = await JoinRequest.findOne({
        tenantId,
        roomId,
        requesterId,
        status: 'pending'
      });

      if (existingRequest) {
        throw new Error('Join request already sent');
      }

      // Create join request
      const joinRequest = await JoinRequest.createRequest({
        tenantId,
        roomId,
        requesterId,
        requesterUsername,
        message
      });

      // Populate related data
      await joinRequest.populate('roomId', 'name');
      await joinRequest.populate('requesterId', 'username');

      // Publish join request event
      await this.publishEvent('join_request:sent', {
        tenantId,
        roomId,
        joinRequest: joinRequest,
        requesterId
      });

      this.logger.performance('sendJoinRequest', startTime, { 
        requestId: joinRequest._id, 
        roomId, 
        tenantId 
      });
      
      return joinRequest;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'sendJoinRequest', 
        roomId, 
        requesterId, 
        tenantId 
      });
      throw error;
    }
  }

  async getJoinRequestsForOwner(ownerId, tenantId) {
    const startTime = Date.now();
    
    try {
      const joinRequests = await JoinRequest.findByRoomOwner(tenantId, ownerId);
      
      // Filter out null rooms (from the populate match)
      const validRequests = joinRequests.filter(req => req.roomId !== null);

      this.logger.performance('getJoinRequestsForOwner', startTime, { ownerId, tenantId });
      return validRequests;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'getJoinRequestsForOwner', 
        ownerId, 
        tenantId 
      });
      throw error;
    }
  }

  async respondToJoinRequest(requestId, ownerId, status, tenantId) {
    const startTime = Date.now();
    
    try {
      // Get the request first to verify room ownership
      const request = await JoinRequest.findById(requestId).populate('roomId');
      
      if (!request) {
        throw new Error('Join request not found');
      }

      // Verify the responder is the room owner
      const room = await Room.isOwner(request.roomId._id, tenantId, ownerId);
      if (!room) {
        throw new Error('You are not the owner of this room');
      }

      const updatedRequest = await JoinRequest.respondToRequest(
        requestId, 
        tenantId, 
        request.roomId._id, 
        status
      );

      if (!updatedRequest) {
        throw new Error('Join request not found or already responded');
      }

      if (status === 'approved') {
        // Add user to room participants
        await Room.addParticipant(request.roomId._id, tenantId, request.requesterId);
        
        // Clear room cache
        await this.redis.del(`room:${request.roomId._id}:${tenantId}`);

        // Publish user joined event
        await this.publishEvent('user:joined_room', {
          tenantId,
          roomId: request.roomId._id,
          userId: request.requesterId,
          source: 'join_request'
        });
      }

      // Publish join request response event
      await this.publishEvent('join_request:responded', {
        tenantId,
        roomId: request.roomId._id,
        requestId,
        requesterId: request.requesterId,
        ownerId,
        status
      });

      this.logger.performance('respondToJoinRequest', startTime, { 
        requestId, 
        ownerId, 
        status, 
        tenantId 
      });
      
      return updatedRequest;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'respondToJoinRequest', 
        requestId, 
        ownerId, 
        status, 
        tenantId 
      });
      throw error;
    }
  }

  // Search Rooms
  async searchRooms(query, type, tenantId) {
    const startTime = Date.now();
    
    try {
      const rooms = await Room.searchRooms(tenantId, query, type);

      this.logger.performance('searchRooms', startTime, { query, type, tenantId });
      return rooms;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'searchRooms', 
        query, 
        type, 
        tenantId 
      });
      throw error;
    }
  }

  // Search Public Rooms (no tenant filter)
  async searchPublicRooms(query) {
    const startTime = Date.now();
    
    try {
      const rooms = await Room.searchRooms(null, query, 'public');

      this.logger.performance('searchPublicRooms', startTime, { query });
      return rooms;
    } catch (error) {
      this.logger.logError(error, { 
        operation: 'searchPublicRooms', 
        query 
      });
      throw error;
    }
  }

  // Health check method
  async healthCheck() {
    try {
      const roomCount = await Room.countDocuments();
      const messageCount = await Message.countDocuments();
      
      return {
        status: 'healthy',
        metrics: {
          totalRooms: roomCount,
          totalMessages: messageCount,
          cacheStatus: this.redis.getConnectionStatus() ? 'connected' : 'disconnected',
          dbStatus: this.database.getConnectionStatus() ? 'connected' : 'disconnected'
        }
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error.message
      };
    }
  }
}

module.exports = ChatService;
