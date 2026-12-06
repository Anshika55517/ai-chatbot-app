'use client';

import React, { useEffect, useRef, useState } from 'react';
import { apiRequest, getSocket } from '../lib/api';

interface Message {
  _id?: string;
  sender: 'user' | 'bot';
  text: string;
  rating?: 'up' | 'down' | null;
  createdAt?: string;
}

interface ChatSession {
  _id: string;
  title: string;
  category: 'casual' | 'professional' | 'creative' | 'coding';
  messages: Message[];
  updatedAt?: string;
}

interface UserProfile {
  id: string;
  name: string;
  email: string;
  botName: string;
  theme: 'light' | 'dark';
  role: string;
}

interface AnalyticsData {
  totalUsers: number;
  totalChats: number;
  totalMessages: number;
  positiveRatings: number;
}

export default function HomePage() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [category, setCategory] = useState<'casual' | 'professional' | 'creative' | 'coding'>('casual');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState('');

  // Personalization & Analytics states
  const [botNameInput, setBotNameInput] = useState('Nova AI');
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [showSettings, setShowSettings] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // LocalStorage se saved login restore karna
  useEffect(() => {
    const savedToken = localStorage.getItem('chat_token');
    const savedUser = localStorage.getItem('chat_user');
    if (savedToken && savedUser) {
      try {
        const parsedUser: UserProfile = JSON.parse(savedUser);
        setToken(savedToken);
        setUser(parsedUser);
        setBotNameInput(parsedUser.botName || 'Nova AI');
        setTheme(parsedUser.theme || 'dark');
      } catch {
        localStorage.removeItem('chat_token');
        localStorage.removeItem('chat_user');
      }
    }
  }, []);

  // Chat history load karna aur Socket.io listeners lagana
  useEffect(() => {
    if (!token) return;

    const loadHistory = async () => {
      try {
        const data = await apiRequest('/api/chat/history', {}, token);
        const list: ChatSession[] = data.chats || [];
        setChats(list);
        if (list.length > 0) {
          setActiveChatId(list[0]._id);
          setMessages(list[0].messages || []);
          setCategory(list[0].category || 'casual');
        }
      } catch (err: unknown) {
        setChatError(err instanceof Error ? err.message : 'Failed to load chats');
      }
    };

    loadHistory();

    const socket = getSocket();
    const handleLiveMessage = (payload: { chatId?: string; message?: Message }) => {
      if (payload?.message && payload.chatId && payload.chatId === activeChatId) {
        setMessages((prev) => {
          const exists = prev.some(
            (m) => m.text === payload.message?.text && m.sender === payload.message?.sender
          );
          return exists ? prev : [...prev, payload.message as Message];
        });
      }
    };

    socket.on('receive_message', handleLiveMessage);
    return () => {
      socket.off('receive_message', handleLiveMessage);
    };
  }, [token, activeChatId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);

    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body = authMode === 'login' ? { email, password } : { name, email, password };
      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });

      localStorage.setItem('chat_token', data.token);
      localStorage.setItem('chat_user', JSON.stringify(data.user));
      setToken(data.token);
      setUser(data.user);
      setBotNameInput(data.user.botName || 'Nova AI');
      setTheme(data.user.theme || 'dark');
      setName('');
      setEmail('');
      setPassword('');
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('chat_token');
    localStorage.removeItem('chat_user');
    setToken(null);
    setUser(null);
    setChats([]);
    setActiveChatId(null);
    setMessages([]);
  };

  const startNewChat = () => {
    setActiveChatId(null);
    setMessages([]);
    setChatError('');
  };

  const selectChat = (chat: ChatSession) => {
    setActiveChatId(chat._id);
    setMessages(chat.messages || []);
    setCategory(chat.category || 'casual');
    setChatError('');
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !token || sending) return;

    const textToSend = input.trim();
    setInput('');
    setChatError('');
    setSending(true);

    const optimisticUserMsg: Message = { sender: 'user', text: textToSend };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    const socket = getSocket();
    socket.emit('send_message', { chatId: activeChatId, message: optimisticUserMsg });

    try {
      const data = await apiRequest(
        '/api/chat/message',
        {
          method: 'POST',
          body: JSON.stringify({
            message: textToSend,
            chatId: activeChatId,
            category,
          }),
        },
        token
      );

      const updatedChat: ChatSession = data.chat;
      setActiveChatId(updatedChat._id);
      setMessages(updatedChat.messages || []);

      setChats((prev) => {
        const filtered = prev.filter((c) => c._id !== updatedChat._id);
        return [updatedChat, ...filtered];
      });

      const lastBotMsg = updatedChat.messages[updatedChat.messages.length - 1];
      if (lastBotMsg) {
        socket.emit('send_message', { chatId: updatedChat._id, message: lastBotMsg });
      }
    } catch (err: unknown) {
      setChatError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  const handleRateMessage = async (messageId: string | undefined, rating: 'up' | 'down') => {
    if (!token || !activeChatId || !messageId) return;
    try {
      const data = await apiRequest(
        `/api/chat/${activeChatId}/messages/${messageId}/rate`,
        {
          method: 'PATCH',
          body: JSON.stringify({ rating }),
        },
        token
      );
      setMessages(data.chat.messages || []);
    } catch {
      // Rating error ignore safely
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      const data = await apiRequest(
        '/api/auth/preferences',
        {
          method: 'PUT',
          body: JSON.stringify({ botName: botNameInput, theme }),
        },
        token
      );
      setUser(data.user);
      localStorage.setItem('chat_user', JSON.stringify(data.user));
      setShowSettings(false);
    } catch {
      // Ignore error
    }
  };

  const openAnalytics = async () => {
    if (!token) return;
    setShowAnalytics(true);
    try {
      const data = await apiRequest('/api/chat/analytics/overview', {}, token);
      setAnalytics(data);
    } catch {
      setAnalytics(null);
    }
  };

  const isDark = theme === 'dark';

  // Agar user logged-in nahi hai toh Login / Register screen dikhao
  if (!token || !user) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <h1 className="text-2xl font-bold text-center mb-1">AI Chatbot Assistant</h1>
          <p className="text-sm text-slate-400 text-center mb-6">
            {authMode === 'login' ? 'Sign in to continue your chats' : 'Create a new account to start'}
          </p>

          <div className="grid grid-cols-2 gap-2 bg-slate-800 p-1 rounded-xl mb-6">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError('');
              }}
              className={`py-2 rounded-lg text-sm font-medium transition ${
                authMode === 'login' ? 'bg-indigo-600 text-white' : 'text-slate-300'
              }`}
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setAuthError('');
              }}
              className={`py-2 rounded-lg text-sm font-medium transition ${
                authMode === 'register' ? 'bg-indigo-600 text-white' : 'text-slate-300'
              }`}
            >
              Sign Up
            </button>
          </div>

          {authError && (
            <div className="mb-4 p-3 rounded-lg bg-red-500/20 border border-red-500/40 text-red-200 text-sm">
              {authError}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            {authMode === 'register' && (
              <div>
                <label className="block text-xs text-slate-400 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            )}

            <div>
              <label className="block text-xs text-slate-400 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-semibold text-white transition disabled:opacity-50"
            >
              {authLoading ? 'Please wait...' : authMode === 'login' ? 'Login' : 'Create Account'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Main Chat Interface
  return (
    <div
      className={`h-screen flex overflow-hidden ${
        isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Left Sidebar: Chat History */}
      <aside
        className={`w-72 flex-shrink-0 border-r flex flex-col ${
          isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="p-4 border-b border-slate-800/40 flex items-center justify-between gap-2">
          <div>
            <p className="font-bold text-sm truncate">{user.botName || 'Nova AI'}</p>
            <p className="text-xs opacity-60 truncate">{user.name}</p>
          </div>
          <button
            onClick={startNewChat}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
          >
            + New Chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          <p className="text-[11px] uppercase tracking-wider opacity-50 px-2 mb-2">Chat History</p>
          {chats.length === 0 && (
            <p className="text-xs opacity-50 px-2">No past conversations yet.</p>
          )}
          {chats.map((chat) => (
            <button
              key={chat._id}
              onClick={() => selectChat(chat)}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-xs transition truncate ${
                activeChatId === chat._id
                  ? 'bg-indigo-600 text-white font-medium'
                  : isDark
                  ? 'hover:bg-slate-800 text-slate-300'
                  : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              {chat.title || 'New Conversation'}
            </button>
          ))}
        </div>

        <div className="p-3 border-t border-slate-800/40 space-y-2">
          <div className="flex gap-2">
            <button
              onClick={() => setShowSettings(true)}
              className={`flex-1 py-2 rounded-lg text-xs font-medium border ${
                isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'
              }`}
            >
              Settings
            </button>
            <button
              onClick={openAnalytics}
              className={`flex-1 py-2 rounded-lg text-xs font-medium border ${
                isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'
              }`}
            >
              Analytics
            </button>
          </div>
          <button
            onClick={handleLogout}
            className="w-full py-2 rounded-lg text-xs font-medium bg-rose-600/15 text-rose-400 hover:bg-rose-600/25"
          >
            Logout
          </button>
        </div>
      </aside>

      {/* Main Chat Area */}
      <main className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header
          className={`h-14 px-5 border-b flex items-center justify-between ${
            isDark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 inline-block" />
            <h2 className="font-semibold text-sm">{user.botName || 'Nova AI'} — Real-Time Chat</h2>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs opacity-70">Style:</label>
            <select
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as 'casual' | 'professional' | 'creative' | 'coding')
              }
              className={`text-xs px-2.5 py-1.5 rounded-lg border focus:outline-none ${
                isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300'
              }`}
            >
              <option value="casual">Casual</option>
              <option value="professional">Professional</option>
              <option value="creative">Creative</option>
              <option value="coding">Coding</option>
            </select>
          </div>
        </header>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center opacity-70">
              <p className="text-lg font-semibold mb-1">Start a conversation with {user.botName || 'Nova AI'}</p>
              <p className="text-xs max-w-md">
                Ask any question, generate code, brainstorm ideas, or switch response styles above.
              </p>
            </div>
          )}

          {messages.map((msg, index) => (
            <div
              key={msg._id || index}
              className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-2xl px-4 py-3 rounded-2xl text-sm whitespace-pre-wrap leading-relaxed ${
                  msg.sender === 'user'
                    ? 'bg-indigo-600 text-white rounded-br-sm'
                    : isDark
                    ? 'bg-slate-800 text-slate-100 rounded-bl-sm'
                    : 'bg-white text-slate-900 border border-slate-200 rounded-bl-sm'
                }`}
              >
                {msg.text}
              </div>

              {msg.sender === 'bot' && msg._id && (
                <div className="flex items-center gap-2 mt-1 px-1 text-xs opacity-70">
                  <button
                    type="button"
                    onClick={() => handleRateMessage(msg._id, 'up')}
                    className={`px-1.5 py-0.5 rounded ${
                      msg.rating === 'up' ? 'text-emerald-400 font-bold' : 'hover:opacity-100'
                    }`}
                  >
                    Helpful
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRateMessage(msg._id, 'down')}
                    className={`px-1.5 py-0.5 rounded ${
                      msg.rating === 'down' ? 'text-rose-400 font-bold' : 'hover:opacity-100'
                    }`}
                  >
                    Not Helpful
                  </button>
                </div>
              )}
            </div>
          ))}

          {sending && (
            <div className="flex items-start">
              <div
                className={`px-4 py-3 rounded-2xl text-sm italic opacity-75 ${
                  isDark ? 'bg-slate-800' : 'bg-white border border-slate-200'
                }`}
              >
                {user.botName || 'Nova AI'} is thinking...
              </div>
            </div>
          )}

          {chatError && (
            <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs">
              {chatError}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Box */}
        <form
          onSubmit={handleSendMessage}
          className={`p-4 border-t flex gap-3 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your message here..."
            className={`flex-1 px-4 py-2.5 rounded-xl border text-sm focus:outline-none focus:border-indigo-500 ${
              isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300'
            }`}
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold disabled:opacity-50"
          >
            Send
          </button>
        </form>
      </main>

      {/* Personalization Modal */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-50">
          <div
            className={`w-full max-w-sm rounded-2xl p-6 border ${
              isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <h3 className="text-lg font-bold mb-4">Chatbot Personalization</h3>
            <form onSubmit={handleSavePreferences} className="space-y-4">
              <div>
                <label className="block text-xs opacity-70 mb-1">Chatbot Name</label>
                <input
                  type="text"
                  value={botNameInput}
                  onChange={(e) => setBotNameInput(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-sm ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-slate-100 border-slate-300'
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs opacity-70 mb-1">Theme Mode</label>
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value as 'light' | 'dark')}
                  className={`w-full px-3 py-2 rounded-xl border text-sm ${
                    isDark ? 'bg-slate-800 border-slate-700' : 'bg-slate-100 border-slate-300'
                  }`}
                >
                  <option value="dark">Dark Mode</option>
                  <option value="light">Light Mode</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="px-4 py-2 rounded-xl text-xs border border-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs bg-indigo-600 text-white font-semibold"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Analytics Modal */}
      {showAnalytics && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-50">
          <div
            className={`w-full max-w-md rounded-2xl p-6 border ${
              isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <h3 className="text-lg font-bold mb-4">Usage & Analytics Overview</h3>
            {analytics ? (
              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="p-4 rounded-xl bg-indigo-600/15 border border-indigo-500/30">
                  <p className="text-2xl font-bold">{analytics.totalUsers}</p>
                  <p className="text-xs opacity-75">Total Users</p>
                </div>
                <div className="p-4 rounded-xl bg-indigo-600/15 border border-indigo-500/30">
                  <p className="text-2xl font-bold">{analytics.totalChats}</p>
                  <p className="text-xs opacity-75">Total Chats</p>
                </div>
                <div className="p-4 rounded-xl bg-indigo-600/15 border border-indigo-500/30">
                  <p className="text-2xl font-bold">{analytics.totalMessages}</p>
                  <p className="text-xs opacity-75">Total Messages</p>
                </div>
                <div className="p-4 rounded-xl bg-indigo-600/15 border border-indigo-500/30">
                  <p className="text-2xl font-bold">{analytics.positiveRatings}</p>
                  <p className="text-xs opacity-75">Helpful Ratings</p>
                </div>
              </div>
            ) : (
              <p className="text-xs opacity-70">Loading analytics...</p>
            )}

            <div className="flex justify-end mt-5">
              <button
                type="button"
                onClick={() => setShowAnalytics(false)}
                className="px-4 py-2 rounded-xl text-xs bg-indigo-600 text-white font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}