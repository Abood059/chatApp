const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../auth/middleware');
const { 
  getRooms, 
  createRoom, 
  getMessages, 
  sendMessage, 
  getRoom,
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
} = require('./controller');

// Public routes (no authentication required)
router.get('/rooms/public', getPublicRooms);
router.get('/rooms/public/search', searchPublicRooms);

// Apply authentication middleware to remaining chat routes
router.use(authMiddleware);

// Room routes (authentication required)
router.get('/rooms', getRooms);
router.post('/rooms', validateRoomCreationWithTypes, createRoom);
router.get('/rooms/search', searchRooms);
router.get('/rooms/:roomId', getRoom);
router.post('/rooms/:roomId/join', joinRoom);
router.post('/rooms/:roomId/leave', leaveRoom);

// Invitation routes
router.post('/rooms/:roomId/invitations', validateInvitationCreation, sendInvitation);
router.get('/invitations', getInvitations);
router.put('/invitations/:invitationId/respond', respondToInvitation);

// Join Request routes
router.post('/rooms/:roomId/join-requests', validateJoinRequestCreation, sendJoinRequest);
router.get('/join-requests', getJoinRequests);
router.put('/join-requests/:requestId/respond', respondToJoinRequest);

// Message routes
router.get('/rooms/:roomId/messages', getMessages);
router.post('/rooms/:roomId/messages', validateMessageCreation, sendMessage);

module.exports = router;
