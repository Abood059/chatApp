const { body, validationResult } = require('express-validator');

// Validation rules for room creation
const validateRoomCreation = [
  body('name')
    .trim()
    .isLength({ min: 1, max: 50 })
    .withMessage('Room name must be between 1 and 50 characters')
    .matches(/^[a-zA-Z0-9\s\-_]+$/)
    .withMessage('Room name can only contain letters, numbers, spaces, hyphens, and underscores')
];

// Validation rules for message creation
const validateMessageCreation = [
  body('content')
    .trim()
    .isLength({ min: 1, max: 1000 })
    .withMessage('Message content must be between 1 and 1000 characters')
];

// Validation rules for invitation creation
const validateInvitationCreation = [
  body('inviteeUsername')
    .trim()
    .isLength({ min: 1, max: 50 })
    .withMessage('Username must be between 1 and 50 characters')
    .matches(/^[a-zA-Z0-9_]+$/)
    .withMessage('Username can only contain letters, numbers, and underscores'),
  body('message')
    .optional()
    .trim()
    .isLength({ max: 200 })
    .withMessage('Invitation message cannot exceed 200 characters')
];

// Validation rules for join request creation
const validateJoinRequestCreation = [
  body('message')
    .optional()
    .trim()
    .isLength({ max: 200 })
    .withMessage('Request message cannot exceed 200 characters')
];

// Validation rules for room creation with type
const validateRoomCreationWithTypes = [
  ...validateRoomCreation,
  body('roomType')
    .optional()
    .isIn(['public', 'private'])
    .withMessage('Room type must be either public or private'),
  body('joinRequestsEnabled')
    .optional()
    .isBoolean()
    .withMessage('joinRequestsEnabled must be a boolean')
];

// Get all rooms for the current tenant using service layer
const getRooms = async (req, res, next) => {
  try {
    const { limit = 50, skip = 0 } = req.query;
    const chatService = req.container.get('chatService');
    const rooms = await chatService.getRooms(
      req.tenantId,
      parseInt(limit),
      parseInt(skip)
    );

    res.json({
      success: true,
      data: rooms
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'getRooms', 
      tenantId: req.tenantId 
    });
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch rooms'
    });
  }
};

// Create new room using service layer
const createRoom = async (req, res, next) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation Error',
        message: errors.array().map(err => err.msg).join(', ')
      });
    }

    const chatService = req.container.get('chatService');
    const room = await chatService.createRoom(req.body, req.user.id, req.tenantId);

    res.status(201).json({
      success: true,
      message: 'Room created successfully',
      data: room
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'createRoom', 
      roomData: req.body,
      userId: req.user.id,
      tenantId: req.tenantId 
    });
    
    res.status(400).json({
      error: error.name || 'Bad Request',
      message: error.message
    });
  }
};

// Get messages for a specific room using service layer
const getMessages = async (req, res, next) => {
  try {
    const { roomId } = req.params;
    const { limit = 50, skip = 0 } = req.query;
    const chatService = req.container.get('chatService');
    const result = await chatService.getMessages(
      roomId,
      req.tenantId,
      parseInt(limit),
      parseInt(skip)
    );

    res.json({
      success: true,
      data: result
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'getMessages', 
      roomId: req.params.roomId,
      tenantId: req.tenantId 
    });
    
    if (error.message.includes('not found')) {
      return res.status(404).json({
        error: 'Not Found',
        message: error.message
      });
    }
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch messages'
    });
  }
};

// Send new message using service layer
const sendMessage = async (req, res, next) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation Error',
        message: errors.array().map(err => err.msg).join(', ')
      });
    }

    const { roomId } = req.params;
    const chatService = req.container.get('chatService');
    const message = await chatService.sendMessage(
      { ...req.body, roomId },
      req.user.id,
      req.tenantId
    );

    res.status(201).json({
      success: true,
      message: 'Message sent successfully',
      data: message
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'sendMessage', 
      messageData: req.body,
      userId: req.user.id,
      tenantId: req.tenantId 
    });
    
    if (error.message.includes('not found')) {
      return res.status(404).json({
        error: 'Not Found',
        message: error.message
      });
    }
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to send message'
    });
  }
};

