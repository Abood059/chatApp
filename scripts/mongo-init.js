// MongoDB initialization script for Docker
// This script runs when the MongoDB container starts for the first time

// Switch to admin database
db = db.getSiblingDB('admin');

// Create admin user
db.createUser({
  user: 'admin',
  pwd: 'password123',
  roles: [
    {
      role: 'userAdminAnyDatabase',
      db: 'admin'
    },
    {
      role: 'readWriteAnyDatabase',
      db: 'admin'
    }
  ]
});

// Switch to application database
db = db.getSiblingDB('chat-saas');

// Create application user
db.createUser({
  user: 'chatapp',
  pwd: 'chatapp123',
  roles: [
    {
      role: 'readWrite',
      db: 'chat-saas'
    }
  ]
});

// Create indexes for performance
db.tenants.createIndex({ "name": 1 }, { unique: true });
db.users.createIndex({ "tenantId": 1, "username": 1 }, { unique: true });
db.rooms.createIndex({ "tenantId": 1, "name": 1 }, { unique: true });
db.messages.createIndex({ "roomId": 1, "createdAt": -1 });
db.messages.createIndex({ "tenantId": 1, "roomId": 1 });

// Create collections with validation
db.createCollection('tenants', {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['name'],
      properties: {
        name: {
          bsonType: 'string',
          minLength: 2,
          maxLength: 50
        }
      }
    }
  }
});

db.createCollection('users', {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['tenantId', 'username', 'passwordHash'],
      properties: {
        tenantId: {
          bsonType: 'objectId'
        },
        username: {
          bsonType: 'string',
          minLength: 3,
          maxLength: 30
        },
        passwordHash: {
          bsonType: 'string'
        }
      }
    }
  }
});

db.createCollection('rooms', {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['tenantId', 'name', 'createdBy'],
      properties: {
        tenantId: {
          bsonType: 'objectId'
        },
        name: {
          bsonType: 'string',
          minLength: 1,
          maxLength: 50
        },
        createdBy: {
          bsonType: 'objectId'
        }
      }
    }
  }
});

db.createCollection('messages', {
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['tenantId', 'roomId', 'sender', 'content'],
      properties: {
        tenantId: {
          bsonType: 'objectId'
        },
        roomId: {
          bsonType: 'objectId'
        },
        sender: {
          bsonType: 'objectId'
        },
        content: {
          bsonType: 'string',
          minLength: 1,
          maxLength: 1000
        }
      }
    }
  }
});

print('MongoDB initialization completed successfully');
