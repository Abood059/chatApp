# Multi-Tenant SaaS Chat Application

A production-ready, multi-tenant chat application built with Node.js, Express, MongoDB, and vanilla frontend technologies. Features complete tenant isolation, JWT authentication, and real-time messaging.

## Features

### Architecture
- **Multi-Tenant SaaS**: Complete data isolation between tenants
- **Modular Design**: Independent modules for tenant, auth, and chat functionality
- **JWT Authentication**: Secure token-based authentication with bcrypt password hashing
- **Tenant Isolation**: Every database query automatically filtered by tenantId
- **Production Ready**: Comprehensive error handling, validation, and security measures

### Frontend
- **Modern Dark Theme**: Beautiful UI with CSS custom properties
- **Responsive Design**: Mobile-friendly layout that works on all devices
- **Real-time Updates**: Message polling every 3 seconds for live chat experience
- **Vanilla JavaScript**: No framework dependencies - pure HTML/CSS/JS

### Backend
- **RESTful API**: Complete API coverage for all functionality
- **MongoDB**: Optimized database with proper indexing
- **Security**: Helmet, CORS, rate limiting, and input validation
- **Scalability**: Modular architecture for easy maintenance and scaling

## Technology Stack

- **Backend**: Node.js, Express.js
- **Database**: MongoDB with Mongoose ODM
- **Authentication**: JWT with bcrypt
- **Frontend**: Vanilla HTML5, CSS3, JavaScript ES6+
- **Security**: Helmet, CORS, express-rate-limit
- **Validation**: express-validator

## Project Structure

```
chat-saas/
├── modules/
│   ├── tenant/
│   │   ├── model.js      # Tenant model with unique indexing
│   │   ├── controller.js # Tenant registration logic
│   │   └── routes.js     # Tenant API routes
│   ├── auth/
│   │   ├── model.js      # User model with tenant isolation
│   │   ├── controller.js # Auth logic (register, login, profile)
│   │   ├── routes.js     # Auth API routes
│   │   └── middleware.js # JWT authentication middleware
│   └── chat/
│       ├── model.js      # Room and Message models with tenant filtering
│       ├── controller.js # Chat logic (rooms, messages)
│       └── routes.js     # Chat API routes
├── public/
│   ├── index.html        # Single-page application
│   ├── css/
│   │   └── style.css     # Dark theme styling
│   └── js/
│       └── app.js        # Frontend JavaScript application
├── app.js                # Express server setup
├── package.json          # Dependencies and scripts
├── .env                  # Environment variables
└── README.md            # This file
```

## Installation

### Prerequisites
- Node.js (v14 or higher)
- MongoDB (v4.4 or higher)
- npm or yarn

### Setup

1. **Clone and install dependencies:**
   ```bash
   cd /home/abood/Project/myChat
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

3. **Start MongoDB:**
   ```bash
   # Make sure MongoDB is running on your system
   mongod
   ```

4. **Start the application:**
   ```bash
   # Development mode with nodemon
   npm run dev
   
   # Production mode
   npm start
   ```

5. **Access the application:**
   Open your browser and navigate to `http://localhost:3000`

## API Endpoints

### Tenant Management
- `POST /api/tenants/register` - Create new tenant (public)

### Authentication
- `POST /api/auth/register` - Register new user (creates tenant if needed)
- `POST /api/auth/login` - User login
- `GET /api/auth/profile` - Get current user profile (protected)

### Chat
- `GET /api/chat/rooms` - List tenant's rooms (protected)
- `POST /api/chat/rooms` - Create new room (protected)
- `GET /api/chat/rooms/:roomId/messages` - Get room messages (protected)
- `POST /api/chat/rooms/:roomId/messages` - Send message (protected)

### Health Check
- `GET /api/health` - Server health status

## Database Schema

### Tenants Collection
```javascript
{
  _id: ObjectId,
  name: String (unique),
  createdAt: Date
}
```

### Users Collection
```javascript
{
  _id: ObjectId,
  tenantId: ObjectId (indexed),
  username: String,
  passwordHash: String,
  createdAt: Date
}
// Compound index: { tenantId: 1, username: 1 } (unique)
```

### Rooms Collection
```javascript
{
  _id: ObjectId,
  tenantId: ObjectId (indexed),
  name: String,
  createdBy: ObjectId,
  createdAt: Date
}
// Compound index: { tenantId: 1, name: 1 } (unique)
```

### Messages Collection
```javascript
{
  _id: ObjectId,
  tenantId: ObjectId (indexed),
  roomId: ObjectId (indexed),
  sender: ObjectId,
  content: String,
  timestamp: Date
}
// Compound index: { tenantId: 1, roomId: 1, timestamp: -1 }
```

## Security Features

- **Tenant Isolation**: Every database query filtered by tenantId
- **JWT Authentication**: Secure token-based authentication
- **Password Hashing**: bcrypt with salt rounds of 12
- **Input Validation**: Comprehensive validation on all inputs
- **Rate Limiting**: Protection against brute force attacks
- **CORS Protection**: Configurable cross-origin resource sharing
- **Helmet.js**: Security headers and protections
- **XSS Prevention**: Input sanitization and output encoding

## Usage Guide

### For Users

1. **Registration**: 
   - Enter your organization name (tenant)
   - Choose a username and password
   - Your tenant will be created automatically if it doesn't exist

2. **Login**:
   - Use your organization name, username, and password
   - JWT tokens are stored securely in localStorage

3. **Chat Features**:
   - Create rooms within your tenant
   - Send and receive messages in real-time
   - Messages are automatically updated every 3 seconds

### For Developers

### Adding New Features

1. **New Modules**: Follow the existing pattern:
   ```
   modules/newfeature/
   ├── model.js      # Database models with tenantId
   ├── controller.js # Business logic
   └── routes.js     # API endpoints
   ```

2. **Tenant Isolation**: Always include tenant filtering:
   ```javascript
   // In controllers
   const results = await Model.find({ tenantId: req.tenantId });
   ```

3. **Authentication**: Protect routes with middleware:
   ```javascript
   router.use(authMiddleware); // Adds req.user and req.tenantId
   ```

### Environment Variables

```bash
PORT=3000                          # Server port
NODE_ENV=development               # Environment mode
MONGODB_URI=mongodb://localhost:27017/chat-saas  # MongoDB connection
JWT_SECRET=your-secret-key         # JWT signing secret
FRONTEND_URL=http://localhost:3000 # Frontend URL for CORS
```

## Development

### Running Tests
```bash
npm test
```

### Development Mode
```bash
npm run dev  # Uses nodemon for auto-restart
```

### Production Deployment
```bash
npm start    # Production mode with optimizations
```

## Production Considerations

### Security
- Change JWT_SECRET to a strong, random value
- Use HTTPS in production
- Set NODE_ENV=production
- Configure proper CORS origins
- Use environment-specific MongoDB credentials

### Performance
- Implement database connection pooling
- Add Redis for session storage
- Consider WebSocket for real-time updates instead of polling
- Implement proper logging and monitoring

### Scaling
- The modular architecture supports horizontal scaling
- Tenant isolation enables multi-database deployment
- Stateless design supports load balancing

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## License

MIT License - feel free to use this project for commercial or personal use.

## Support

For issues and questions, please open an issue on the repository or contact the development team.

---

**Built with ❤️ for secure, scalable multi-tenant applications**
