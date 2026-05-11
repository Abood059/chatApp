const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const logger = require('../config/logger');

class WebSocketService {
  constructor({ redis, logger }) {
    this.redis = redis;
    this.logger = logger;
    this.io = null;
    this.connectedClients = new Map(); // userId -> socket
    this.userRooms = new Map(); // userId -> Set of roomIds
    this.roomSubscribers = new Map(); // roomId -> Set of userIds
    this.jwtSecret = process.env.JWT_SECRET || 'your-secret-key';
  }

  initialize(server) {
    // Create Socket.IO server with optimized settings
    this.io = new Server(server, {
      cors: {
        origin: process.env.FRONTEND_URL || "http://localhost:3000",
        methods: ["GET", "POST"],
        credentials: true
      },
      transports: ['websocket', 'polling'], // Fallback to polling if WebSocket fails
      pingTimeout: 60000, // 60 seconds
      pingInterval: 25000, // 25 seconds
      maxHttpBufferSize: 1e6, // 1 MB
      compression: true,
      perMessageDeflate: {
        threshold: 1024, // Only compress messages larger than 1KB
        zlibDeflateOptions: {
          level: 3 // Compression level (1-9, 3 is good balance)
        }
      }
    });

    this.setupMiddleware();
    this.setupEventHandlers();
    this.setupRedisSubscriptions();

    this.logger.info('WebSocket service initialized');
    return this.io;
  }

