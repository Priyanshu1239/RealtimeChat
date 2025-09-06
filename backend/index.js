const express = require("express");
const { WebSocketServer } = require("ws");
const http = require("http");
const cors = require("cors"); // You might need to install this: npm install cors

const app = express();
const PORT = 3000;

// Enable CORS for Express routes
app.use(cors());
app.use(express.json());

// Create HTTP server and attach WebSocket to it
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Store connected users
const connectedUsers = new Map(); // Map<websocket, userInfo>
const userList = new Map(); // Map<userId, userInfo>

// Helper function to generate unique message ID
function generateMessageId() {
  return `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// Broadcast helper - sends to all clients
function broadcast(message, excludeWs = null) {
  const messageStr = typeof message === 'string' ? message : JSON.stringify(message);
  console.log("📢 Broadcasting to", wss.clients.size, "clients:", messageStr);
  
  wss.clients.forEach((client) => {
    if (client.readyState === client.OPEN && client !== excludeWs) {
      client.send(messageStr);
    }
  });
}

// Send updated user list to all clients
function broadcastUserList() {
  const users = Array.from(userList.values()).map(user => ({
    id: user.userId,
    name: user.username,
    isOnline: true,
    lastSeen: user.lastSeen
  }));
  
  const userListMessage = {
    type: 'users',
    users: users,
    timestamp: Date.now()
  };
  
  broadcast(userListMessage);
}

// Handle WebSocket connections
wss.on("connection", (ws) => {
  console.log("✅ New client connected");
  
  // Initialize user data
  connectedUsers.set(ws, {
    userId: null,
    username: null,
    joinedAt: Date.now(),
    isTyping: false
  });

  // Handle incoming messages
  ws.on("message", (data) => {
    try {
      const message = JSON.parse(data.toString());
      console.log("📩 Received message:", message);
      
      const userInfo = connectedUsers.get(ws);
      
      switch (message.type) {
        case 'join':
          // User joining with username
          userInfo.userId = message.userId;
          userInfo.username = message.sender;
          userInfo.lastSeen = Date.now();
          
          // Add to user list
          userList.set(message.userId, {
            userId: message.userId,
            username: message.sender,
            ws: ws,
            lastSeen: Date.now()
          });
          
          console.log(`👤 User ${message.sender} (${message.userId}) joined - Total users: ${userList.size}`);
          
          // Broadcast join message to all clients
          const joinMessage = {
            type: 'join',
            sender: message.sender,
            userId: message.userId,
            timestamp: Date.now(),
            id: generateMessageId()
          };
          
          // Send join message to all clients
          wss.clients.forEach((client) => {
            if (client.readyState === client.OPEN) {
              client.send(JSON.stringify(joinMessage));
            }
          });
          
          // Send updated user list to all clients
          setTimeout(() => {
            broadcastUserList();
          }, 100); // Small delay to ensure join message is processed first
          break;
          
        case 'leave':
          // User leaving
          if (userInfo.username) {
            console.log(`👋 User ${userInfo.username} left`);
            
            const leaveMessage = {
              type: 'leave',
              sender: userInfo.username,
              userId: userInfo.userId,
              timestamp: Date.now(),
              id: generateMessageId()
            };
            broadcast(leaveMessage);
            
            // Remove from user list
            if (userInfo.userId) {
              userList.delete(userInfo.userId);
            }
            
            // Send updated user list
            broadcastUserList();
          }
          break;
          
        case 'message':
          // Regular chat message
          if (userInfo.username) {
            const chatMessage = {
              type: 'message',
              text: message.text,
              sender: message.sender,
              userId: message.userId,
              timestamp: message.timestamp || Date.now(),
              id: message.id || generateMessageId()
            };
            
            console.log(`💬 ${message.sender}: ${message.text}`);
            
            // Broadcast to all clients (including sender for consistency)
            broadcast(chatMessage);
          }
          break;
          
        case 'typing':
          // Typing indicator
          if (userInfo.username) {
            userInfo.isTyping = message.isTyping;
            
            const typingMessage = {
              type: 'typing',
              sender: message.sender,
              userId: message.userId,
              isTyping: message.isTyping,
              timestamp: Date.now()
            };
            
            console.log(`⌨️  ${message.sender} is ${message.isTyping ? 'typing' : 'stopped typing'}`);
            
            // Broadcast typing status to others (exclude sender)
            broadcast(typingMessage, ws);
          }
          break;
          
        default:
          console.log("❓ Unknown message type:", message.type);
      }
      
    } catch (error) {
      // Handle plain text messages (fallback for simple servers)
      console.log("📩 Plain text message:", data.toString());
      
      const userInfo = connectedUsers.get(ws);
      if (userInfo.username) {
        const plainMessage = {
          type: 'message',
          text: data.toString(),
          sender: userInfo.username,
          userId: userInfo.userId,
          timestamp: Date.now(),
          id: generateMessageId()
        };
        broadcast(plainMessage);
      }
    }
  });

  // Handle client disconnect
  ws.on("close", () => {
    const userInfo = connectedUsers.get(ws);
    console.log("❌ Client disconnected");
    
    if (userInfo && userInfo.username) {
      console.log(`👋 User ${userInfo.username} disconnected`);
      
      // Broadcast leave message
      const leaveMessage = {
        type: 'leave',
        sender: userInfo.username,
        userId: userInfo.userId,
        timestamp: Date.now(),
        id: generateMessageId()
      };
      broadcast(leaveMessage);
      
      // Remove from user list
      if (userInfo.userId) {
        userList.delete(userInfo.userId);
      }
      
      // Send updated user list
      broadcastUserList();
    }
    
    // Clean up
    connectedUsers.delete(ws);
  });

  // Handle connection errors
  ws.on("error", (error) => {
    console.error("❌ WebSocket error:", error);
    const userInfo = connectedUsers.get(ws);
    if (userInfo && userInfo.userId) {
      userList.delete(userInfo.userId);
    }
    connectedUsers.delete(ws);
  });
});

// REST API endpoints for monitoring
app.get("/", (req, res) => {
  res.json({
    message: "Chat Server is running! 🚀",
    connectedClients: wss.clients.size,
    registeredUsers: userList.size,
    uptime: process.uptime()
  });
});

app.get("/users", (req, res) => {
  const users = Array.from(userList.values()).map(user => ({
    userId: user.userId,
    username: user.username,
    lastSeen: user.lastSeen
  }));
  res.json({ users, count: users.length });
});

app.get("/stats", (req, res) => {
  res.json({
    totalConnections: wss.clients.size,
    registeredUsers: userList.size,
    uptime: process.uptime(),
    serverStarted: new Date(Date.now() - process.uptime() * 1000).toISOString()
  });
});

// Handle server shutdown gracefully
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  
  // Notify all clients
  const shutdownMessage = {
    type: 'system',
    text: 'Server is shutting down...',
    sender: 'System',
    timestamp: Date.now()
  };
  broadcast(shutdownMessage);
  
  // Close all connections
  wss.clients.forEach((ws) => {
    ws.close(1001, 'Server shutdown');
  });
  
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

// Start server
server.listen(PORT, () => {
  console.log(`🚀 Chat Server running on http://localhost:${PORT}`);
  console.log(`📡 WebSocket server ready for connections`);
  console.log(`📊 API endpoints:`);
  console.log(`   GET / - Server status`);
  console.log(`   GET /users - Connected users`);
  console.log(`   GET /stats - Server statistics`);
});

// Periodic cleanup of inactive connections
setInterval(() => {
  const now = Date.now();
  const timeout = 5 * 60 * 1000; // 5 minutes
  
  wss.clients.forEach((ws) => {
    const userInfo = connectedUsers.get(ws);
    if (userInfo && (now - userInfo.lastSeen > timeout)) {
      console.log(`🧹 Cleaning up inactive connection: ${userInfo.username}`);
      ws.close(1000, 'Inactive connection');
    }
  });
}, 60000); // Check every minute