// Get room details using service layer
const getRoom = async (req, res, next) => {
  try {
    const { roomId } = req.params;
    const chatService = req.container.get('chatService');
    const room = await chatService.getRoomByIdAndTenant(roomId, req.tenantId);
    
    if (!room) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Room not found in this tenant'
      });
    }

    res.json({
      success: true,
      data: room
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'getRoom', 
      roomId: req.params.roomId,
      tenantId: req.tenantId 
    });
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch room'
    });
  }
};

// Delete room using service layer
const deleteRoom = async (req, res, next) => {
  try {
    const { roomId } = req.params;
    const chatService = req.container.get('chatService');
    const room = await chatService.deleteRoom(roomId, req.tenantId);

    res.json({
      success: true,
      message: 'Room deleted successfully',
      data: room
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'deleteRoom', 
      roomId: req.params.roomId,
      tenantId: req.tenantId 
    });
    
    if (error.message.includes('not found')) {
      return res.status(404).json({
        error: 'Not Found',
        message: error.message
      });
    }
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to delete room'
    });
  }
};

// Get room statistics using service layer
const getRoomStats = async (req, res, next) => {
  try {
    const { roomId } = req.params;
    const chatService = req.container.get('chatService');
    const stats = await chatService.getRoomStats(roomId, req.tenantId);

    res.json({
      success: true,
      data: stats
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'getRoomStats', 
      roomId: req.params.roomId,
      tenantId: req.tenantId 
    });
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch room statistics'
    });
  }
};

// Join room using service layer
const joinRoom = async (req, res, next) => {
  try {
    const { roomId } = req.params;
    const chatService = req.container.get('chatService');
    const room = await chatService.joinRoom(roomId, req.user.id, req.tenantId);

    res.json({
      success: true,
      message: 'Joined room successfully',
      data: room
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'joinRoom', 
      roomId: req.params.roomId,
      tenantId: req.tenantId 
    });
    
    if (error.message.includes('not found')) {
      return res.status(404).json({
        error: 'Not Found',
        message: error.message
      });
    }
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to join room'
    });
  }
};

// Leave room using service layer
const leaveRoom = async (req, res, next) => {
  try {
    const { roomId } = req.params;
    const chatService = req.container.get('chatService');
    const result = await chatService.leaveRoom(roomId, req.user.id, req.tenantId);

    res.json({
      success: true,
      message: 'Left room successfully',
      data: result
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'leaveRoom', 
      roomId: req.params.roomId,
      tenantId: req.tenantId 
    });
    
    if (error.message.includes('not found')) {
      return res.status(404).json({
        error: 'Not Found',
        message: error.message
      });
    }
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to leave room'
    });
  }
};

// Get public rooms using service layer
const getPublicRooms = async (req, res, next) => {
  try {
    const { limit = 50, skip = 0 } = req.query;
    const chatService = req.container.get('chatService');
    const rooms = await chatService.getPublicRooms(
      req.tenantId,
      parseInt(limit),
      parseInt(skip)
    );

    res.json({
      success: true,
      data: rooms
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'getPublicRooms', 
      tenantId: req.tenantId 
    });
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch public rooms'
    });
  }
};

// Send invitation to user
const sendInvitation = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation Error',
        message: errors.array().map(err => err.msg).join(', ')
      });
    }

    const { roomId } = req.params;
    const { inviteeUsername, message } = req.body;
    const chatService = req.container.get('chatService');
    
    const invitation = await chatService.sendInvitation(
      roomId,
      req.user.id,
      inviteeUsername,
      message,
      req.tenantId
    );

    res.status(201).json({
      success: true,
      message: 'Invitation sent successfully',
      data: invitation
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'sendInvitation', 
      roomId: req.params.roomId,
      userId: req.user.id,
      tenantId: req.tenantId 
    });
    
    res.status(400).json({
      error: error.name || 'Bad Request',
      message: error.message
    });
  }
};

// Get user's invitations
const getInvitations = async (req, res, next) => {
  try {
    const chatService = req.container.get('chatService');
    const invitations = await chatService.getUserInvitations(req.user.id, req.tenantId);

    res.json({
      success: true,
      data: invitations
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'getInvitations', 
      userId: req.user.id,
      tenantId: req.tenantId 
    });
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch invitations'
    });
  }
};

