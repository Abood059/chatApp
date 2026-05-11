# Multi-Tenant Chat API Documentation

## Overview

This is a comprehensive REST API for a multi-tenant chat SaaS application. The API provides complete functionality for user authentication, chat management, tenant administration, and super admin operations.

## Base URL

```
http://localhost:3000/api
```

## Authentication

The API uses JWT (JSON Web Token) authentication. Include the token in the Authorization header:

```
Authorization: Bearer <your-jwt-token>
```

## Response Format

All responses follow this consistent format:

### Success Response
```json
{
  "success": true,
  "message": "Operation completed successfully",
  "data": { ... }
}
```

### Error Response
```json
{
  "error": "Error Type",
  "message": "Detailed error message"
}
```

## API Endpoints

### Authentication Endpoints

| Method | Path | Description | Authentication | Request Body | Response |
|--------|------|-------------|----------------|--------------|----------|
| POST | `/auth/register` | Register new user and tenant | None | `tenantName` (string, required), `username` (string, required), `password` (string, required) | 201 - User registered with token |
| POST | `/auth/login` | User login | None | `tenantName` (string, required), `username` (string, required), `password` (string, required) | 200 - Login successful with token |
| GET | `/auth/profile` | Get current user profile | Bearer Token | None | 200 - User profile data |

**Request Examples:**

Register User:
```json
POST /auth/register
{
  "tenantName": "Acme Corp",
  "username": "john_doe",
  "password": "SecurePass123!"
}
```

Login User:
```json
POST /auth/login
{
  "tenantName": "Acme Corp",
  "username": "john_doe",
  "password": "SecurePass123!"
}
```

### Chat Endpoints

| Method | Path | Description | Authentication | Request Body | Response |
|--------|------|-------------|----------------|--------------|----------|
| GET | `/chat/rooms` | Get all rooms for current tenant | Bearer Token | Query: `limit` (number, default 50), `skip` (number, default 0) | 200 - Array of rooms |
| POST | `/chat/rooms` | Create new room | Bearer Token | `name` (string, required), `roomType` (string: "public"|"private", optional), `joinRequestsEnabled` (boolean, optional) | 201 - Created room |
| GET | `/chat/rooms/:roomId` | Get room details | Bearer Token | None | 200 - Room details |
| GET | `/chat/rooms/:roomId/messages` | Get room messages | Bearer Token | Query: `limit` (number, default 50), `skip` (number, default 0) | 200 - Messages array |
| POST | `/chat/rooms/:roomId/messages` | Send message to room | Bearer Token | `content` (string, required, 1-1000 chars) | 201 - Created message |
| POST | `/chat/rooms/:roomId/join` | Join a room | Bearer Token | None | 200 - Join confirmation |
| POST | `/chat/rooms/:roomId/leave` | Leave a room | Bearer Token | None | 200 - Leave confirmation |
| GET | `/chat/rooms/public` | Get all public rooms | None | Query: `limit` (number, default 50), `skip` (number, default 0) | 200 - Public rooms array |
| GET | `/chat/rooms/public/search` | Search public rooms | None | Query: `q` (string, required) | 200 - Search results |
| GET | `/chat/rooms/search` | Search rooms (authenticated) | Bearer Token | Query: `q` (string, required), `type` (string: "public"|"private", optional) | 200 - Search results |

**Request Examples:**

Create Room:
```json
POST /chat/rooms
{
  "name": "General Discussion",
  "roomType": "public",
  "joinRequestsEnabled": true
}
```

Send Message:
```json
POST /chat/rooms/123/messages
{
  "content": "Hello everyone!"
}
```

### Invitation Endpoints

| Method | Path | Description | Authentication | Request Body | Response |
|--------|------|-------------|----------------|--------------|----------|
| POST | `/chat/rooms/:roomId/invitations` | Send room invitation | Bearer Token | `inviteeUsername` (string, required), `message` (string, optional, max 200 chars) | 201 - Invitation sent |
| GET | `/chat/invitations` | Get user's invitations | Bearer Token | None | 200 - Invitations array |
| PUT | `/chat/invitations/:invitationId/respond` | Respond to invitation | Bearer Token | `status` (string: "accepted"|"declined", required) | 200 - Response processed |

**Request Examples:**

Send Invitation:
```json
POST /chat/rooms/123/invitations
{
  "inviteeUsername": "jane_doe",
  "message": "Join our discussion!"
}
```

Respond to Invitation:
```json
PUT /chat/invitations/456/respond
{
  "status": "accepted"
}
```

### Join Request Endpoints

| Method | Path | Description | Authentication | Request Body | Response |
|--------|------|-------------|----------------|--------------|----------|
| POST | `/chat/rooms/:roomId/join-requests` | Send join request | Bearer Token | `message` (string, optional, max 200 chars) | 201 - Request sent |
| GET | `/chat/join-requests` | Get join requests for room owner | Bearer Token | None | 200 - Join requests array |
| PUT | `/chat/join-requests/:requestId/respond` | Respond to join request | Bearer Token | `status` (string: "approved"|"denied", required) | 200 - Response processed |

**Request Examples:**

Send Join Request:
```json
POST /chat/rooms/123/join-requests
{
  "message": "I would like to join this room"
}
```