  setupMiddleware() {
    // Authentication middleware
    this.io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.replace('Bearer ', '');
        
        if (!token) {
          return next(new Error('Authentication required'));
        }

        // Verify JWT token
        const decoded = jwt.verify(token, this.jwtSecret);
        socket.userId = decoded.userId;
        socket.tenantId = decoded.tenantId;
        socket.username = decoded.username;

        next();
      } catch (error) {
        this.logger.logError(error, { 
          operation: 'websocket-auth', 
          socketId: socket.id 
        });
        next(new Error('Invalid authentication token'));
      }
    });

    // Rate limiting middleware
    this.io.use(async (socket, next) => {
      const clientId = `${socket.tenantId}:${socket.userId}`;
      const rateLimitKey = `ws:rate:${clientId}`;
      
      try {
        const currentCount = await this.redis.incr(rateLimitKey);
        
        if (currentCount === 1) {
          await this.redis.expire(rateLimitKey, 60); // 1 minute window
        }

        // Allow 100 events per minute per user
        if (currentCount > 100) {
          return next(new Error('Rate limit exceeded'));
        }

        next();
      } catch (error) {
        this.logger.logError(error, { operation: 'websocket-rate-limit', clientId });
        next(); // Allow connection if rate limiting fails
      }
    });

    // Backpressure middleware
    this.io.use(async (socket, next) => {
      const clientId = `${socket.tenantId}:${socket.userId}`;
      const backpressureKey = `ws:backpressure:${clientId}`;
      
      try {
        const queueSize = await this.redis.get(backpressureKey) || 0;
        
        // Reject if queue is too large (prevents memory issues)
        if (queueSize > 50) {
          return next(new Error('Server busy, please try again later'));
        }

        next();
      } catch (error) {
        this.logger.logError(error, { operation: 'websocket-backpressure', clientId });
        next();
      }
    });
  }

  setupEventHandlers() {
    this.io.on('connection', (socket) => {
      this.handleConnection(socket);
    });

    this.io.on('error', (error) => {
      this.logger.logError(error, { operation: 'websocket-server-error' });
    });
  }

  async handleConnection(socket) {
    const clientId = `${socket.tenantId}:${socket.userId}`;
    
    // Store client connection
    this.connectedClients.set(clientId, socket);
    this.userRooms.set(clientId, new Set());

    this.logger.logWebSocket('user_connected', {
      userId: socket.userId,
      tenantId: socket.tenantId,
      username: socket.username,
      socketId: socket.id
    });

    // Join user to their personal room
    await socket.join(`user:${socket.userId}`);
    await socket.join(`tenant:${socket.tenantId}`);

    // Send welcome message
    socket.emit('connected', {
      message: 'Connected to chat server',
      userId: socket.userId,
      tenantId: socket.tenantId
    });

    // Setup event handlers for this socket
    this.setupSocketEventHandlers(socket);

    // Handle disconnection
    socket.on('disconnect', (reason) => {
      this.handleDisconnection(socket, reason);
    });

    // Handle errors
    socket.on('error', (error) => {
      this.logger.logError(error, { 
        operation: 'socket-error', 
        socketId: socket.id,
        userId: socket.userId 
      });
    });
  }

  setupSocketEventHandlers(socket) {
    // Join room
    socket.on('join_room', async (data) => {
      await this.handleJoinRoom(socket, data);
    });

    // Leave room
    socket.on('leave_room', async (data) => {
      await this.handleLeaveRoom(socket, data);
    });

    // Send message
    socket.on('send_message', async (data) => {
      await this.handleSendMessage(socket, data);
    });

    // Typing indicators
    socket.on('typing_start', async (data) => {
      await this.handleTypingStart(socket, data);
    });

    socket.on('typing_stop', async (data) => {
      await this.handleTypingStop(socket, data);
    });

    // Heartbeat for connection health
    socket.on('ping', () => {
      socket.emit('pong', { timestamp: Date.now() });
    });
  }

  async handleJoinRoom(socket, data) {
    try {
      const { roomId } = data;
      const clientId = `${socket.tenantId}:${socket.userId}`;

      // Validate room belongs to tenant - check database directly
      const Room = require('../modules/chat/model').Room;
      const room = await Room.findOne({ 
        _id: roomId, 
        tenantId: socket.tenantId 
      });
      
      if (!room) {
        socket.emit('error', { message: 'Room not found' });
        return;
      }

      // Join socket to room
      await socket.join(`room:${roomId}`);

      // Update tracking
      this.userRooms.get(clientId).add(roomId);
      
      if (!this.roomSubscribers.has(roomId)) {
        this.roomSubscribers.set(roomId, new Set());
      }
      this.roomSubscribers.get(roomId).add(socket.userId);

      // Notify others in room
      socket.to(`room:${roomId}`).emit('user_joined', {
        roomId,
        user: {
          id: socket.userId,
          username: socket.username
        }
      });

      // Send confirmation to user
      socket.emit('room_joined', {
        roomId,
        room: {
          id: room._id.toString(),
          name: room.name
        }
      });

      this.logger.logWebSocket('user_joined_room', {
        userId: socket.userId,
        tenantId: socket.tenantId,
        roomId
      });

    } catch (error) {
      this.logger.logError(error, { 
        operation: 'join_room', 
        userId: socket.userId,
        roomId: data.roomId 
      });
      socket.emit('error', { message: 'Failed to join room' });
    }
  }

  async handleLeaveRoom(socket, data) {
    try {
      const { roomId } = data;
      const clientId = `${socket.tenantId}:${socket.userId}`;

      // Leave socket room
      await socket.leave(`room:${roomId}`);

      // Update tracking
      if (this.userRooms.has(clientId)) {
        this.userRooms.get(clientId).delete(roomId);
      }
      
      if (this.roomSubscribers.has(roomId)) {
        this.roomSubscribers.get(roomId).delete(socket.userId);
      }

      // Notify others in room
      socket.to(`room:${roomId}`).emit('user_left', {
        roomId,
        user: {
          id: socket.userId,
          username: socket.username
        }
      });

      // Send confirmation to user
      socket.emit('room_left', { roomId });

      this.logger.logWebSocket('user_left_room', {
        userId: socket.userId,
        tenantId: socket.tenantId,
        roomId
      });

    } catch (error) {
      this.logger.logError(error, { 
        operation: 'leave_room', 
        userId: socket.userId,
        roomId: data.roomId 
      });
    }
  }

  async handleSendMessage(socket, data) {
    try {
      const { roomId, content } = data;
      const clientId = `${socket.tenantId}:${socket.userId}`;

      // Check if user is in room
      if (!this.userRooms.get(clientId)?.has(roomId)) {
        socket.emit('error', { message: 'Not joined to this room' });
        return;
      }

      // Validate message content
      if (!content || content.trim().length === 0) {
        socket.emit('error', { message: 'Message cannot be empty' });
        return;
      }

      if (content.length > 1000) {
        socket.emit('error', { message: 'Message too long' });
        return;
      }

      // Create message object
      const message = {
        id: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        roomId,
        sender: {
          id: socket.userId,
          username: socket.username
        },
        content: content.trim(),
        timestamp: new Date().toISOString()
      };

      // Publish message to Redis for database storage and broadcasting
      await this.redis.publish('chat:message:created', {
        tenantId: socket.tenantId,
        roomId,
        message,
        senderId: socket.userId
      });

      this.logger.logWebSocket('message_sent', {
        userId: socket.userId,
        tenantId: socket.tenantId,
        roomId,
        messageId: message.id
      });

    } catch (error) {
      this.logger.logError(error, { 
        operation: 'send_message', 
        userId: socket.userId,
        roomId: data.roomId 
      });
      socket.emit('error', { message: 'Failed to send message' });
    }
  }

  async handleTypingStart(socket, data) {
    try {
      const { roomId } = data;
      const clientId = `${socket.tenantId}:${socket.userId}`;

      // Check if user is in room
      if (!this.userRooms.get(clientId)?.has(roomId)) {
        return;
      }

      // Notify others in room
      socket.to(`room:${roomId}`).emit('user_typing', {
        roomId,
        user: {
          id: socket.userId,
          username: socket.username
        },
        isTyping: true
      });

    } catch (error) {
      this.logger.logError(error, { 
        operation: 'typing_start', 
        userId: socket.userId,
        roomId: data.roomId 
      });
    }
  }

  async handleTypingStop(socket, data) {
    try {
      const { roomId } = data;
      const clientId = `${socket.tenantId}:${socket.userId}`;

      // Check if user is in room
      if (!this.userRooms.get(clientId)?.has(roomId)) {
        return;
      }

      // Notify others in room
      socket.to(`room:${roomId}`).emit('user_typing', {
        roomId,
        user: {
          id: socket.userId,
          username: socket.username
        },
        isTyping: false
      });

    } catch (error) {
      this.logger.logError(error, { 
        operation: 'typing_stop', 
        userId: socket.userId,
        roomId: data.roomId 
      });
    }
  }

  handleDisconnection(socket, reason) {
    const clientId = `${socket.tenantId}:${socket.userId}`;
    
    // Remove client from tracking
    this.connectedClients.delete(clientId);
    
    // Remove from all rooms
    if (this.userRooms.has(clientId)) {
      const userRooms = this.userRooms.get(clientId);
      for (const roomId of userRooms) {
        if (this.roomSubscribers.has(roomId)) {
          this.roomSubscribers.get(roomId).delete(socket.userId);
        }
        
        // Notify others in room
        socket.to(`room:${roomId}`).emit('user_left', {
          roomId,
          user: {
            id: socket.userId,
            username: socket.username
          }
        });
      }
      this.userRooms.delete(clientId);
    }

    this.logger.logWebSocket('user_disconnected', {
      userId: socket.userId,
      tenantId: socket.tenantId,
      username: socket.username,
      reason,
      socketId: socket.id
    });
  }

  setupRedisSubscriptions() {
    // Subscribe to chat events
    this.redis.subscribe('chat:message:created', (data) => {
      this.handleMessageCreated(data);
    });

    this.redis.subscribe('chat:room:created', (data) => {
      this.handleRoomCreated(data);
    });

    this.redis.subscribe('chat:room:deleted', (data) => {
      this.handleRoomDeleted(data);
    });
  }

  async handleMessageCreated(data) {
    try {
      const { tenantId, roomId, message, senderId } = data;
      
      // Broadcast to all users in the room
      this.io.to(`room:${roomId}`).emit('new_message', {
        roomId,
        message
      });

      this.logger.debug('Message broadcasted', { 
        tenantId, 
        roomId, 
        messageId: message.id 
      });

    } catch (error) {
      this.logger.logError(error, { 
        operation: 'handle_message_created', 
        data 
      });
    }
  }

  async handleRoomCreated(data) {
    try {
      const { tenantId, room } = data;
      
      // Broadcast to all users in the tenant
      this.io.to(`tenant:${tenantId}`).emit('room_created', {
        room
      });

      this.logger.debug('Room creation broadcasted', { 
        tenantId, 
        roomId: room._id 
      });

    } catch (error) {
      this.logger.logError(error, { 
        operation: 'handle_room_created', 
        data 
      });
    }
  }

  async handleRoomDeleted(data) {
    try {
      const { tenantId, roomId } = data;
      
      // Remove all users from the room
      this.io.in(`room:${roomId}`).socketsSockets.forEach((socket) => {
        socket.leave(`room:${roomId}`);
        socket.emit('room_deleted', { roomId });
      });

      this.logger.debug('Room deletion broadcasted', { 
        tenantId, 
        roomId 
      });

    } catch (error) {
      this.logger.logError(error, { 
        operation: 'handle_room_deleted', 
        data 
      });
    }
  }

  // Utility methods
  getConnectedUsersCount() {
    return this.connectedClients.size;
  }

  getRoomUsersCount(roomId) {
    return this.roomSubscribers.get(roomId)?.size || 0;
  }

  getUserRooms(userId, tenantId) {
    const clientId = `${tenantId}:${userId}`;
    return Array.from(this.userRooms.get(clientId) || []);
  }

  // Health check
  async healthCheck() {
    try {
      const connectedUsers = this.getConnectedUsersCount();
      const totalRooms = this.roomSubscribers.size;
      
      return {
        status: 'healthy',
        metrics: {
          connectedUsers,
          activeRooms: totalRooms,
          cacheStatus: this.redis.getConnectionStatus() ? 'connected' : 'disconnected'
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

module.exports = WebSocketService;
