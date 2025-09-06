import React, { useEffect, useState, useRef, useCallback } from "react";

interface Message {
  id: string;
  text: string;
  sender: string;
  timestamp: number;
  isOwn: boolean;
  type: 'message' | 'system' | 'join' | 'leave';
}

interface User {
  id: string;
  name: string;
  isOnline: boolean;
  lastSeen: number;
}

const WebSocketClient: React.FC = () => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState<string>("");
  const [ws, setWs] = useState<WebSocket | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'disconnected' | 'error'>('disconnected');
  const [username, setUsername] = useState<string>("");
  const [isUsernameSet, setIsUsernameSet] = useState<boolean>(false);
  const [userId] = useState<string>(() => `user_${Math.random().toString(36).substr(2, 9)}`);
  const [onlineUsers, setOnlineUsers] = useState<User[]>([]);
  const [isTyping, setIsTyping] = useState<string[]>([]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [reconnectAttempts, setReconnectAttempts] = useState(0);

  const maxReconnectAttempts = 5;
  const reconnectDelay = 3000;

  const connect = useCallback(() => {
    if (ws?.readyState === WebSocket.OPEN) return;

    setConnectionStatus('connecting');
    const socket = new WebSocket("ws://localhost:3000");

    socket.onopen = () => {
      console.log("✅ Connected to WebSocket server");
      setConnectionStatus('connected');
      setReconnectAttempts(0);
      
      // Send join message with username
      if (isUsernameSet) {
        const joinMessage = {
          type: 'join',
          sender: username,
          userId: userId,
          timestamp: Date.now()
        };
        socket.send(JSON.stringify(joinMessage));
      }
    };

    socket.onmessage = (event: MessageEvent) => {
      console.log("📩 Raw message from server:", event.data);
      
      try {
        const parsedMessage = JSON.parse(event.data);
        console.log("📩 Parsed message:", parsedMessage);
        
        // Handle different message types
        switch (parsedMessage.type) {
          case 'message':
            const newMessage: Message = {
              id: parsedMessage.id || `msg_${Date.now()}_${Math.random()}`,
              text: parsedMessage.text || parsedMessage.message,
              sender: parsedMessage.sender,
              timestamp: parsedMessage.timestamp || Date.now(),
              isOwn: parsedMessage.userId === userId,
              type: 'message'
            };
            setMessages(prev => [...prev, newMessage]);
            break;
            
          case 'join':
            const joinMessage: Message = {
              id: `join_${Date.now()}_${Math.random()}`,
              text: `${parsedMessage.sender} joined the chat`,
              sender: 'System',
              timestamp: parsedMessage.timestamp || Date.now(),
              isOwn: false,
              type: 'join'
            };
            setMessages(prev => [...prev, joinMessage]);
            break;
            
          case 'leave':
            const leaveMessage: Message = {
              id: `leave_${Date.now()}_${Math.random()}`,
              text: `${parsedMessage.sender} left the chat`,
              sender: 'System',
              timestamp: parsedMessage.timestamp || Date.now(),
              isOwn: false,
              type: 'leave'
            };
            setMessages(prev => [...prev, leaveMessage]);
            break;
            
          case 'users':
            setOnlineUsers(parsedMessage.users || []);
            break;
            
          case 'typing':
            if (parsedMessage.isTyping && parsedMessage.userId !== userId) {
              setIsTyping(prev => [...prev.filter(u => u !== parsedMessage.sender), parsedMessage.sender]);
            } else {
              setIsTyping(prev => prev.filter(u => u !== parsedMessage.sender));
            }
            break;
            
          default:
            // Fallback for plain text or unknown format
            const fallbackMessage: Message = {
              id: `msg_${Date.now()}_${Math.random()}`,
              text: parsedMessage.text || event.data,
              sender: parsedMessage.sender || "Unknown",
              timestamp: parsedMessage.timestamp || Date.now(),
              isOwn: false,
              type: 'message'
            };
            setMessages(prev => [...prev, fallbackMessage]);
        }
      } catch (error) {
        // Fallback for plain text messages
        console.log("📩 Plain text message:", event.data);
        const newMessage: Message = {
          id: `msg_${Date.now()}_${Math.random()}`,
          text: event.data,
          sender: "Unknown",
          timestamp: Date.now(),
          isOwn: false,
          type: 'message'
        };
        setMessages(prev => [...prev, newMessage]);
      }
    };

    socket.onclose = (event) => {
      console.log("⚠️ WebSocket connection closed", event.code, event.reason);
      setConnectionStatus('disconnected');
      setWs(null);
      setOnlineUsers([]);
      setIsTyping([]);

      const systemMessage: Message = {
        id: `sys_${Date.now()}`,
        text: "Connection lost",
        sender: "System",
        timestamp: Date.now(),
        isOwn: false,
        type: 'system'
      };
      setMessages(prev => [...prev, systemMessage]);

      if (event.code !== 1000 && reconnectAttempts < maxReconnectAttempts) {
        setReconnectAttempts(prev => prev + 1);
        reconnectTimeoutRef.current = setTimeout(() => {
          console.log(`Attempting to reconnect... (${reconnectAttempts + 1}/${maxReconnectAttempts})`);
          connect();
        }, reconnectDelay);
      }
    };

    socket.onerror = (error) => {
      console.error("❌ WebSocket error:", error);
      setConnectionStatus('error');
    };

    setWs(socket);
  }, [reconnectAttempts, ws, userId, username, isUsernameSet]);

  useEffect(() => {
    if (isUsernameSet) {
      connect();
    }

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      if (ws) {
        // Send leave message before closing
        const leaveMessage = {
          type: 'leave',
          sender: username,
          userId: userId,
          timestamp: Date.now()
        };
        ws.send(JSON.stringify(leaveMessage));
        ws.close(1000, 'Component unmounting');
      }
    };
  }, [isUsernameSet]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleUsernameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (username.trim()) {
      setIsUsernameSet(true);
    }
  };

  const sendMessage = useCallback(() => {
    if (ws && ws.readyState === WebSocket.OPEN && input.trim() !== "") {
      const messageData = {
        type: 'message',
        text: input.trim(),
        sender: username,
        userId: userId,
        timestamp: Date.now(),
        id: `msg_${Date.now()}_${userId}`
      };
      
      console.log("📤 Sending message:", messageData);
      ws.send(JSON.stringify(messageData));
      setInput("");
      
      // Stop typing indicator
      sendTypingIndicator(false);
    }
  }, [ws, input, username, userId]);

  const sendTypingIndicator = (isTyping: boolean) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      const typingData = {
        type: 'typing',
        sender: username,
        userId: userId,
        isTyping: isTyping
      };
      ws.send(JSON.stringify(typingData));
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInput(e.target.value);
    
    // Send typing indicator
    sendTypingIndicator(true);
    
    // Clear previous timeout
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    
    // Set timeout to stop typing indicator
    typingTimeoutRef.current = setTimeout(() => {
      sendTypingIndicator(false);
    }, 2000);
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const getStatusColor = () => {
    switch (connectionStatus) {
      case 'connected': return '#10B981';
      case 'connecting': return '#F59E0B';
      case 'disconnected': return '#6B7280';
      case 'error': return '#EF4444';
      default: return '#6B7280';
    }
  };

  const formatTime = (timestamp: number) => {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const getMessageStyle = (msg: Message) => {
    switch (msg.type) {
      case 'system':
      case 'join':
      case 'leave':
        return 'bg-gray-100 text-gray-600 text-center text-sm py-1 px-3 rounded-full mx-auto';
      case 'message':
        return msg.isOwn 
          ? 'bg-blue-500 text-white ml-auto' 
          : 'bg-white text-gray-800 border border-gray-200';
      default:
        return 'bg-gray-100 text-gray-600';
    }
  };

  // Username setup screen
  if (!isUsernameSet) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl p-8 w-full max-w-md">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold text-gray-800 mb-2">Join Chat Room</h1>
            <p className="text-gray-600">Enter your username to start chatting</p>
          </div>
          
          <form onSubmit={handleUsernameSubmit} className="space-y-4">
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Your username"
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-lg"
              maxLength={20}
              required
            />
            <button
              type="submit"
              disabled={!username.trim()}
              className="w-full py-3 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors text-lg font-medium"
            >
              Join Chat
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Main chat interface
  return (
    <div className="min-h-screen bg-gray-100 flex">
      {/* Sidebar with online users */}
      <div className="w-64 bg-white border-r border-gray-200 flex flex-col">
        <div className="p-4 border-b border-gray-200">
          <h2 className="font-bold text-gray-800">Chat Room</h2>
          <div className="flex items-center space-x-2 mt-2">
            <div className="w-2 h-2 rounded-full" style={{ backgroundColor: getStatusColor() }} />
            <span className="text-sm text-gray-600">{connectionStatus}</span>
          </div>
        </div>
        
        <div className="flex-1 p-4">
          <h3 className="font-medium text-gray-700 mb-3">Online ({onlineUsers.length})</h3>
          <div className="space-y-2">
            {onlineUsers.map((user) => (
              <div key={user.id} className="flex items-center space-x-2">
                <div className="w-2 h-2 rounded-full bg-green-400" />
                <span className="text-sm text-gray-700">{user.name}</span>
                {user.id === userId && <span className="text-xs text-gray-500">(you)</span>}
              </div>
            ))}
            {onlineUsers.length === 0 && (
              <p className="text-sm text-gray-500 italic">No users online</p>
            )}
          </div>
        </div>
      </div>

      {/* Main chat area */}
      <div className="flex-1 flex flex-col">
        {/* Header */}
        <div className="bg-white border-b border-gray-200 p-4">
          <div className="flex justify-between items-center">
            <h1 className="text-xl font-bold text-gray-800">General Chat</h1>
            <div className="text-sm text-gray-600">
              Welcome, <span className="font-medium">{username}</span>
            </div>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 p-4 overflow-y-auto bg-gray-50">
          <div className="space-y-4 max-w-4xl mx-auto">
            {messages.length === 0 ? (
              <div className="text-center text-gray-500 py-12">
                <p className="text-lg">Welcome to the chat room!</p>
                <p>Start a conversation by typing a message below.</p>
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className={`flex ${msg.type === 'system' || msg.type === 'join' || msg.type === 'leave' ? 'justify-center' : msg.isOwn ? 'justify-end' : 'justify-start'}`}>
                  <div className={`p-3 rounded-lg max-w-md break-words ${getMessageStyle(msg)}`}>
                    {msg.type === 'message' && !msg.isOwn && (
                      <div className="text-xs font-medium text-blue-600 mb-1">{msg.sender}</div>
                    )}
                    <div className="text-sm">{msg.text}</div>
                    <div className={`text-xs mt-1 opacity-70 ${msg.type === 'system' || msg.type === 'join' || msg.type === 'leave' ? 'text-center' : ''}`}>
                      {formatTime(msg.timestamp)}
                    </div>
                  </div>
                </div>
              ))
            )}
            
            {/* Typing indicators */}
            {isTyping.length > 0 && (
              <div className="flex justify-start">
                <div className="bg-gray-200 text-gray-600 px-3 py-2 rounded-lg text-sm">
                  {isTyping.join(', ')} {isTyping.length === 1 ? 'is' : 'are'} typing...
                </div>
              </div>
            )}
            
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Message input */}
        <div className="bg-white border-t border-gray-200 p-4">
          <div className="flex space-x-2 max-w-4xl mx-auto">
            <input
              type="text"
              value={input}
              onChange={handleInputChange}
              placeholder="Type your message..."
              className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              onKeyDown={handleKeyPress}
              disabled={connectionStatus !== 'connected'}
            />
            <button 
              onClick={sendMessage} 
              disabled={connectionStatus !== 'connected' || !input.trim()}
              className="px-6 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors font-medium"
            >
              Send
            </button>
          </div>
        </div>
      </div>

      {/* Reconnection modal */}
      {reconnectAttempts >= maxReconnectAttempts && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg p-6 max-w-sm w-full">
            <h3 className="text-lg font-bold text-red-600 mb-2">Connection Lost</h3>
            <p className="text-gray-600 mb-4">Unable to connect to the chat server. Please try again.</p>
            <button 
              onClick={() => {
                setReconnectAttempts(0);
                connect();
              }}
              className="w-full py-2 bg-blue-500 text-white rounded hover:bg-blue-600"
            >
              Retry Connection
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default WebSocketClient;