Respond to Join Request:
```json
PUT /chat/join-requests/789/respond
{
  "status": "approved"
}
```

### Tenant Endpoints

| Method | Path | Description | Authentication | Request Body | Response |
|--------|------|-------------|----------------|--------------|----------|
| POST | `/tenants/register` | Create new tenant | None | `name` (string, required, 2-50 chars) | 201 - Tenant created |
| GET | `/tenants` | Get all tenants (admin only) | Bearer Token | Query: `limit` (number, default 50), `skip` (number, default 0) | 200 - Tenants array |
| GET | `/tenants/:id` | Get tenant by ID (admin only) | Bearer Token | None | 200 - Tenant details |

**Request Examples:**

Create Tenant:
```json
POST /tenants/register
{
  "name": "New Company"
}
```

### Super Admin Endpoints

| Method | Path | Description | Authentication | Request Body | Response |
|--------|------|-------------|----------------|--------------|----------|
| GET | `/superadmin/stats` | Get system statistics | Super Admin Token | None | 200 - System stats |
| GET | `/superadmin/tenants` | Get all tenants with stats | Super Admin Token | Query: `limit` (number, default 50), `skip` (number, default 0), `search` (string, optional), `status` (string, optional) | 200 - Tenants with stats |
| GET | `/superadmin/tenants/:id` | Get tenant details with users | Super Admin Token | None | 200 - Tenant details and users |
| PUT | `/superadmin/tenants/:id` | Update tenant | Super Admin Token | `name` (string, optional), `maxUsers` (number, optional), `subscriptionStatus` (string: "active"|"inactive"|"suspended"|"trial", optional) | 200 - Updated tenant |
| PATCH | `/superadmin/tenants/:id/status` | Toggle tenant status | Super Admin Token | `isActive` (boolean, required) | 200 - Status updated |
| DELETE | `/superadmin/tenants/:id` | Delete tenant and all users | Super Admin Token | None | 200 - Deletion confirmation |
| GET | `/superadmin/users` | Get all users across tenants | Super Admin Token | Query: `limit` (number, default 50), `skip` (number, default 0), `search` (string, optional), `role` (string, optional) | 200 - Users array |
| PATCH | `/superadmin/users/:id/status` | Update user status | Super Admin Token | `isActive` (boolean, optional), `role` (string: "user"|"admin", optional) | 200 - Updated user |

**Request Examples:**

Update Tenant:
```json
PUT /superadmin/tenants/123
{
  "name": "Updated Company Name",
  "maxUsers": 100,
  "subscriptionStatus": "active"
}
```

Toggle Tenant Status:
```json
PATCH /superadmin/tenants/123/status
{
  "isActive": false
}
```

### Utility Endpoints

| Method | Path | Description | Authentication | Request Body | Response |
|--------|------|-------------|----------------|--------------|----------|
| GET | `/health` | Health check endpoint | None | None | 200 - Service health status |
| GET | `/metrics` | System metrics | None | None | 200 - System metrics |

## Error Codes

| Status Code | Description | Common Scenarios |
|-------------|-------------|------------------|
| 200 | OK | Successful operation |
| 201 | Created | Resource successfully created |
| 400 | Bad Request | Validation errors, invalid input |
| 401 | Unauthorized | Missing/invalid token, authentication failed |
| 403 | Forbidden | Insufficient permissions |
| 404 | Not Found | Resource doesn't exist |
| 500 | Internal Server Error | Server error, database issues |

## Rate Limiting

API requests are rate-limited to prevent abuse. Specific limits vary by endpoint and user role.

## CORS

The API supports Cross-Origin Resource Sharing (CORS) for web applications. Configure allowed origins in the environment variables.

## Pagination

List endpoints support pagination using `limit` and `skip` query parameters:
- `limit`: Number of items to return (default: 50, max: 100)
- `skip`: Number of items to skip (default: 0)

## Search

Search endpoints use the `q` query parameter for search terms and support partial matching with case-insensitive search.

## Multi-Tenancy

All tenant-specific operations are automatically isolated by tenant ID based on the authenticated user's context.

## WebSocket Support

While this API documentation covers REST endpoints, the application also supports real-time messaging via WebSocket connections at `/socket.io`.

## Examples

### Complete User Registration and Room Creation Flow

1. **Register User and Tenant**
```bash
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "tenantName": "My Company",
    "username": "john_doe",
    "password": "SecurePass123!"
  }'
```

2. **Login**
```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "tenantName": "My Company",
    "username": "john_doe",
    "password": "SecurePass123!"
  }'
```

3. **Create Room** (using token from login response)
```bash
curl -X POST http://localhost:3000/api/chat/rooms \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <your-jwt-token>" \
  -d '{
    "name": "General Chat",
    "roomType": "public"
  }'
```

4. **Send Message**
```bash
curl -X POST http://localhost:3000/api/chat/rooms/123/messages \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <your-jwt-token>" \
  -d '{
    "content": "Hello, world!"
  }'
```

## SDK and Integration

The API is designed to work seamlessly with any HTTP client. The consistent response format and comprehensive error handling make it easy to integrate with web applications, mobile apps, or other services.

## Support

For API support and questions, refer to the application logs or contact the development team.