// Respond to invitation
const respondToInvitation = async (req, res, next) => {
  try {
    const { invitationId } = req.params;
    const { status } = req.body; // 'accepted' or 'declined'
    
    if (!['accepted', 'declined'].includes(status)) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Status must be either accepted or declined'
      });
    }

    const chatService = req.container.get('chatService');
    const result = await chatService.respondToInvitation(
      invitationId,
      req.user.id,
      status,
      req.tenantId
    );

    res.json({
      success: true,
      message: `Invitation ${status} successfully`,
      data: result
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'respondToInvitation', 
      invitationId: req.params.invitationId,
      userId: req.user.id,
      tenantId: req.tenantId 
    });
    
    res.status(400).json({
      error: error.name || 'Bad Request',
      message: error.message
    });
  }
};

// Send join request
const sendJoinRequest = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation Error',
        message: errors.array().map(err => err.msg).join(', ')
      });
    }

    const { roomId } = req.params;
    const { message } = req.body;
    const chatService = req.container.get('chatService');
    
    const joinRequest = await chatService.sendJoinRequest(
      roomId,
      req.user.id,
      req.user.username,
      message,
      req.tenantId
    );

    res.status(201).json({
      success: true,
      message: 'Join request sent successfully',
      data: joinRequest
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'sendJoinRequest', 
      roomId: req.params.roomId,
      userId: req.user.id,
      tenantId: req.tenantId 
    });
    
    res.status(400).json({
      error: error.name || 'Bad Request',
      message: error.message
    });
  }
};

// Get join requests for room owner
const getJoinRequests = async (req, res, next) => {
  try {
    const chatService = req.container.get('chatService');
    const joinRequests = await chatService.getJoinRequestsForOwner(req.user.id, req.tenantId);

    res.json({
      success: true,
      data: joinRequests
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'getJoinRequests', 
      userId: req.user.id,
      tenantId: req.tenantId 
    });
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch join requests'
    });
  }
};

// Respond to join request
const respondToJoinRequest = async (req, res, next) => {
  try {
    const { requestId } = req.params;
    const { status } = req.body; // 'approved' or 'denied'
    
    if (!['approved', 'denied'].includes(status)) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Status must be either approved or denied'
      });
    }

    const chatService = req.container.get('chatService');
    const result = await chatService.respondToJoinRequest(
      requestId,
      req.user.id,
      status,
      req.tenantId
    );

    res.json({
      success: true,
      message: `Join request ${status} successfully`,
      data: result
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'respondToJoinRequest', 
      requestId: req.params.requestId,
      userId: req.user.id,
      tenantId: req.tenantId 
    });
    
    res.status(400).json({
      error: error.name || 'Bad Request',
      message: error.message
    });
  }
};

// Search rooms
const searchRooms = async (req, res, next) => {
  try {
    const { q: query, type } = req.query;
    
    if (!query) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Search query is required'
      });
    }

    const chatService = req.container.get('chatService');
    const rooms = await chatService.searchRooms(query, type, req.tenantId);

    res.json({
      success: true,
      data: rooms
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'searchRooms', 
      query: req.query.q,
      userId: req.user.id,
      tenantId: req.tenantId 
    });
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to search rooms'
    });
  }
};

// Search public rooms (no authentication required)
const searchPublicRooms = async (req, res, next) => {
  try {
    const { q: query } = req.query;
    
    if (!query) {
      return res.status(400).json({
        error: 'Validation Error',
        message: 'Search query is required'
      });
    }

    const chatService = req.container.get('chatService');
    const rooms = await chatService.searchPublicRooms(query);

    res.json({
      success: true,
      data: rooms
    });

  } catch (error) {
    req.logger.logError(error, { 
      operation: 'searchPublicRooms', 
      query: req.query.q 
    });
    
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to search public rooms'
    });
  }
};

module.exports = {
  getRooms,
  createRoom,
  getMessages,
  sendMessage,
  getRoom,
  deleteRoom,
  getRoomStats,
  joinRoom,
  leaveRoom,
  getPublicRooms,
  sendInvitation,
  getInvitations,
  respondToInvitation,
  sendJoinRequest,
  getJoinRequests,
  respondToJoinRequest,
  searchRooms,
  searchPublicRooms,
  validateRoomCreation,
  validateRoomCreationWithTypes,
  validateMessageCreation,
  validateInvitationCreation,
  validateJoinRequestCreation
};
